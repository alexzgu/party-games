import type { TabooPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customTaboo } from './stores';

const tabooFiles = import.meta.glob<TabooPack>('../../content/taboo/*.json', { eager: true, import: 'default' });
const builtinTaboo = ordered(Object.values(tabooFiles), ['classic', 'pop-culture', 'after-dark']);
registerBuiltins('taboo', builtinTaboo);

export { customTaboo };
export const tabooPacks = (): TabooPack[] => merged(customTaboo.saved(), builtinTaboo);
