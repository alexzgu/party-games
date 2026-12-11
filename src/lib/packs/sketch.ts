import type { SketchPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customSketch } from './stores';

const sketchFiles = import.meta.glob<SketchPack>('../../content/sketch/*.json', { eager: true, import: 'default' });
const builtinSketch = ordered(Object.values(sketchFiles), ['classic', 'after-dark']);
registerBuiltins('sketch', builtinSketch);

export { customSketch };
export const sketchPacks = (): SketchPack[] => merged(customSketch.saved(), builtinSketch);
