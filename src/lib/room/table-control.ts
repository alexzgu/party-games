// A new game can reuse a turn number. A skip must match the exact view that prompted it.
export type TableTurn = { id: string; at: number; phase: string };
export type TableControl =
  | { t: 'host'; cmd: 'start' | 'pause' | 'rematch' }
  | ({ t: 'host'; cmd: 'skip' } & TableTurn);

export function tableControl(cmd: TableControl['cmd'], view: TableTurn | null): TableControl | null {
  if (cmd !== 'skip') return { t: 'host', cmd };
  if (!view) return null;
  return { t: 'host', cmd, id: view.id, at: view.at, phase: view.phase };
}

export function readTableControl(m: Record<string, unknown>): TableControl | null {
  const { t, cmd, id, at, phase } = m;
  if (t !== 'host') return null;
  if (cmd === 'start' || cmd === 'pause' || cmd === 'rematch') {
    return Object.keys(m).length === 2 ? { t, cmd } : null;
  }
  if (cmd !== 'skip' || Object.keys(m).length !== 5 || typeof id !== 'string' || !id ||
      typeof at !== 'number' || !Number.isSafeInteger(at) || at < 1 || typeof phase !== 'string' || !phase) return null;
  return { t, cmd, id, at, phase };
}
