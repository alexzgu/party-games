// Ephemeral 4-letter room directory, optional TURN relay credential fetch/cache, and short-lived
// sessionStorage handoff tickets for cross-game room switching. Everything here is best-effort:
// offline or self-hosted deployments without a wizardServer fall back cleanly with zero errors.
import type { GameId } from '../../app.config';
import { SITE } from '../../site.config';
import { hasGame } from '../registry';
import { cleanCode, isCode } from './code';

const REGISTER_TIMEOUT_MS = 3500;
const LOOKUP_TIMEOUT_MS = 3500;
const TURN_TIMEOUT_MS = 2500;
/** Cached for 6 hours (half of the Worker's 12-hour Cloudflare Calls TURN TTL). */
export const TURN_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
/** Pending room-switch / auto-join tickets expire quickly so reloads never hijack unrelated rooms. */
export const SWITCH_TTL_MS = 30_000;

const SWITCH_CODE_KEY = 'partybox:switch-code';
const AUTO_JOIN_KEY = 'partybox:auto-join';
const ROOM_TOKENS_KEY = 'partybox:room-tokens';
const MAX_STORED_TOKENS = 8;
const ROOM_TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** Per-code ownership tokens so only the originating host can update/switch/delete a directory entry. */
const roomTokens = new Map<string, string>();

function makeRoomToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;
}

/** Returns whether `token` matches the allowed room ownership token format. */
export function isRoomToken(token: unknown): token is string {
  return typeof token === 'string' && ROOM_TOKEN_RE.test(token);
}

function hydrateRoomTokens(): void {
  const stored = readSession(ROOM_TOKENS_KEY);
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return;
  for (const [k, v] of Object.entries(stored as Record<string, unknown>)) {
    if (isCode(k) && isRoomToken(v) && !roomTokens.has(k)) roomTokens.set(k, v);
  }
}

function persistRoomTokens(): void {
  if (!roomTokens.size) {
    dropSession(ROOM_TOKENS_KEY);
    return;
  }
  const entries = [...roomTokens.entries()].slice(-MAX_STORED_TOKENS);
  writeSession(ROOM_TOKENS_KEY, Object.fromEntries(entries));
}

function existingTokenFor(code: string): string {
  const cached = roomTokens.get(code);
  if (cached) return cached;
  hydrateRoomTokens();
  return roomTokens.get(code) ?? '';
}

function tokenFor(code: string): string {
  const existing = existingTokenFor(code);
  if (existing) return existing;
  const created = makeRoomToken();
  roomTokens.set(code, created);
  persistRoomTokens();
  return created;
}

/** Returns the stored ownership token for `code` (hydrating from sessionStorage if needed), or ''. */
export function roomTokenFor(code: string): string {
  const clean = cleanCode(code);
  if (!isCode(clean)) return '';
  return existingTokenFor(clean);
}

/**
 * Adopts an ownership token received during host handover. Validates format, refreshes LRU order
 * within `MAX_STORED_TOKENS`, and persists to sessionStorage. Returns true when adopted.
 */
export function adoptRoomToken(code: string, token: string): boolean {
  const clean = cleanCode(code);
  if (!isCode(clean) || !isRoomToken(token)) return false;
  hydrateRoomTokens();
  roomTokens.delete(clean);
  roomTokens.set(clean, token);
  while (roomTokens.size > MAX_STORED_TOKENS) {
    const oldest = roomTokens.keys().next().value;
    if (oldest === undefined) break;
    roomTokens.delete(oldest);
  }
  persistRoomTokens();
  return true;
}

/** Clears cached room ownership tokens (for tests). */
export function clearRoomTokens(): void {
  roomTokens.clear();
  dropSession(ROOM_TOKENS_KEY);
}

export interface AutoJoinTicket {
  game: GameId;
  code: string;
  name: string;
  spectator: boolean;
  at: number;
}

interface TurnCache {
  servers: RTCIceServer[];
  expiresAt: number;
}

let turnCache: TurnCache | null = null;
let turnPending: Promise<RTCIceServer[]> | null = null;

function serverBase(): string {
  return SITE.wizardServer.replace(/\/+$/, '');
}

async function fetchTimed(url: string, init: RequestInit, timeoutMs: number): Promise<Response | null> {
  if (typeof fetch !== 'function') return null;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    return await fetch(url, { ...init, ...(ctrl ? { signal: ctrl.signal } : {}) });
  } catch {
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/** Fire-and-forget registration of `(code, game)` in the Worker's ephemeral room directory. */
export async function registerRoom(code: string, game: string): Promise<boolean> {
  const base = serverBase();
  const clean = cleanCode(code);
  if (!base || !isCode(clean) || !hasGame(game)) return false;
  const token = tokenFor(clean);
  const res = await fetchTimed(
    `${base}/room`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: clean, game, token }),
    },
    REGISTER_TIMEOUT_MS,
  );
  return Boolean(res?.ok);
}

/** Best-effort cleanup of `code` from the ephemeral room directory when a room closes. */
export async function unregisterRoom(code: string): Promise<boolean> {
  const base = serverBase();
  const clean = cleanCode(code);
  if (!base || !isCode(clean)) return false;
  const token = existingTokenFor(clean);
  roomTokens.delete(clean);
  persistRoomTokens();
  const res = await fetchTimed(
    `${base}/room/${clean}`,
    { method: 'DELETE', keepalive: true, ...(token ? { headers: { 'x-room-token': token } } : {}) },
    REGISTER_TIMEOUT_MS,
  );
  return Boolean(res?.ok);
}

