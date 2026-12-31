import { describe, expect, it } from 'vitest';
import { reach, staticImports } from '../test/importGraph';

const blockedFiles = new Set(['src/lib/content.ts', 'src/lib/claude.ts', 'src/lib/library.ts', 'src/lib/packfile.ts', '@anthropic-ai/sdk']);
const blocked = (file: string) =>
  blockedFiles.has(file) || file.startsWith('@anthropic-ai/sdk/') || file.startsWith('src/lib/packs/');

describe('startup dependency graph', () => {
  it('counts inline type imports, side effects and re-exports, but not type-only or dynamic imports', () => {
    expect(staticImports(`
      import type { TypeOnly } from './types';
      import { type Inline } from './inline';
      import './side-effects';
      export type { OtherType } from './types';
      export * from './re-export';
      const deferred = () => import('./lazy');
    `)).toEqual(['./inline', './side-effects', './re-export']);
  });

  it('keeps pack stores, per-game packs, the Community library and the SDK off the static entry graph', () => {
    expect([...reach('src/main.ts')].filter(blocked)).toEqual([]);
  });

  it('keeps @anthropic-ai/sdk out of src/lib/claude.ts as well', () => {
    const isSdk = (file: string) => file === '@anthropic-ai/sdk' || file.startsWith('@anthropic-ai/sdk/');
    expect([...reach('src/lib/claude.ts')].filter(isSdk)).toEqual([]);
  });
});
