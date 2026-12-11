import type { BrawlPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customBrawl } from './stores';

const brawlFiles = import.meta.glob<BrawlPack>('../../content/brawl/*.json', { eager: true, import: 'default' });
const builtinBrawl = ordered(Object.values(brawlFiles), ['classic', 'after-dark']);
registerBuiltins('brawl', builtinBrawl);

export { customBrawl };
export const brawlPacks = (): BrawlPack[] => merged(customBrawl.saved(), builtinBrawl);
