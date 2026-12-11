// Web sources a fact-check (web_verify) cites, read out of provider stream events. Pure TS with
// no browser-only imports: the wizard server and the phone sanitise them the same way.

export interface WebSource { url: string; title: string; host: string }

export const SOURCE_MAX = 10;
export const TITLE_MAX = 120;
export const URL_MAX = 2048;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const IPV4 = /^\d+(?:\.\d+){3}$/;

/** The URL as a normalised href when it is public https without credentials or an IP host (fragment dropped), else null. */
export function safeSourceUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > URL_MAX) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || host.includes(':') || host.startsWith('[') || IPV4.test(host)) return null;
  if (host === 'localhost' || host.endsWith('.localhost')) return null;
  u.hash = '';
  return u.href.length <= URL_MAX ? u.href : null;
}

/** Title text without control or format characters, whitespace collapsed, capped at TITLE_MAX; the host when empty. */
export function cleanTitle(raw: unknown, host: string): string {
  const text = typeof raw === 'string' ? raw.replace(/\p{Cf}/gu, '').replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim() : '';
  if (!text) return host;
  const chars = Array.from(text);
  return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX - 1).join('').trimEnd()}…` : text;
}

/** A sanitised source, or null when the URL is not safe to show. */
export function webSource(url: unknown, title: unknown): WebSource | null {
  const href = safeSourceUrl(url);
  if (!href) return null;
  const host = new URL(href).hostname.replace(/^www\./, '');
  return { url: href, title: cleanTitle(title, host), host };
}

/** Sources in one Anthropic stream event: a web citation delta or a web_search_tool_result block (deduplicated, at most SOURCE_MAX). */
export function anthropicSources(evt: unknown): WebSource[] {
  if (!isObject(evt)) return [];
  const raw: unknown[] = [];
  const delta = evt.delta;
  if (isObject(delta) && delta.type === 'citations_delta') {
    const c = delta.citation;
    if (isObject(c) && c.type === 'web_search_result_location') raw.push(c);
  }
  const block = evt.content_block;
  if (isObject(block) && block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
    raw.push(...block.content.filter((r) => isObject(r) && r.type === 'web_search_result'));
  }
  const out: WebSource[] = [];
  for (const r of raw) {
    const s = isObject(r) ? webSource(r.url, r.title) : null;
    if (s && !out.some((o) => o.url === s.url)) out.push(s);
    if (out.length >= SOURCE_MAX) break;
  }
  return out;
}

export interface ResponsesEvent { text?: string; source?: WebSource; stop?: 'done' | 'cut' | 'refusal'; error?: string; search?: true }

const FAILED = 'The wizard provider stream failed.';

/** One OpenAI Responses stream event (its parsed JSON data), reduced to what the wizard protocol carries. */
export function openaiResponsesEvent(evt: unknown): ResponsesEvent {
  if (!isObject(evt)) return {};
  switch (evt.type) {
    case 'response.output_text.delta':
      return typeof evt.delta === 'string' && evt.delta ? { text: evt.delta } : {};
    case 'response.output_text.annotation.added': {
      const a = evt.annotation;
      const source = isObject(a) && a.type === 'url_citation' ? webSource(a.url, a.title) : null;
      return source ? { source } : {};
    }
    case 'response.output_item.done': {
      const item = evt.item;
      return isObject(item) && item.type === 'web_search_call' ? { search: true } : {};
    }
    case 'response.completed': {
      const output = isObject(evt.response) && Array.isArray(evt.response.output) ? evt.response.output : [];
      const refused = output.some((o) => isObject(o) && Array.isArray(o.content) && o.content.some((c) => isObject(c) && c.type === 'refusal'));
      return { stop: refused ? 'refusal' : 'done' };
    }
    case 'response.incomplete':
      return { stop: 'cut' };
    case 'response.failed':
    case 'error':
      return { error: FAILED };
    default:
      return {};
  }
}
