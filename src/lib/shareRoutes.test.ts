// Every route that adds to a saved pack ends in `ShareChoice.added`, which sends nothing (its own
// tests are in shareChoice.svelte.test.ts): read from each screen's source, so a new editor or a
// changed handler cannot slip a publishing call into one.
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>(['../components/*.svelte', '../games/*/*.svelte'], { query: '?raw', import: 'default', eager: true });
const PUBLISHING = /\b(share\.saved|share\.stamp|shareWizardPack|publishPack|shareByHand)\(/;

/** The body of `function name(` in `src` (up to the line that closes it at the same indent). */
function body(src: string, name: string): string {
  const at = src.search(new RegExp(`\\n(\\s*)function ${name}\\(`));
  if (at < 0) return '';
  const indent = /\n(\s*)/.exec(src.slice(at))![1];
  const end = src.indexOf(`\n${indent}}\n`, at + 1);
  return src.slice(at, end);
}

describe('a save that adds to a saved pack', () => {
  const editors = Object.entries(sources).filter(([, src]) => src.includes('<AddMore'));

  it('is in every pack editor with Add more', () => {
    expect(editors.map(([path]) => path.split('/').slice(-2).join('/')).sort()).toEqual([
      'components/ListPackEditor.svelte', 'dial/PackEditor.svelte', 'forehead/DeckEditor.svelte', 'forehead/Results.svelte', 'gibberish/PackEditor.svelte',
      'quick/PackEditor.svelte', 'quiz/BoardEditor.svelte', 'snark/PackEditor.svelte', 'taboo/PackEditor.svelte', 'taboo/Win.svelte',
    ]);
  });

  it('ends in ShareChoice.added and never calls anything that publishes, in every Add more handler', () => {
    for (const [path, src] of editors) {
      const handlers = [...src.matchAll(/onadd=\{(?:\([^)]*\) => )?(\w+)/g)].map((m) => m[1]);
      expect(handlers.length, path).toBeGreaterThan(0);
      for (const name of handlers) {
        const fn = body(src, name);
        expect(fn, `${path} ${name}`).toContain('share.added(');
        expect(fn, `${path} ${name}`).not.toMatch(PUBLISHING);
      }
    }
  });
});
