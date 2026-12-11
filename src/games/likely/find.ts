// Most Likely To's packs in the shared pack list.
import { customLikely } from '../../lib/packs/likely';
import type { LikelyPack } from '../../lib/packTypes';
import { listEntry } from '../../lib/listPack';
import type { PackEntry } from '../../lib/packList';
import { LIKELY_LISTS } from './rules';

/** A pack as the game settings' pack list shows it: "60 prompts". */
export const packEntry = (p: LikelyPack): PackEntry => listEntry(LIKELY_LISTS, p, customLikely.isEdited(p.id));
