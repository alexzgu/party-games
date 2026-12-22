<script lang="ts">
  // Import sheet for any game's packs. A file or pasted text is read here at once (parsePackImport:
  // no network, nothing saved) and the packs found are listed to check and edit. ✨ Smart import
  // with AI is opt-in: only then is packSmartImport (and the AI client with it) loaded, and its pack
  // joins the same list. Nothing is saved until Save; a failed save leaves the list as it was.
  import Popup from './Popup.svelte';
  import Button from './Button.svelte';
  import type { PackTransferGameId } from '../lib/packTypes';
  import { commitTransferPacks, HEAD_BYTES, tooBigMessage, MAX_FILE_BYTES, PACK_FILE_ACCEPT, sanitizeTransferPack, type TransferPack } from '../lib/packfile';
  import { countTransferItems, parsePackImport, validateImportDraft, type ImportDraft, type ImportParseResult } from '../lib/packTransfer';

  let { game, onclose, onimported }: { game: PackTransferGameId; onclose: () => void; onimported?: (ids: string[]) => void } = $props();

  const AI_LIMIT = '24,000'; // = SMART_IMPORT_MAX_CHARS, written out so packSmartImport loads only when asked for
  const LISTS = ['words', 'cards', 'categories', 'prompts', 'titles', 'questions', 'secrets', 'ideas', 'answers'];

  let mode: 'file' | 'paste' = $state('file');
  let text = $state('');
  let filename = $state('');
  let result = $state.raw<ImportParseResult | null>(null);
  let drafts: ImportDraft[] = $state([]);
  let problem = $state('');
  let aiBusy = $state(false);
  let aiChars = $state(0);
  let aiError = $state('');
  let saveError = $state('');
  let abort: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  let revision = 0;
  $effect(() => () => { revision++; abort?.abort(); clearTimeout(timer); });

  // Invalidate pending reads and drafts synchronously, before any await or debounce.
  function replaceInput(value = '', name = '') {
    clearTimeout(timer);
    cancelAi();
    text = value; filename = name; problem = ''; aiError = ''; saveError = '';
    result = null; drafts = [];
    return ++revision;
  }

  function switchMode(next: typeof mode) {
    if (mode === next) return;
    replaceInput();
    mode = next;
  }

  function read() {
    if (!text.trim()) return;
    result = parsePackImport(game, text, { filename });
    drafts = [...result.drafts];
  }

  async function chosen(e: Event & { currentTarget: HTMLInputElement }) {
    const f = e.currentTarget.files?.[0];
    e.currentTarget.value = ''; // the same file can be picked again
    const current = replaceInput('', f?.name);
    if (!f) return;
    try {
      const oversized = f.size > MAX_FILE_BYTES;
      const value = await (oversized ? f.slice(0, HEAD_BYTES) : f).text();
      if (current !== revision) return;
      if (oversized) { problem = tooBigMessage(value, game); return; }
      text = value;
      read();
    } catch {
      if (current === revision) problem = 'That file could not be read.';
    }
  }

  function typed(e: Event & { currentTarget: HTMLTextAreaElement }) {
    replaceInput(e.currentTarget.value);
    timer = setTimeout(read, 250);
  }

  async function smart() {
    if (!result || aiBusy) return;
    const ctl = (abort = new AbortController());
    aiBusy = true; aiChars = 0; aiError = '';
    try {
      const { runSmartPackImport } = await import('../lib/packSmartImport');
      if (ctl.signal.aborted) return;
      const r = await runSmartPackImport({ game, rawText: text, filename: filename || undefined, signal: ctl.signal, onProgress: (n) => { if (!ctl.signal.aborted) aiChars = n; } });
      if (ctl.signal.aborted) return;
      const s = sanitizeTransferPack(game, { ...r.rawPack, private: true });
      if (!s.ok) throw new Error(s.error);
      const itemCount = countTransferItems(game, s.pack);
      if (!itemCount) throw new Error('Smart import found no usable items.');
      const cut = r.truncated ? [`Only the first ${r.sentChars.toLocaleString()} of ${r.totalChars.toLocaleString()} characters were read.`] : [];
      drafts.push({
        name: s.pack.name,
        blurb: s.pack.blurb,
        private: true,
        emoji: 'emoji' in s.pack ? s.pack.emoji : undefined,
        pack: s.pack,
        warnings: [...cut, ...s.warnings],
        dropped: s.dropped,
        itemCount,
      });
    } catch (e) {
      if (!ctl.signal.aborted) aiError = e instanceof Error ? e.message : 'Smart import failed. Your list is unchanged.';
    } finally {
      if (abort === ctl) { abort = null; aiBusy = false; }
    }
  }

  function cancelAi() { abort?.abort(); abort = null; aiBusy = false; }

  function setPrivate(d: ImportDraft, on: boolean) {
    const p = d.pack as { private?: boolean };
    if (on) { d.private = true; p.private = true; } else { delete d.private; delete p.private; }
  }

  function preview(p: TransferPack): string[] {
    const rec = p as unknown as Record<string, unknown>;
    const list = LISTS.map((k) => rec[k]).find((v): v is unknown[] => Array.isArray(v) && v.length > 0) ?? [];
    return list.slice(0, 3).map((x) => {
      if (typeof x === 'string') return x;
      const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
      if (typeof o.left === 'string') return `${o.left} ↔ ${String(o.right ?? '')}`;
      const k = ['word', 'phrase', 'answer', 'name', 'prompt', 'clue'].find((f) => typeof o[f] === 'string');
      return k ? String(o[k]) : '…';
    });
  }

  function save() {
    if (!drafts.length || aiBusy) return;
    saveError = '';
    const packs: TransferPack[] = [];
    for (const d of $state.snapshot(drafts) as ImportDraft[]) {
      const synced: ImportDraft = { ...d, name: d.pack.name, blurb: d.pack.blurb, private: d.pack.private };
      const v = validateImportDraft(game, synced);
      if (!v.ok) { saveError = v.error; return; }
      packs.push(v.draft.pack);
    }
    const r = commitTransferPacks(game, packs);
    if (!r.ok) { saveError = r.error; return; }
    onimported?.(r.ids);
    onclose();
  }
  const totalDropped = $derived(drafts.reduce((n, d) => n + d.dropped, 0));
