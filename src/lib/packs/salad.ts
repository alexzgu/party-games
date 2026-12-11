import type { SaladPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered } from './customStore';

const saladFiles = import.meta.glob<SaladPack>('../../content/salad/*.json', { eager: true, import: 'default' });
const builtinSalad = ordered(Object.values(saladFiles), ['classic']);
registerBuiltins('salad', builtinSalad);

export const saladPacks = (): SaladPack[] => builtinSalad.slice();
