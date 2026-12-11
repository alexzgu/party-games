import type { SnarkPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customSnark } from './stores';

const snarkFiles = import.meta.glob<SnarkPack>('../../content/snark/*.json', { eager: true, import: 'default' });
const builtinSnark = ordered(Object.values(snarkFiles), ['classic', 'after-dark']);
registerBuiltins('snark', builtinSnark);

export { customSnark };
export const snarkPacks = (): SnarkPack[] => merged(customSnark.saved(), builtinSnark);