</script>

<Popup title="Import packs" {onclose}>
  <div class="tabs" role="group" aria-label="Import from">
    <button class:on={mode === 'file'} aria-pressed={mode === 'file'} onclick={() => switchMode('file')}>📂 File</button>
    <button class:on={mode === 'paste'} aria-pressed={mode === 'paste'} onclick={() => switchMode('paste')}>📋 Paste text</button>
  </div>
  {#if mode === 'file'}
    <label class="pick">
      <span>{filename || 'Choose a pack file, spreadsheet (CSV), text or web page'}</span>
      <input type="file" accept={PACK_FILE_ACCEPT + ',.html,.htm'} onchange={chosen} aria-label="File to import" />
    </label>
  {:else}
    <textarea rows="7" value={text} oninput={typed} aria-label="Text to import" placeholder="Paste a pack file, spreadsheet rows, a list or any text"></textarea>
  {/if}
  {#if problem}<p class="bad" role="alert">{problem}</p>{/if}

  {#if result}
    <p class="meta"><span class="badge">{result.format}</span> {drafts.length} {drafts.length === 1 ? 'pack' : 'packs'}{#if totalDropped} · {totalDropped} skipped{/if}</p>
    {#each result.errors ?? [] as e}<p class="bad">{e}</p>{/each}
    {#each result.warnings ?? [] as w}<p class="warn">{w}</p>{/each}
  {/if}

  {#each drafts as d, i (d)}
    <section class="draft">
      <div class="head">
        <input maxlength="40" bind:value={d.pack.name} aria-label="Pack name" />
        <button class="rm" aria-label="Remove {d.pack.name}" onclick={() => drafts.splice(i, 1)}>✕</button>
      </div>
      <input maxlength="80" bind:value={d.pack.blurb} aria-label="Description" placeholder="Short description" />
      <label class="priv"><input type="checkbox" checked={d.pack.private === true} onchange={(e) => setPrivate(d, e.currentTarget.checked)} /> Private (never shared)</label>
      <p class="meta">{countTransferItems(game, d.pack)} items{#if d.dropped} · {d.dropped} skipped{/if}</p>
      <ul>{#each preview(d.pack) as p}<li>{p}</li>{/each}</ul>
      {#each d.warnings ?? [] as w}<p class="warn">{w}</p>{/each}
    </section>
  {/each}

  {#if result}
    <div class="ai" class:hint={result?.needsAiSuggestion}>
      {#if result?.needsAiSuggestion}<p>The app could not read packs from this by itself. AI can try to turn the text into a pack.</p>{/if}
      <p class="notice">Sends up to {AI_LIMIT} characters of this text to your AI provider as a private request. Nothing is saved until you tap Save.</p>
      {#if aiBusy}
        <p role="status">Reading with AI…{aiChars ? ` ${aiChars} characters back` : ''}</p>
        <Button variant="ghost" size="sm" onclick={cancelAi}>Cancel</Button>
      {:else}
        <Button variant={result?.needsAiSuggestion ? 'primary' : 'secondary'} size="sm" onclick={smart}>✨ Smart import with AI</Button>
      {/if}
      {#if aiError}<p class="bad" role="alert">{aiError}</p>{/if}
    </div>
  {/if}

  {#snippet footer()}
    {#if saveError}<p class="bad" role="alert">{saveError}</p>{/if}
    <Button onclick={save} disabled={!drafts.length || aiBusy}>Save {drafts.length || ''} {drafts.length === 1 ? 'pack' : 'packs'}</Button>
  {/snippet}
</Popup>

<style>
  .tabs { display: flex; gap: var(--s-2); margin-bottom: var(--s-3); }
  .tabs button { flex: 1; min-height: 44px; border: 1.5px solid var(--line); border-radius: var(--r-pill); background: var(--surface); color: var(--text); font-weight: 600; }
  .tabs .on { border-color: var(--accent); }
  .pick { position: relative; display: block; padding: var(--s-4); border: 1.5px dashed var(--line-strong); border-radius: var(--r-lg); text-align: center; overflow-wrap: anywhere; }
  .pick input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  textarea, .draft input:not([type]) { width: 100%; box-sizing: border-box; }
  .meta { margin: var(--s-2) 0; color: var(--text-dim); font-size: 0.9rem; }
  .badge { padding: 2px var(--s-2); border-radius: var(--r-pill); background: var(--overlay); color: var(--text); font-weight: 700; text-transform: uppercase; font-size: 0.8rem; }
  .draft { display: flex; flex-direction: column; gap: var(--s-2); margin: var(--s-3) 0; padding: var(--s-3); border: 1.5px solid var(--line); border-radius: var(--r-lg); }
  .head { display: flex; gap: var(--s-2); align-items: center; }
  .head input { flex: 1; font-weight: 700; }
  .rm { flex: none; width: 44px; height: 44px; border: 0; border-radius: 50%; background: var(--overlay); color: var(--text); }
  .priv { display: flex; gap: var(--s-2); align-items: center; }
  ul { margin: 0; padding-left: var(--s-5); color: var(--text-dim); font-size: 0.9rem; overflow-wrap: anywhere; }
  .ai { display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-2); margin-top: var(--s-3); padding: var(--s-3); border-radius: var(--r-lg); background: var(--overlay); }
  .ai.hint { outline: 1.5px solid var(--accent); }
  .ai p { margin: 0; }
  .notice { color: var(--text-dim); font-size: 0.85rem; }
  .bad { color: var(--bad-ink); font-weight: 600; margin: var(--s-2) 0; }
  .warn { color: var(--text-dim); font-size: 0.85rem; margin: 0; }
</style>
