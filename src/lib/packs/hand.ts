import type { HandPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customHand } from './stores';

const handFiles = import.meta.glob<HandPack>('../../content/hand/*.json', { eager: true, import: 'default' });
const builtinHand = ordered(Object.values(handFiles), ['classic', 'after-dark']);
registerBuiltins('hand', builtinHand);

export { customHand };
export const handPacks = (): HandPack[] => merged(customHand.saved(), builtinHand);
