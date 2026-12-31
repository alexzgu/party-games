// What the Worker gets from Cloudflare. Hand-written so the worker needs no runtime or type
// packages: only the Durable Object pieces this code touches.

export interface Env {
  /** Secret: the Anthropic key the wizard server spends. Never leaves the Worker. */
  ANTHROPIC_API_KEY?: string;
  /** Secret: signs passes and labels phrases, independently of provider credentials. */
  SESSION_SECRET?: string;
  OPENAI_API_KEY?: string;
  /** Secret: only for requests eligible for shared traffic. */
  OPENAI_SHARED_API_KEY?: string;
  OPENAI_MODEL_FAST?: string;
  OPENAI_MODEL_THOROUGH?: string;
  /** Secret: a Google Gemini key. Only for explicitly public requests unless GEMINI_BILLED is on. */
  GEMINI_API_KEY?: string;
  /** Plain var: 'on' says the Gemini key's Google project has billing, so Google may not learn from what it is sent. */
  GEMINI_BILLED?: string;
  GEMINI_MODEL_FAST?: string;
  GEMINI_MODEL_THOROUGH?: string;
  /** Plain var: who "auto" tries first ('anthropic', 'openai' or 'gemini'). */
  DEFAULT_PROVIDER?: string;
  /** Plain var: 'on' allows fact-check web searches (POST /v1/generate with `web`). */
  WEB_VERIFY?: string;
  /** Secret: the accepted party phrases, one per line. */
  PARTY_PHRASES: string;
  /** Plain var: comma-separated origins allowed to call from a browser. */
  ALLOWED_ORIGINS: string;
  /**
   * Optional secret: lets the owner hide a library pack (POST /library/packs/:id/hide). Unset,
   * that route always refuses.
   */
  LIBRARY_ADMIN?: string;
  /** Optional secret: Cloudflare Calls TURN key ID for ephemeral relay credentials (POST /ice). */
  TURN_KEY_ID?: string;
  /** Optional secret: Cloudflare Calls TURN API token paired with TURN_KEY_ID. */
  TURN_API_TOKEN?: string;
  LIMITS: DurableObjectNamespaceLike;
  /** The community pack library (libraryObject.ts). */
  LIBRARY: DurableObjectNamespaceLike;
}

/** The Anthropic fallback preserves existing passes until a signing secret is configured. */
export function sessionSecretOf(env: Env): string {
  const explicit = env.SESSION_SECRET?.trim();
  if (explicit) return explicit;
  return env.ANTHROPIC_API_KEY?.trim() ? env.ANTHROPIC_API_KEY : '';
}

export interface DurableObjectStubLike {
  fetch(input: string, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

export interface DurableObjectStorageLike {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  /** SQLite storage present on SQLite-backed Durable Objects (e.g. Limits). */
  sql?: SqlStorageLike;
}

export interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
}

/** A SQL value Cloudflare binds: no booleans, so flags are 0 or 1. */
export type SqlValue = string | number | null;

/** What `sql.exec` returns: the rows of a SELECT (or RETURNING), none for other statements. */
export interface SqlCursorLike<T> {
  toArray(): T[];
}

/** A SQLite-backed Durable Object's storage (`ctx.storage.sql`). */
export interface SqlStorageLike {
  exec<T = Record<string, SqlValue>>(query: string, ...bindings: SqlValue[]): SqlCursorLike<T>;
}

export interface SqlStateLike {
  storage: { sql: SqlStorageLike };
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}
