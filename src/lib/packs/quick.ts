import type { QuickPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customQuick } from './stores';

const quickFiles = import.meta.glob<QuickPack>('../../content/quick/*.json', { eager: true, import: 'default' });
const builtinQuick = ordered(Object.values(quickFiles), ['classic', 'pop-culture', 'after-dark']);
registerBuiltins('quick', builtinQuick);

export { customQuick };
export const quickPacks = (): QuickPack[] => merged(customQuick.saved(), builtinQuick);
