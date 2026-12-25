import type { Snippet } from 'svelte';

/** Given to a game's player screen on the device that opened the room: the host's buttons, and where Back goes (the room stays open). */
export interface Hosted { tools: Snippet; back: () => void; resume: () => void }
