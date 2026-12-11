// Device glue for the forehead game: one gravity stream started in the Start tap, the axis
// sign fix learned while the player is still looking at the Start screen, the upright edge for the
// people facing the phone, and Android's fullscreen + landscape lock.
import {
  requestMotion, watchMotion, screenAngle, toScreen, axisSignFromLookingAt, stageTurn,
  upEdge, clearUpEdge, UprightTracker, offsetFromReading, offsetAfterTurn, quarterTurn,
  displayKey, sidewaysAxis, TURN_IN_PLANE, type Gravity, type UpEdge,
} from '../../lib/motion';
import { load, save } from '../../lib/storage';
import { PitchTracker, GYRO_LAYOUTS, likelyLayout, type GyroLayout, type MotionSample } from '../../lib/pitch';

type DisplayFrame = { offset: UpEdge; sign: 1 | -1 };
const FRAMES_KEY = 'forehead:screenFrames';
const MAX_FRAMES = 8;

function loadFrames(): Record<string, DisplayFrame> {
  const raw = load<unknown>(FRAMES_KEY, null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, DisplayFrame> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    const f = v as { offset?: unknown; sign?: unknown };
    if (typeof f.offset !== 'number' || !Number.isFinite(f.offset)) continue;
    out[k] = { offset: quarterTurn(f.offset), sign: f.sign === -1 ? -1 : 1 };
  }
  return out;
}

function hasFrame(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(loadFrames(), key);
}

function frameFor(key: string): DisplayFrame {
  return loadFrames()[key] ?? { offset: 0, sign: 1 };
}

function saveFrame(key: string, frame: DisplayFrame): void {
  const frames = loadFrames();
  delete frames[key];
  frames[key] = frame;
  const keys = Object.keys(frames);
  while (keys.length > MAX_FRAMES) delete frames[keys.shift()!];
  save(FRAMES_KEY, frames);
}

let activeDisplay = displayKey();
let frameKnown = hasFrame(activeDisplay);
const initialFrame = frameFor(activeDisplay);
const initialAngle = screenAngle();
const initialEdge = quarterTurn(initialAngle + initialFrame.offset);

const isWide = () => (globalThis.innerWidth ?? 0) > (globalThis.innerHeight ?? 0);

export const motion = $state({
  live: false, denied: false, angle: initialAngle as number, edge: initialEdge as UpEdge,
  /** Where the page's top sits against the browser's angle for the current display (see offsetFromReading). */
  offset: initialFrame.offset as number,
  /** True when the live viewport is already landscape (wider than tall). */
  wide: isWide(),
  /** The rotation sensor: absent, present but its layout not yet learned, or in use. */
  gyro: 'none' as 'none' | 'learning' | 'learned',
});

/** CSS rotation for the play screen so it reads upright for the viewers. */
export function stageRotation(): 0 | 90 | -90 | 180 {
  if (!motion.live) return 0;
  const r = stageTurn(motion.edge, motion.angle, motion.offset);
  // A viewport already in landscape is already wide for Heads Down.: allow 180° flips, never ±90° twists.
  return motion.wide && Math.abs(r) === 90 ? 0 : r;
}

/** Which sensor axis points up when this display is held sideways (wide) on a forehead. */
export function foreheadAxis(): 'x' | 'y' | 'either' {
  return sidewaysAxis(globalThis.innerWidth ?? 0, globalThis.innerHeight ?? 0, motion.angle, motion.offset);
}

function setOffset(o: number, persistAlways = false): void {
  const q = quarterTurn(o);
  if (q === motion.offset && !persistAlways) return;
  motion.offset = q;
  saveFrame(activeDisplay, { offset: q, sign });
  frameKnown = true;
}

/** Pins both UprightTracker and reactive motion.edge to `edge`, dropping any pending flip. */
function setEdge(edge: UpEdge): void {
  upright = new UprightTracker(edge);
  motion.edge = edge;
}

/** The phone's pitch, read once per motion sample by every listener (see src/lib/pitch.ts). */
export type Pitch = { pitch: number; rate: number };
type Listener = (g: Gravity, t: number, p: Pitch) => void;
const listeners = new Set<Listener>();
let detach: (() => void) | null = null;
let upright = new UprightTracker(initialEdge);
let last: Gravity | null = null;
/** Bumped by every start and stop, so a start still waiting on the iOS prompt can tell it was cancelled. */
let generation = 0;
/** performance.now() of the newest motion reading: a suspended stream keeps `live` but stops ticking. */
let lastSampleAt = -Infinity;

