import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { posix as path } from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

function staticImports(source: string): string[] {
  const file = ts.createSourceFile('graph.ts', source, ts.ScriptTarget.Latest);
  const imports: string[] = [];
  for (const statement of file.statements) {
    // Under verbatimModuleSyntax, inline type specifiers alone leave an empty runtime import.
    const specifier = ts.isImportDeclaration(statement) && !statement.importClause?.isTypeOnly
      ? statement.moduleSpecifier
      : ts.isExportDeclaration(statement) && !statement.isTypeOnly ? statement.moduleSpecifier : undefined;
    if (specifier && ts.isStringLiteral(specifier)) imports.push(specifier.text);
  }
  return imports;
}

const absolute = (file: string) => fileURLToPath(new URL(`../../${file}`, import.meta.url));
const blocked = new Set(['src/lib/content.ts', 'src/lib/claude.ts', 'src/lib/library.ts', 'src/lib/packfile.ts', '@anthropic-ai/sdk']);

function blockedPaths(entry: string): string[] {
  const seen = new Set<string>();
  const leaks: string[] = [];
  function visit(file: string, chain: string[]) {
    if (seen.has(file)) return;
    seen.add(file);
    const trail = [...chain, file];
    if (blocked.has(file) || file.startsWith('@anthropic-ai/sdk/')) {
      leaks.push(trail.join(' → '));
      return;
    }
    if (!file.startsWith('src/')) return;
    const source = readFileSync(absolute(file), 'utf8');
    let scripts = [source];
    if (file.endsWith('.svelte')) {
      const { instance, module } = parse(source, { filename: file, modern: true });
      scripts = [instance, module].flatMap((script) => {
        if (!script) return [];
        // The Svelte parser includes Acorn's offsets, though ESTree's Program type omits them.
        const { start, end } = script.content as typeof script.content & { start: number; end: number };
        return [source.slice(start, end)];
      });
    }
    for (const specifier of scripts.flatMap(staticImports)) {
      const target = specifier.startsWith('.') ? path.join(path.dirname(file), specifier) : specifier;
      const local = [target, `${target}.ts`, `${target}/index.ts`]
        .find((candidate) => /\.(ts|svelte)$/.test(candidate) && existsSync(absolute(candidate)));
      visit(local ?? specifier, trail);
    }
  }
  visit(entry, []);
  return leaks;
}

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

  it('keeps pack stores, the Community library and the SDK off the static entry graph', () => {
    expect(blockedPaths('src/main.ts')).toEqual([]);
  });
});
