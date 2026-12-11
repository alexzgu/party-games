import type { RatherPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customRather } from './stores';

const ratherFiles = import.meta.glob<RatherPack>('../../content/rather/*.json', { eager: true, import: 'default' });
const builtinRather = ordered(Object.values(ratherFiles), ['classic', 'after-dark']);
registerBuiltins('rather', builtinRather);

export { customRather };
export const ratherPacks = (): RatherPack[] => merged(customRather.saved(), builtinRather);
