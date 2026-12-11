import type { SpectrumPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customSpectra } from './stores';

// A dial file holds one pack, or several under `packs` (the original spectra.json).
const dialFiles = import.meta.glob<SpectrumPack | { packs: SpectrumPack[] }>('../../content/dial/*.json', { eager: true, import: 'default' });
const builtinSpectra = ordered(Object.values(dialFiles).flatMap((f) => ('packs' in f ? f.packs : [f])), ['classic', 'deep', 'nerdy', 'after-dark']);
registerBuiltins('dial', builtinSpectra);

export { customSpectra };
export const spectrumPacks = (): SpectrumPack[] => merged(customSpectra.saved(), builtinSpectra);
