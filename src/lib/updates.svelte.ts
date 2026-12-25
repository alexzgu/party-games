// Whether a newer version is downloaded and ready, and whether the app is asking about it now.
import type { Version } from './version';

export const updates = $state<{ next: Version | null; asking: boolean }>({ next: null, asking: false });