/**
 * The last confident axis sign for the current display. Learned only from the Start tap (player
 * reading the screen) and kept per display so a foldable's inner and cover screens stay separate.
 */
let sign: 1 | -1 = initialFrame.sign;
let signWindow: SignWindow | null = null;

const SIGN_SAMPLE_MS = 160;
const SIGN_MIN_SAMPLES = 3;
const SIGN_MAX_MS = 400;
/** How long after unfolding onto an unseen screen we wait for the hinge motion to settle. */
const UNFOLD_SETTLE_MS = 700;
/**
 * m/s²: how much gravity may wander over the sign window (its standard deviation, all axes
 * together): a hand or the tap's jolt stays under it, a swing toward the forehead does not.
 */
const SIGN_STEADY = 2;
/** m/s²: the page's top must be raised at least this much, and nothing may point further wrong. */
const SIGN_TOP = 2;
const SIGN_AGAINST = 2;
/** m/s²: the page's top tipped sideways past this (about 30°) is not a reading pose. */
const SIGN_SIDEWAYS = 5;
/** m/s²: gravity's size while the phone is held still; outside it the phone is being moved. */
const STILL_G: [number, number] = [7, 12.5];

/**
 * The axis sign from the Start tap's readings (page frame), or null unless they fit the pose the
 * check assumes: a player reading the screen, so page top raised (y > 0), screen not facing
 * away (z not below 0), top not tipped sideways, phone held still. A phone flat or screen-down,
 * or swung toward a forehead after a late permission grant, fits neither sign and gives null.
 */
function readingSign(mean: Gravity, spread: number): 1 | -1 | null {
  const s = axisSignFromLookingAt(mean, 0);
  if (s == null || spread > SIGN_STEADY) return null;
  const [x, y, z] = mean;
  const g = Math.hypot(x, y, z);
  // Inverted axes flip z too (screen facing reader gives z <= 0); never treat a positive-z
  // reading as inverted just because y points down (e.g. a foldable display with offset 180).
  const zOk = s === -1 ? z <= 0 : z >= -SIGN_AGAINST;
  const pose = s * y >= SIGN_TOP && zOk && Math.abs(x) <= SIGN_SIDEWAYS;
  return pose && g >= STILL_G[0] && g <= STILL_G[1] ? s : null;
}

/**
 * Gravity over the first SIGN_SAMPLE_MS of a stream, in the page frame and as read: its mean and
 * how much it wandered. `angle` is the page's angle at the tap, the page the player was reading:
 * the landscape lock the same tap asks for may turn the page before the first reading arrives,
 * while the phone is still held the way it was read.
 */
class SignWindow {
  private from: number | null = null;
  private firstSeen: number | null = null;
  private n = 0;
  private sum: Gravity = [0, 0, 0];
  private rawSum: Gravity = [0, 0, 0];
  private squares = 0;

  constructor(public angle: number, readonly retryUntilMs = 0) {}

  /** Adds a reading as read; true once the window is full. */
  add(raw: Gravity, t: number): boolean {
    this.from ??= t;
    this.firstSeen ??= t;
    this.n++;
    const p = toScreen(raw, this.angle);
    for (let i = 0; i < 3; i++) { this.sum[i] += p[i]; this.rawSum[i] += raw[i]; }
    this.squares += p[0] * p[0] + p[1] * p[1] + p[2] * p[2];
    const elapsed = t - this.from;
    return (elapsed >= SIGN_SAMPLE_MS && this.n >= SIGN_MIN_SAMPLES) || elapsed >= SIGN_MAX_MS;
  }

  /** Resets the current burst if we are still within the post-unfold settle window. */
  retry(t: number, angle: number): boolean {
    if (this.retryUntilMs <= 0 || this.firstSeen == null || t - this.firstSeen >= this.retryUntilMs) return false;
    this.angle = angle;
    this.from = null;
    this.n = 0;
    this.sum = [0, 0, 0];
    this.rawSum = [0, 0, 0];
    this.squares = 0;
    return true;
  }

  private spread(mean: Gravity): number {
    return Math.sqrt(Math.max(0, this.squares / this.n - (mean[0] ** 2 + mean[1] ** 2 + mean[2] ** 2)));
  }

  sign(): 1 | -1 | null {
    const mean = this.sum.map((v) => v / this.n) as Gravity;
    return readingSign(mean, this.spread(mean));
  }

