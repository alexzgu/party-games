// The host decides whether to deal in disconnected seats, even when Start
// came from the leader's phone. Bind each answer to the exact lobby shown.
type Seat = { pid: string };

export function rosterKey(players: readonly Seat[], online?: ReadonlySet<string>): string {
  if (!online || players.every(p => online.has(p.pid))) return '';
  return JSON.stringify(players.map(p => [p.pid, online.has(p.pid)] as const).sort(([a], [b]) => a.localeCompare(b)));
}

export class StartGate {
  pending = $state('');
  private approved = '';

  get confirming() { return !!this.approved; }

  allow(players: readonly Seat[], online: ReadonlySet<string>): boolean {
    const key = rosterKey(players, online);
    if (this.approved && !key) return false; // Everyone reconnected while confirming.
    this.pending = key === this.approved ? '' : key;
    return !this.pending;
  }

  // Only this attempt may spend the approval. Always run the game's own
  // start checks again, including the current roster and content choices.
  confirm(key: string, start: () => void): void {
    if (!key || this.pending !== key) return;
    this.pending = '';
    this.approved = key;
    try { start(); }
    finally { this.approved = ''; }
  }
}
