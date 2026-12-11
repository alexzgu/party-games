import type { GibberishPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customGibberish } from './stores';

const gibberishFiles = import.meta.glob<GibberishPack>('../../content/gibberish/*.json', { eager: true, import: 'default' });
const builtinGibberish = ordered(Object.values(gibberishFiles), ['classic', 'pop', 'sayings', 'after-dark']);
registerBuiltins('gibberish', builtinGibberish);

export { customGibberish };
export const gibberishPacks = (): GibberishPack[] => merged(customGibberish.saved(), builtinGibberish);