  /** The mean reading as read, or null when the phone was moving or the reading is not gravity alone. */
  steadyRaw(): Gravity | null {
    const mean = this.rawSum.map((v) => v / this.n) as Gravity;
    const g = Math.hypot(...mean);
    return this.spread(mean) <= SIGN_STEADY && g >= STILL_G[0] && g <= STILL_G[1] ? mean : null;
  }
}

function learnSign(w: SignWindow): void {
  const learned = w.sign();
  if (learned != null && learned !== sign) {
    sign = learned;
    const flipped = quarterTurn(motion.offset + 180);
    motion.offset = flipped; // every edge reads the other way round now
    saveFrame(activeDisplay, { offset: flipped, sign });
    frameKnown = true;
  }
}

/** The player is reading the screen: the edge pointing up is the page's top (see offsetFromReading). */
function learnOffset(w: SignWindow): boolean {
  const raw = w.steadyRaw();
  if (!raw) return false;
  const g: Gravity = [raw[0] * sign, raw[1] * sign, raw[2] * sign];
  const o = offsetFromReading(g, w.angle);
  if (o == null) return false;
  setOffset(o, true);
  // Keep edge in step with the pose we just measured, so learning offset never triggers a 90° jump.
  setEdge(quarterTurn(w.angle + o));
  return true;
}

/** The gyroscope layout this phone's browser was found to use; it survives reloads. */
function savedLayout(): GyroLayout | null {
  const l = load<GyroLayout | null>('forehead:gyroLayout', null);
  return GYRO_LAYOUTS.find((x) => x.map === l?.map && x.sign === l?.sign) ?? likelyLayout(navigator.userAgent);
}
let tracker = new PitchTracker(savedLayout());

/** The axis sign the gravity stream is multiplied by (the Tilt lab records it). */
export function axisSign(): 1 | -1 {
  return sign;
}

/** Switches to the active physical display's saved orientation frame (e.g. after folding or unfolding). */
function syncDisplay(): boolean {
  motion.wide = isWide();
  const key = displayKey();
  if (key === activeDisplay) return false;
  activeDisplay = key;
  frameKnown = hasFrame(key);
  const frame = frameFor(key);
  sign = frame.sign;
  motion.offset = frame.offset;
  motion.angle = screenAngle();
  setEdge(quarterTurn(motion.angle + motion.offset));
  // If we switched onto an unseen screen while live (e.g. unfolding small -> large), learn its
  // offset as soon as the hinge settles so UprightTracker doesn't overcorrect by 90°.
  signWindow = detach && !frameKnown ? new SignWindow(motion.angle, UNFOLD_SETTLE_MS) : null;
  return true;
}

/** The page turned (or a fold/unfold switched screens): keep the display frame and angle in sync. */
function onAngle() {
  if (syncDisplay()) return;
  const a = screenAngle();
  if (a === motion.angle) return;
  const g = motionFresh(300) ? last : null;
  if (!signWindow) setOffset(offsetAfterTurn(motion.offset, a, g));
  motion.angle = a;
  // When the OS auto-rotates toward gravity, keep motion.edge in step immediately (even when
  // held tilted back past UprightTracker's vertical band) instead of overcorrecting by 90°.
  const up = g ? clearUpEdge(g, TURN_IN_PLANE) : null;
  if (up != null && up === quarterTurn(a + motion.offset)) setEdge(up);
}

function unhook(): void {
  detach?.();
  detach = null;
  signWindow = null;
  removeEventListener('orientationchange', onAngle);
  removeEventListener('resize', onAngle);
  screen.orientation?.removeEventListener?.('change', onAngle);
  globalThis.visualViewport?.removeEventListener?.('resize', onAngle);
}

/**
 * Must be the first thing a tap handler calls (iOS asks for permission there). `learnAxis`
 * only from the Start tap, when the player is looking at the screen; a Resume or a tap on the
 * get-ready screen may come with the phone already on a forehead. Resolves false without motion.
 */
