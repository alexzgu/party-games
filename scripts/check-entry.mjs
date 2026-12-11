import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const index = new URL('../dist/index.html', import.meta.url);
const html = readFileSync(index, 'utf8');
const tags = [...html.matchAll(/<(script|link)\b([^>]*)>/gi)];
const chunks = new Set();
let foundEntry = false;

for (const [, tag, attrs] of tags) {
  const attributes = Object.fromEntries(
    [...attrs.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
      .map(([, key, double, single, bare]) => [key.toLowerCase(), double ?? single ?? bare]),
  );
  if (tag.toLowerCase() === 'script' && attributes.type === 'module' && attributes.src) {
    foundEntry = true;
    chunks.add(new URL(attributes.src, index).href);
  }
  if (tag.toLowerCase() === 'link' && attributes.rel === 'modulepreload' && attributes.href) {
    chunks.add(new URL(attributes.href, index).href);
  }
}

if (!foundEntry) throw new Error('No module entry script in dist/index.html. Run npm run build first.');

for (const url of chunks) {
  const name = new URL(url).pathname.split('/').at(-1);
  const chunk = readFileSync(new URL(url));
  console.log(`${name}: ${chunk.length} B raw, ${gzipSync(chunk).length} B gzip`);
  for (const [marker, source] of [
    ['dangerouslyAllowBrowser', 'Anthropic SDK'],
    ['Blockbusters, classics and cult hits', 'built-in movie pack'],
  ]) {
    if (chunk.includes(marker)) {
      console.error(`${name} unexpectedly includes the ${source}.`);
      process.exitCode = 1;
    }
  }
}
