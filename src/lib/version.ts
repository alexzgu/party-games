// Which version of the app this is. The build writes it into the page (a <meta name="version">, so
// it goes wherever that page goes) and into version.json, which the service worker serves from the
// newest version it has downloaded: when the two differ, an update is ready (update.ts).

export interface Version {
  /** Counts up with every release; 0: built by hand. */
  n: number;
  /** When it was built, ISO time. */
  at: string;
  /** The newest What's new entry in it, and its teaser. */
  news: string;
  teaser: string;
}

export function readVersion(x: unknown): Version | null {
  const v = x as Partial<Version> | null;
  return v && typeof v === 'object' && typeof v.n === 'number' && typeof v.at === 'string' && !Number.isNaN(Date.parse(v.at)) && typeof v.news === 'string' && typeof v.teaser === 'string'
    ? { n: v.n, at: v.at, news: v.news, teaser: v.teaser } : null;
}

/** The version of the page that is open; null in development. */
export function thisVersion(): Version | null {
  try {
    return readVersion(JSON.parse(globalThis.document?.querySelector?.('meta[name="version"]')?.getAttribute('content') ?? 'null'));
  } catch { return null; }
}

/** One name per build. */
export const versionId = (v: Version): string => `${v.n}/${v.at}`;

/** "Version 87", or "Test version" for one built by hand. */
export const versionName = (v: Version): string => (v.n ? `Version ${v.n}` : 'Test version');

/** "Dec 25, 8:23 PM", in the phone's own time. */
export const versionDate = (v: Version): string => new Date(v.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