export async function startMotion(learnAxis = false): Promise<boolean> {
  syncDisplay();
  const tapAngle = screenAngle(); // before this tap's fullscreen and landscape lock can turn the page
  const mine = ++generation;
  const allowed = await requestMotion();
  if (mine !== generation) return false; // released while the prompt was up
  motion.denied = !allowed;
  if (!allowed) return false;
  unhook();
  const switched = syncDisplay();
  motion.live = false;
  last = null;
  motion.angle = screenAngle(); // a turn while stopped had nobody watching gravity: no offset change
  addEventListener('orientationchange', onAngle);
  addEventListener('resize', onAngle);
  screen.orientation?.addEventListener?.('change', onAngle);
  globalThis.visualViewport?.addEventListener?.('resize', onAngle);
  setEdge(quarterTurn(motion.angle + motion.offset));
  tracker = new PitchTracker(tracker.layout);
  signWindow = learnAxis ? new SignWindow(switched ? motion.angle : tapAngle, switched && !frameKnown ? UNFOLD_SETTLE_MS : 0) : null;
  detach = watchMotion((s) => {
    const raw = s.g;
    const t = s.t;
    lastSampleAt = performance.now();
    const awaitingUnseen = signWindow != null && !frameKnown;
    if (signWindow?.add(raw, t)) {
      const w = signWindow;
      learnSign(w);
      if (learnOffset(w) || !w.retry(t, motion.angle)) signWindow = null;
    }
    const g: Gravity = [raw[0] * sign, raw[1] * sign, raw[2] * sign];
    const lin = s.lin && ([s.lin[0] * sign, s.lin[1] * sign, s.lin[2] * sign] as Gravity);
    last = g;
    if (!motion.live) motion.live = true;
    // Wait for an unseen display's initial orientation sample before UprightTracker rotates it.
    if (!awaitingUnseen) {
      const edge = upright.update(g, t);
      if (edge !== motion.edge) motion.edge = edge;
    }
    const known = tracker.layout;
    tracker.sideways = foreheadAxis();
    tracker.update({ ...s, g, lin } satisfies MotionSample);
    if (tracker.layout !== known) save('forehead:gyroLayout', tracker.layout);
    const gyro = !s.rot ? 'none' : tracker.layout ? 'learned' : 'learning';
    if (gyro !== motion.gyro) motion.gyro = gyro;
    const p = { pitch: tracker.pitch, rate: tracker.rate };
    for (const fn of listeners) fn(g, t, p);
  });
  return true;
}

export function stopMotion(): void {
  generation++;
  unhook();
  motion.live = false;
}

/** One screen's use of the motion stream: `release` stops it only if no later start or stop has taken it over. */
export interface MotionClaim { ready: Promise<boolean>; release: () => void }

/** startMotion for a screen that may close or restart while the iOS prompt is up. */
export function claimMotion(learnAxis = false): MotionClaim {
  const ready = startMotion(learnAxis);
  const mine = generation; // startMotion bumps it before its first await
  return { ready, release: () => { if (generation === mine) stopMotion(); } };
}

/** True when readings are still arriving: the browser stops them, without a word, in the background. */
export function motionFresh(ms = 1000): boolean {
  return motion.live && performance.now() - lastSampleAt < ms;
}

export function onGravity(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * The holder's resting pitch, caught while the phone sat steady before the countdown; tilts
 * are scored relative to it. Null when the countdown started from a tap or after a reload.
 */
let restPitch: number | null = null;

export function setRestPitch(deg: number | null): void {
  restPitch = deg;
}

export function getRestPitch(): number | null {
  return restPitch;
}

/** Pins the upright edge to the phone's pose right now (the moment the countdown starts). */
export function pinUpright(): void {
  const e = last ? upEdge(last) : null;
  if (e != null) {
    upright.edge = e;
    motion.edge = e;
  }
}

const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** Bumped by every enter and exit, so a fullscreen request that resolves late can tell it is stale. */
let playGeneration = 0;
let playing = false;

const lockLandscape = () => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.('landscape');
const leaveFullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); };

/**
 * Android: fullscreen, then lock landscape. iPhone has neither; every step is optional. If the
 * player left while fullscreen was still being granted, it is undone instead of locking the next
 * screen to landscape (a newer play session does its own lock).
 */
export function enterPlayMode(): void {
  const mine = ++playGeneration;
  playing = true;
  const el = document.documentElement;
  if (!coarse() || document.fullscreenElement || typeof el.requestFullscreen !== 'function') return;
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => (mine === playGeneration ? lockLandscape() : playing ? undefined : leaveFullscreen()))
    .catch(() => { /* not allowed here: play on in whatever orientation the page has */ });
}

export function exitPlayMode(): void {
  playGeneration++;
  playing = false;
  try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
  leaveFullscreen();
}
