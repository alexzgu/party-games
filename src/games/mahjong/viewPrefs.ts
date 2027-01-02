// Per-device preference for Mahjong table layout (immersive felt vs compact view).
// Stored under `hr:mahjong:view-prefs` via shared storage helpers.
import { load, save } from '../../lib/storage';

export type TableViewMode = 'immersive' | 'compact';

export interface ViewPrefs {
  tableView: TableViewMode;
}

const KEY = 'mahjong:view-prefs';

export const DEFAULT_VIEW_PREFS: ViewPrefs = {
  tableView: 'immersive',
};

function sanitize(raw: Partial<ViewPrefs>): ViewPrefs {
  return {
    tableView: raw.tableView === 'immersive' || raw.tableView === 'compact'
      ? raw.tableView
      : DEFAULT_VIEW_PREFS.tableView,
  };
}

const listeners = new Set<(prefs: ViewPrefs) => void>();

export function loadViewPrefs(): ViewPrefs {
  return sanitize(load<Partial<ViewPrefs>>(KEY, {}));
}

export function saveViewPrefs(patch: Partial<ViewPrefs>): ViewPrefs {
  const merged = sanitize({ ...loadViewPrefs(), ...patch });
  save(KEY, merged);
  for (const fn of listeners) {
    try {
      fn(merged);
    } catch {
      /* ignore subscriber errors */
    }
  }
  return merged;
}

/** Subscribes to per-device table view updates so table chrome and settings stay in sync. */
export function subscribeViewPrefs(fn: (prefs: ViewPrefs) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
