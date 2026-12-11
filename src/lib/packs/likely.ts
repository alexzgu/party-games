import type { LikelyPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customLikely } from './stores';

const likelyFiles = import.meta.glob<LikelyPack>('../../content/likely/*.json', { eager: true, import: 'default' });
const builtinLikely = ordered(Object.values(likelyFiles), ['classic', 'after-dark']);
registerBuiltins('likely', builtinLikely);

export { customLikely };
export const likelyPacks = (): LikelyPack[] => merged(customLikely.saved(), builtinLikely);
