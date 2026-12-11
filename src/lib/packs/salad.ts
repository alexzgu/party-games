import type { SaladPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { sanitizeSaladSecrets } from '../../games/salad/packRules';
import { packWrites } from '../packWrites.svelte';
import { merged, ordered } from './customStore';
import { customSalad } from './stores';

const saladFiles = import.meta.glob<SaladPack>('../../content/salad/*.json', { eager: true, import: 'default' });
const builtinSalad = ordered(Object.values(saladFiles), ['classic']);
registerBuiltins('salad', builtinSalad);

export { customSalad };
export const saladPacks = (): SaladPack[] => builtinSalad.slice();

export function allSaladPacks(): SaladPack[] {
  packWrites();
  const saved = customSalad.saved().map((pack) => ({
    ...pack, secrets: sanitizeSaladSecrets(pack.secrets).secrets,
  })).filter((pack) => pack.secrets.length);
  return merged(saved, builtinSalad);
}
