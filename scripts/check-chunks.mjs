// After `npm run build`: each game's built-in packs must ship in a chunk of their own.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const content = new URL('../src/content/', import.meta.url);
const assets = new URL('../dist/assets/', import.meta.url);
const blurbs = new Map();
for (const game of readdirSync(content, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  const files = readdirSync(new URL(`${game}/`, content)).filter((name) => name.endsWith('.json')).sort();
  blurbs.set(game, files.flatMap((name) => {
    const d = JSON.parse(readFileSync(new URL(`${game}/${name}`, content), 'utf8'));
    return (d.packs ?? [d]).map((pack) => String(pack.blurb ?? ''));
  }));
}

// The first pack's blurb gives the marker, or the next one whose 20+ character run no other game's blurbs share.
const markers = new Map();
for (const [game, list] of blurbs) {
  const others = [...blurbs].filter(([g]) => g !== game).flatMap(([, l]) => l).join('\n');
  const marker = list.flatMap((blurb) => (blurb.match(/[A-Za-z0-9 ]{20,}/g) ?? []).map((run) => run.trim()))
    .find((run) => run.length >= 20 && !others.includes(run));
  if (marker) markers.set(game, marker);
  else {
    console.error(`No unique 20+ character blurb marker for ${game}.`);
    process.exitCode = 1;
  }
}

const found = new Map([...markers.keys()].map((game) => [game, 0]));
const chunks = readdirSync(assets).filter((name) => name.endsWith('.js')).sort();
if (!chunks.length) throw new Error('No JS chunks in dist/assets. Run npm run build first.');
for (const name of chunks) {
  const chunk = readFileSync(new URL(name, assets));
  const text = chunk.toString('utf8');
  const games = [...markers].filter(([, marker]) => text.includes(marker)).map(([game]) => game);
  if (!games.length) continue;
  for (const game of games) found.set(game, found.get(game) + 1);
  console.log(`${games.join(' + ')}: ${name}: ${chunk.length} B raw, ${gzipSync(chunk).length} B gzip`);
  if (games.length > 1) {
    console.error(`${name} mixes built-in content from ${games.join(', ')}.`);
    process.exitCode = 1;
  }
}
for (const [game, count] of found) {
  if (!count) {
    console.error(`No built chunk holds ${game} content (marker "${markers.get(game)}").`);
    process.exitCode = 1;
  }
}
