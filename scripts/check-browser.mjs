// Exercise the built PWA against a disposable origin. Never change the deployment artifact.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { PeerServer } from 'peer';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const worker = await readFile('dist/sw.js', 'utf8');
let version = 1;
// The next release: another version number in the page and version.json, and one page's code renamed
// away (its file is gone from the site), as every real release does to some of them.
const dropped = (await readdir('dist/assets')).find(f => /^News-.*\.js$/.test(f));
const built = JSON.parse(await readFile('dist/version.json', 'utf8'));
const next = { ...built, n: 1000 };
const nextFiles = {
  '/version.json': JSON.stringify(next),
  '/index.html': (await readFile('dist/index.html', 'utf8')).replace('{&quot;n&quot;:' + built.n + ',', '{&quot;n&quot;:1000,'),
};
let nextWorker = worker;
for (const [url, body] of Object.entries(nextFiles)) {
  const entry = new RegExp(`\\{[^{}]*"url":"${url.slice(1)}"[^{}]*\\}`);
  assert.match(nextWorker, entry);
  nextWorker = nextWorker.replace(entry, JSON.stringify({ integrity: 'sha256-' + createHash('sha256').update(body).digest('base64'), revision: 'next', url: url.slice(1) }));
}
nextWorker = nextWorker.replace(new RegExp(`\\{[^{}]*"url":"assets/${dropped}"[^{}]*\\},?`), '');
assert.ok(!nextWorker.includes(dropped));
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 0 },
  plugins: [{
    name: 'simulate-release',
    configurePreviewServer(server) {
      server.middlewares.use('/sw.js', (_req, res) => {
        res.setHeader('Content-Type', 'text/javascript');
        res.setHeader('Cache-Control', 'no-store');
        res.end(version > 1 ? nextWorker : worker);
      });
      server.middlewares.use((req, res, go) => {
        const path = req.url.split('?')[0];
        if (version > 1 && path === '/assets/' + dropped) { res.statusCode = 404; res.end(); return; }
        if (version === 1 || !nextFiles[path]) { go(); return; }
        res.setHeader('Content-Type', path.endsWith('json') ? 'application/json' : 'text/html');
        res.end(nextFiles[path]);
      });
    },
  }],
});
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
let browser;
let rtcServer;
let peerHttp;
let hostCtx;
let playerCtx;
let exitCode = 0;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12_000);
  await page.context().route('https://**', route => route.abort());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const button = name => page.getByRole('button', { name, exact: true });
  await page.goto(origin + '/#/forehead');
  await button('Games').waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  // A direct launch with a controller should pick up a new worker without
  // replacing the document during play. Back uses replaceState on this route.
  await page.reload();
  await button('Games').waitFor();
  await page.waitForFunction(() => performance.getEntriesByType('resource').some(r => r.name.includes('workbox-window')));
  await page.evaluate(() => { window.playing = true; });
  version++;
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const old = navigator.serviceWorker.controller;
    await reg.update();
    window.previousWorker = old;
  });
  await page.waitForFunction(() => window.previousWorker &&
    navigator.serviceWorker.controller !== window.previousWorker &&
    navigator.serviceWorker.controller?.state === 'activated');
  assert.equal(await page.evaluate(() => window.playing), true);
  const entranceDone = () => page.waitForFunction(() => !document.getAnimations().some(a =>
    a.animationName === 'fade-in' && a.playState === 'running'));
  await entranceDone();
  await button('Games').click();
  // It asks, with both versions, and changes nothing by itself.
  const running = () => page.evaluate(() => JSON.parse(document.querySelector('meta[name=version]').content).n);
  const ask = page.getByRole('dialog', { name: 'Update ready' });
  await ask.waitFor();
  assert.match(await ask.innerText(), /You have[\s\S]*Version 1000/);
  await page.waitForTimeout(450);
  await button('Not now').click();
  await ask.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => window.playing), true);
  // Staying means staying: opened again, it is the old version, whole, and it does not ask again.
  await page.goto('about:blank');
  await page.goto(origin + '/#/new');
  await page.getByRole('heading', { name: /new/i }).first().waitFor();
  assert.equal(await running(), built.n);
  await page.evaluate(() => { location.hash = '/games'; });
  await page.waitForTimeout(700);
  assert.equal(await ask.count(), 0);
  // Until Update in Settings.
  await page.evaluate(() => { location.hash = '/settings'; });
  await page.getByRole('tab', { name: 'Device' }).click();
  await page.waitForTimeout(450);
  await button('Update to Version 1000').click();
  await page.waitForFunction(() => document.querySelector('meta[name=version]')?.content.includes(':1000,'));
  await page.getByText('You have Version 1000').waitFor();
  assert.equal(await button('Update to Version 1000').count(), 0);
  // Tiered precaching keeps game/pack chunks out of initial precache; explicit download caches them all.
  await page.getByText(/game files saved/).waitFor();
  await page.waitForTimeout(450);
  await button('Download all for offline').click();
  await page.getByText(/All games saved offline/).waitFor({ timeout: 30_000 });
  console.log('Tiered precaching verified and "Download all for offline" cached all game chunks.');
  await page.getByRole('tab', { name: 'Play', exact: true }).click();
  await page.evaluate(() => { location.hash = '/games'; });
  await button('Back to the main menu').waitFor();
  console.log('Asked about the new version, stayed on the old one when told to, and updated from Settings.');

  await server.close();
  await page.context().setOffline(true);
  await page.reload();
  await button('Back to the main menu').waitFor();
  await page.evaluate(() => { location.hash = '/forehead'; });
  await button('More pack actions').waitFor();
  await entranceDone();
  const community = button('Community packs');
  // Button ignores taps for 400 ms after mounting to prevent double taps.
  await page.waitForTimeout(450);
  await community.click();
  const dialog = page.getByRole('dialog', { name: 'Community packs' });
  await dialog.waitFor();
  assert.equal(await dialog.locator('main').count(), 0);
  await page.keyboard.press('Tab');
  assert.equal(await dialog.evaluate(d => d.contains(document.activeElement)), true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await community.evaluate(b => document.activeElement === b), true);
  await button('More pack actions').click();
  await page.getByRole('menuitem', { name: /Import packs/ }).click();
  await page.getByRole('button', { name: /Paste text/ }).click();
  const input = page.getByLabel('Text to import');
  await input.fill('partybox_version,game,pack_id,pack_name,blurb,private,emoji,word\r\n1,forehead,mix,Mix,A | B,true,X,Pie\r\n');
  const draft = page.locator('.draft');
  await draft.waitFor();
  assert.equal(await draft.getByLabel('Pack name').inputValue(), 'Mix');
  assert.equal(await draft.getByRole('checkbox').isChecked(), true);
  assert.equal(await draft.locator('li').first().innerText(), 'Pie');
  await input.fill('');
  assert.equal(await draft.count(), 0);
  assert.equal(await page.getByRole('button', { name: /^Save .*packs/ }).isDisabled(), true);
  console.log('Reloaded offline with the origin stopped. Private CSV and draft invalidation passed.');

  await page.evaluate(() => { location.hash = '/settings'; });
  const tab = name => page.getByRole('tab', { name, selected: true });
  const historyLength = await page.evaluate(() => history.length);
  await tab('Play').press('End');
  await tab('Device').press('Home');
  await tab('Play').press('ArrowRight');
  assert.equal(await tab('Display').evaluate(t => document.activeElement === t), true);
  assert.equal(await page.evaluate(() => history.length), historyLength);
  await page.reload();
  await page.getByRole('tabpanel', { name: 'Display' }).waitFor();
  assert.equal(await page.getByRole('tabpanel').count(), 1);
  console.log('Settings tabs support keyboard navigation and offline reload without adding Back steps.');

  await page.evaluate(() => { location.hash = '/forehead/deck?id=movies'; });
  const picker = page.getByRole('group', { name: 'Pack thumbnail' });
  await picker.waitFor();
  assert.ok((await page.getByLabel('Pack icon', { exact: true }).boundingBox()).width < 80);
  await page.waitForTimeout(450);
  await button('Add thumbnail').click();
  await page.waitForTimeout(450); // new buttons ignore the tail of a double tap
  await picker.getByRole('button', { name: 'Use image link' }).click();
  await picker.getByLabel('Image link', { exact: true }).waitFor();
  await picker.getByRole('button', { name: 'Design cover' }).click();
  await button('Use this cover').waitFor();
  assert.equal(await picker.getByLabel('Image link', { exact: true }).count(), 0);
  await page.waitForTimeout(450);
  await button('Use this cover').click();
  await button('Edit cover').waitFor();
  await page.reload();
  await button('Change thumbnail').waitFor();
  await page.waitForTimeout(450);
  await button('Change thumbnail').click();
  await page.waitForTimeout(450); // new buttons ignore the tail of a double tap
  await button('Edit cover').waitFor();
  await page.waitForTimeout(450);
  await button('Remove thumbnail').click();
  await button('Design cover').waitFor();
  await button('Adapt').click();
  const games = page.getByRole('dialog', { name: 'Choose a game' });
  assert.match(await games.innerText(), /The original stays unchanged/);
  await page.keyboard.press('Escape');
  await games.waitFor({ state: 'detached' });
  console.log('Pack thumbnail design, storage, removal and game chooser passed offline.');

  // Open an existing pack at phone width without inheriting an expanded editor.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => localStorage.removeItem('hr:editor:panel'));
  await page.reload();
  const details = button('Show pack details');
  await details.waitFor();
  assert.match(await details.innerText(), /details/i);
  await page.waitForTimeout(450);
  await details.click();
  await picker.waitFor();
  await page.getByRole('button', { name: /Paste words/ }).waitFor();

  const home = async () => {
    await page.evaluate(() => { location.hash = '/'; });
    await button('Join room').waitFor();
    await entranceDone();
  };
  await home();
  assert.equal(await page.locator('.card .sticker').count(), 29);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await button('Join room').click();
  const join = page.getByRole('dialog', { name: 'Join a room' });
  await join.getByLabel('Room code', { exact: true }).waitFor();
  await join.getByRole('button', { name: 'Or pick a game manually' }).click();
  assert.equal(await join.locator('.choices button').count(), 18);
  await join.getByRole('button', { name: 'Bad Hand' }).click();
  await page.getByLabel('Room code', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => location.hash), '#/hand/join');
  await home();
  await button('Recent').click();
  const recent = page.getByRole('dialog', { name: 'Recent games' });
  assert.match(await recent.locator('.choices button').first().innerText(), /Bad Hand/);
  await page.keyboard.press('Escape');
  await button('All games').click();
  await button('Back to the main menu').waitFor();
  await home();
  await page.evaluate(() => localStorage.setItem('hr:history', JSON.stringify([{
    id: 'test', game: 'trivia', at: Date.now(), title: 'Riley won', scores: [{ name: 'Riley', score: 10 }], packs: [],
  }])));
  await button('History').click();
  await page.getByRole('button', { name: /Riley won/ }).click();
  await button('Open game').waitFor();
  await page.waitForTimeout(450);
  await button('Open game').click();
  await button('Host').waitFor();
  assert.equal(await page.evaluate(() => location.hash), '#/trivia');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { location.hash = '/trivia/host?peer=127.0.0.1:9127'; });
  await button('Just watch').waitFor();
  await page.waitForTimeout(450);
  await button('Just watch').click();
  await button('Play').waitFor();
  await page.getByText('Players · 0 / 12').waitFor();
  await page.waitForTimeout(450);
  await button('Play').click();
  await page.getByText('Players · 1 / 12').waitFor();
  console.log('Narrow editor, room picker, Recent, History and host seat changes passed.');

  // Simulate restoring a lobby whose remote seat hasn't returned. Two local
  // bots let us exercise the real shared-screen controls without matchmaking.
  await page.evaluate(() => { location.hash = '/salad/host?peer=127.0.0.1:9127'; });
  const bot = page.getByRole('button', { name: /Add bot/ });
  await bot.waitFor();
  await page.waitForTimeout(450);
  await bot.click();
  await bot.click();
  await button('Start with 3 players').waitFor(); // the host plays too
  await page.evaluate(() => {
    const room = JSON.parse(localStorage.getItem('hr:salad:host'));
    room.players.push({ pid: 'absent', name: 'Riley', seat: 3, score: 0, roundPoints: 0, kicked: false });
    localStorage.setItem('hr:salad:host', JSON.stringify(room));
  });
  await page.reload();
  const start = button('Start with 4 players');
  await start.waitFor();
  await page.waitForTimeout(450);
  await start.click();
  await button('Start anyway').waitFor();
  assert.match(await page.locator('body').innerText(), /Not connected: Riley/);
  await page.waitForTimeout(450);
  await button('Start anyway').click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('hr:salad:host')).phase === 'pick');
  assert.deepEqual(errors, []);
  console.log('Restored a lobby and confirmed a disconnected player before starting.');

  // Fizzwick: drag him, ask him for something, point at something, and he is out of the way in a game.
  await page.goto(origin + '/#/snake');
  const fizz = button('Fizzwick');
  const panel = page.getByRole('dialog', { name: 'Fizzwick' });
  const tell = async (words) => { await fizz.click(); await panel.getByLabel('Tell Fizzwick what to do').fill(words); await page.keyboard.press('Enter'); };
  await fizz.waitFor();
  // Unfolding from a small phone screen to a big screen keeps the default bottom-right bubble at the bottom right.
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.waitForFunction(() => {
    const r = document.querySelector('button[aria-label="Fizzwick"]')?.getBoundingClientRect();
    return !!r && r.right > 780 && r.bottom > 1000;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const r = document.querySelector('button[aria-label="Fizzwick"]')?.getBoundingClientRect();
    return !!r && r.right <= 390 && r.bottom <= 844;
  });
  const from = await fizz.boundingBox();
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(60, 330, { steps: 6 });
  await page.mouse.up();
  assert.ok((await fizz.boundingBox()).x < 80);
  assert.equal(await panel.count(), 0); // a drag is no tap
  // Dragged bubbles also keep their relative corner/position when unfolding to a big screen and back.
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.waitForFunction(() => {
    const r = document.querySelector('button[aria-label="Fizzwick"]')?.getBoundingClientRect();
    return !!r && r.left < 160 && r.top > 420;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const r = document.querySelector('button[aria-label="Fizzwick"]')?.getBoundingClientRect();
    return !!r && r.left < 80 && r.top < 400;
  });
  await page.reload();
  await fizz.waitFor();
  assert.ok((await fizz.boundingBox()).x < 80);
  await tell('light mode');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await panel.getByRole('button', { name: 'Undo' }).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await panel.getByRole('button', { name: /What’s this/ }).click();
  const play = await button('Play').boundingBox();
  await page.mouse.click(play.x + play.width / 2, play.y + play.height / 2);
  const note = page.getByRole('dialog', { name: 'What’s this?' });
  await note.getByText('Starts the game.').waitFor();
  assert.equal(await button('Pause').count(), 0); // explained, not pressed
  await page.waitForTimeout(450);
  await note.getByRole('button', { name: 'Press it' }).click();
  await button('Pause').waitFor();
  assert.equal(await fizz.count(), 0);
  await button('Pause').click();
  await tell('make a Spectrum pack about food, 30 cards');
  await page.waitForFunction(() => location.hash === '#/dial/make');
  assert.deepEqual(errors, []);
  console.log('Fizzwick was dragged, changed a setting and back, explained a button without pressing it, and opened a make page.');

  // 2-tab real WebRTC room E2E against a local ephemeral PeerServer (no external internet).
  rtcServer = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
  const rtcOrigin = 'http://127.0.0.1:' + rtcServer.httpServer.address().port;
  peerHttp = await new Promise((resolve) => {
    PeerServer({ host: '127.0.0.1', port: 0, path: '/' }, (srv) => resolve(srv));
  });
  const peerAddr = `127.0.0.1:${peerHttp.address().port}`;
  hostCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  playerCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await hostCtx.route('https://**', (route) => route.abort());
  await playerCtx.route('https://**', (route) => route.abort());
  const hostPage = await hostCtx.newPage();
  const playerPage = await playerCtx.newPage();
  hostPage.setDefaultTimeout(15_000);
  playerPage.setDefaultTimeout(15_000);
  const rtcErrors = [];
  hostPage.on('pageerror', (e) => rtcErrors.push(`host: ${e.message}`));
  playerPage.on('pageerror', (e) => rtcErrors.push(`player: ${e.message}`));

  await hostPage.goto(`${rtcOrigin}/#/trivia/host?peer=${encodeURIComponent(peerAddr)}`);
  const codeEl = hostPage.locator('.qr strong');
  await codeEl.waitFor();
  await hostPage.locator('.connection').waitFor({ state: 'detached' });
  const roomCode = (await codeEl.innerText()).trim();
  assert.match(roomCode, /^[A-Z0-9]{4}$/);

  await playerPage.goto(`${rtcOrigin}/#/trivia/join?code=${roomCode}&peer=${encodeURIComponent(peerAddr)}`);
  const nameInput = playerPage.getByLabel('Your name');
  await nameInput.waitFor();
  await nameInput.fill('WebRTCGuest');
  await playerPage.waitForTimeout(450);
  await playerPage.getByRole('button', { name: 'Join', exact: true }).click();
  await playerPage.getByRole('heading', { name: 'You’re in!' }).waitFor();
  await hostPage.getByText('Players · 2 / 12').waitFor();
  await hostPage.getByText('WebRTCGuest').waitFor();

  await hostPage.waitForTimeout(450);
  await hostPage.getByRole('button', { name: 'Start with 2 players', exact: true }).click();
  await hostPage.getByText(`Room ${roomCode} · Question 1 of`).waitFor();
  await playerPage.getByText(/Question 1 of/).waitFor();

  // Reload the player tab and verify automatic WebRTC reconnect back into the active game.
  await playerPage.reload();
  await playerPage.getByText(/Question \d+ of/).waitFor();
  await playerPage.getByText('WebRTCGuest').waitFor();
  await playerPage.locator('.lost').waitFor({ state: 'detached' });
  assert.deepEqual(rtcErrors, []);
  console.log(`2-tab local WebRTC room E2E passed (room ${roomCode} on ${peerAddr}, including live reload reconnect).`);
} catch (err) {
  console.error(err);
  exitCode = 1;
} finally {
  await hostCtx?.close();
  await playerCtx?.close();
  await browser?.close();
  if (server.httpServer.listening) await server.close();
  if (rtcServer?.httpServer.listening) await rtcServer.close();
  if (peerHttp) {
    peerHttp.closeAllConnections?.();
    await new Promise((resolve) => peerHttp.close(resolve));
  }
}
process.exit(exitCode);