/** Looks up which game is currently hosted under 4-letter `raw` code, or `null` on miss/offline. */
export async function lookupRoom(raw: string): Promise<GameId | null> {
  const base = serverBase();
  const code = cleanCode(raw);
  if (!base || !isCode(code)) return null;
  const res = await fetchTimed(`${base}/room/${code}`, { method: 'GET' }, LOOKUP_TIMEOUT_MS);
  if (!res?.ok) return null;
  try {
    const data = (await res.json()) as { game?: unknown };
    return typeof data?.game === 'string' && hasGame(data.game) ? data.game : null;
  } catch {
    return null;
  }
}

function validIceServers(raw: unknown): RTCIceServer[] {
  if (!Array.isArray(raw)) return [];
  const out: RTCIceServer[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const r = entry as Record<string, unknown>;
    const urls =
      typeof r.urls === 'string' && r.urls.trim()
        ? r.urls.trim()
        : Array.isArray(r.urls)
          ? r.urls.filter((u): u is string => typeof u === 'string' && Boolean(u.trim())).map((u) => u.trim())
          : null;
    if (!urls || (Array.isArray(urls) && !urls.length)) continue;
    const clean: RTCIceServer = { urls };
    if (typeof r.username === 'string' && r.username) clean.username = r.username;
    if (typeof r.credential === 'string' && r.credential) clean.credential = r.credential;
    out.push(clean);
  }
  return out;
}

/** Returns true when a TURN credential fetch has settled with a fresh cache (even if empty). */
export function hasFreshTurnCache(now = Date.now()): boolean {
  return Boolean(turnCache && now < turnCache.expiresAt);
}

/** Returns currently cached TURN servers if fresh, else `[]`. Never triggers network I/O. */
export function cachedTurnServers(now = Date.now()): RTCIceServer[] {
  if (turnCache && now < turnCache.expiresAt) return turnCache.servers;
  return [];
}

/** Fetches ephemeral TURN credentials from `POST /ice` with 6h in-memory TTL cache and 2.5s timeout. */
export async function fetchTurnServers(now = Date.now()): Promise<RTCIceServer[]> {
  const base = serverBase();
  if (!base) return [];
  if (turnCache && now < turnCache.expiresAt) return turnCache.servers;
  if (turnPending) return turnPending;

  const task = (async (): Promise<RTCIceServer[]> => {
    const res = await fetchTimed(`${base}/ice`, { method: 'POST' }, TURN_TIMEOUT_MS);
    if (!res?.ok) return [];
    try {
      const data = (await res.json()) as { iceServers?: unknown };
      if (!data || typeof data !== 'object' || !Array.isArray(data.iceServers)) return [];
      const servers = validIceServers(data.iceServers);
      turnCache = { servers, expiresAt: Date.now() + TURN_CACHE_TTL_MS };
      return servers;
    } catch {
      return [];
    }
  })();

  turnPending = task;
  try {
    return await task;
  } finally {
    if (turnPending === task) turnPending = null;
  }
}

/** Clears the in-memory TURN credential cache (for tests). */
export function clearTurnCache(): void {
  turnCache = null;
  turnPending = null;
}

// --- Cross-game room switching handoff tickets (sessionStorage, 30s TTL) ---

function readSession(key: string): unknown {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeSession(key: string, value: unknown): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing or full storage: switching still works via manual code entry.
  }
}

function dropSession(key: string): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Ignore storage failures.
  }
}

/** Stores a short-lived room code (and its ownership token) for the target host screen to pick up on `open()`. */
export function saveSwitchCode(game: GameId, code: string, now = Date.now()): void {
  const clean = cleanCode(code);
  if (!isCode(clean)) return;
  const token = tokenFor(clean);
  writeSession(SWITCH_CODE_KEY, { game, code: clean, token, at: now });
}

/** Consumes a fresh pending switch code matching `game` (within 30s), else returns `null`. */
export function takeSwitchCode(game: string, now = Date.now()): string | null {
  const raw = readSession(SWITCH_CODE_KEY) as { game?: unknown; code?: unknown; token?: unknown; at?: unknown } | null;
  if (!raw || typeof raw !== 'object') return null;
  const expired = typeof raw.at !== 'number' || now - raw.at > SWITCH_TTL_MS || raw.at > now + 5000;
  if (expired) {
    dropSession(SWITCH_CODE_KEY);
    return null;
  }
  if (raw.game !== game || typeof raw.code !== 'string' || !isCode(raw.code)) return null;
  dropSession(SWITCH_CODE_KEY);
  if (isRoomToken(raw.token)) adoptRoomToken(raw.code, raw.token);
  return raw.code;
}

/** Stores a short-lived auto-join ticket on a phone after receiving `{ t: 'switch', game, code }`. */
export function saveAutoJoin(ticket: AutoJoinTicket): void {
  const clean = cleanCode(ticket.code);
  if (!isCode(clean) || !hasGame(ticket.game)) return;
  writeSession(AUTO_JOIN_KEY, { ...ticket, code: clean });
}

/** Consumes a fresh auto-join ticket matching `(game, code)` (within 30s), else returns `null`. */
export function takeAutoJoin(game: string, code: string, now = Date.now()): AutoJoinTicket | null {
  const clean = cleanCode(code);
  const raw = readSession(AUTO_JOIN_KEY) as Partial<AutoJoinTicket> | null;
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.at !== 'number' || now - raw.at > SWITCH_TTL_MS || raw.at > now + 5000) {
    dropSession(AUTO_JOIN_KEY);
    return null;
  }
  if (raw.game !== game || raw.code !== clean || typeof raw.name !== 'string' || typeof raw.spectator !== 'boolean') {
    return null;
  }
  dropSession(AUTO_JOIN_KEY);
  return { game: raw.game as GameId, code: clean, name: raw.name, spectator: raw.spectator, at: raw.at };
}
