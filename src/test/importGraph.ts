import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { posix as path } from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';

/** Runtime import specifiers of one script, as `verbatimModuleSyntax` emits them (dynamic `import(` is not followed). */
export function staticImports(source: string): string[] {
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

function scripts(file: string): string[] {
  const source = readFileSync(absolute(file), 'utf8');
  if (!file.endsWith('.svelte')) return [source];
  const { instance, module } = parse(source, { filename: file, modern: true });
  return [instance, module].flatMap((script) => {
    if (!script) return [];
    // The Svelte parser includes Acorn's offsets, though ESTree's Program type omits them.
    const { start, end } = script.content as typeof script.content & { start: number; end: number };
    return [source.slice(start, end)];
  });
}

/** Every module statically reachable from `entry` (repo-relative), itself included; packages appear by specifier, unwalked. */
export function reach(entry: string): Set<string> {
  const seen = new Set<string>();
  const pending = [entry];
  while (pending.length) {
    const file = pending.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!file.startsWith('src/')) continue;
    for (const specifier of scripts(file).flatMap(staticImports)) {
      const target = specifier.startsWith('.') ? path.join(path.dirname(file), specifier) : specifier;
      const local = [target, `${target}.ts`, `${target}/index.ts`]
        .find((candidate) => /\.(ts|svelte)$/.test(candidate) && existsSync(absolute(candidate)));
      pending.push(local ?? specifier);
    }
  }
  return seen;
}
