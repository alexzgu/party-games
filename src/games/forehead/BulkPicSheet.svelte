<script lang="ts">
  import Popup from '../../components/Popup.svelte';
  import Button from '../../components/Button.svelte';
  import { hasCardPic, setCardPic } from '../../lib/cardPics.svelte';
  import { sfx } from '../../lib/sound';
  import {
    cropFileToCardPic,
    isSelectableCardPicFile,
    matchFilesToWords,
  } from './bulkPicMatch';

  // Confirm sheet for bulk-uploading card photos to a Heads Down. deck: previews each photo in
  // 4:3, auto-matches filenames to deck words, lets the player reassign or skip in one tap, and
  // saves sequentially on this device only.
  let {
    deckId,
    words,
    files,
    onclose,
    onsaved,
  }: {
    deckId: string;
    words: readonly string[];
    files: readonly File[];
    onclose: () => void;
    onsaved?: (count: number) => void;
  } = $props();

  const validFiles = $derived(files.filter(isSelectableCardPicFile));
  const skippedCount = $derived(files.length - validFiles.length);
  const matches = $derived(matchFilesToWords(validFiles.map((f) => f.name), words));
  const sortedWords = $derived([...words].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));

  let assignments = $state<string[]>([]);
  let previews = $state<string[]>([]);
  let saving = $state(false);
  let progress = $state<{ done: number; total: number } | null>(null);
  let error = $state('');

  $effect(() => {
    assignments = matches.map((m) => m.word ?? '');
    error = '';
  });

  $effect(() => {
    const urls = validFiles.map((f) => URL.createObjectURL(f));
    previews = urls;
    return () => {
      for (const u of urls) URL.revokeObjectURL(u);
    };
  });

  const autoMatchedCount = $derived(matches.filter((m) => m.word !== null).length);
  const assignedCount = $derived(assignments.filter(Boolean).length);
  const hasDuplicates = $derived.by(() => {
    const seen = new Set<string>();
    for (const w of assignments) {
      if (!w) continue;
      if (seen.has(w)) return true;
      seen.add(w);
    }
    return false;
  });

  function badgeFor(index: number): { label: string; kind: 'exact' | 'guess' | 'pick' | 'skip' } {
    const assigned = assignments[index] ?? '';
    const m = matches[index];
    if (!assigned) return m?.word ? { label: 'Skip', kind: 'skip' } : { label: 'Pick a word', kind: 'pick' };
    if (m && assigned === m.word && m.confidence === 'exact') return { label: 'Exact', kind: 'exact' };
    if (m && assigned === m.word && m.confidence === 'fuzzy') return { label: 'Guess', kind: 'guess' };
    return { label: 'Picked', kind: 'exact' };
  }

  function requestClose() {
    if (!saving) onclose();
  }

  async function saveAll() {
    if (saving) return;
    const queue = validFiles
      .map((file, i) => ({ file, word: assignments[i] ?? '' }))
      .filter((item) => item.word);
    if (!queue.length) return;

    saving = true;
    error = '';
    progress = { done: 0, total: queue.length };
    let saved = 0;
    let quotaMessage = '';
    const failed: string[] = [];

    for (let i = 0; i < queue.length; i++) {
      progress = { done: i + 1, total: queue.length };
      const { file, word } = queue[i];
      try {
        const dataUrl = await cropFileToCardPic(file);
        const ok = await setCardPic(deckId, word, dataUrl, (message) => { quotaMessage = message; });
        if (quotaMessage) break;
        if (ok) saved++;
        else failed.push(file.name);
      } catch {
        failed.push(file.name);
      }
    }

    saving = false;
    progress = null;
    if (saved > 0) sfx.tick();

    if (quotaMessage) {
      error = saved ? `Saved ${saved} of ${queue.length}. ${quotaMessage}` : quotaMessage;
      onsaved?.(saved);
      return;
    }
    if (failed.length > 0) {
      const sample = failed.slice(0, 3).join(', ') + (failed.length > 3 ? '…' : '');
      error = saved > 0
        ? `Saved ${saved} of ${queue.length}. Could not process: ${sample}`
        : `Could not save ${failed.length === 1 ? failed[0] : `${failed.length} pictures`}.`;
      onsaved?.(saved);
      return;
    }

    onsaved?.(saved);
    onclose();
  }
</script>

<Popup title="Saved photos" wide onclose={requestClose}>
  <div class="bulk">
    {#if skippedCount > 0}
      <p class="note" role="status">
        Skipped {skippedCount} unsupported or oversized {skippedCount === 1 ? 'file' : 'files'} (SVGs, non-images, or over 20 MB).
      </p>
    {/if}

    {#if validFiles.length === 0}
      <p class="faint empty">No supported photos selected. Choose PNG, JPG or WebP files.</p>
    {:else}
      <p class="faint summary">
        {autoMatchedCount} of {validFiles.length} matched automatically. Each photo center-crops to 4:3 on this device only.
      </p>
      {#if hasDuplicates}
        <p class="warn" role="status">More than one photo points to the same word — the lower one will be kept.</p>
      {/if}

      <ul class="rows">
        {#each validFiles as file, i (`${file.name}-${file.size}-${i}`)}
          {@const badge = badgeFor(i)}
          <li class="row" class:skipped={!assignments[i]}>
            <div class="thumb" aria-hidden="true">
              {#if previews[i]}<img src={previews[i]} alt="" />{/if}
            </div>
            <div class="info">
              <div class="top">
                <span class="fname" title={file.name}>{file.name}</span>
                <span class="badge {badge.kind}">{badge.label}</span>
              </div>
              <select
                bind:value={assignments[i]}
                disabled={saving}
                aria-label="Word for {file.name}"
              >
                <option value="">Skip</option>
                {#each sortedWords as w (w)}
                  <option value={w}>{w}{hasCardPic(deckId, w) ? ' • has pic' : ''}</option>
                {/each}
              </select>
            </div>
          </li>
        {/each}
      </ul>
    {/if}

    {#if error}<p class="bad" role="alert">{error}</p>{/if}
  </div>

  {#snippet footer()}
    <div class="acts">
      <Button variant="ghost" onclick={requestClose} disabled={saving}>Cancel</Button>
      {#if validFiles.length > 0}
        <Button onclick={saveAll} disabled={saving || assignedCount === 0}>
          {#if progress}
            Saving {progress.done} of {progress.total}…
          {:else}
            Save {assignedCount} {assignedCount === 1 ? 'picture' : 'pictures'}
          {/if}
        </Button>
      {/if}
    </div>
  {/snippet}
</Popup>

<style>
  .bulk { display: flex; flex-direction: column; gap: var(--s-3); }
  .summary { margin: 0; font-size: 0.88rem; }
  .empty { margin: var(--s-3) 0; text-align: center; font-size: 0.95rem; }
  .note {
    margin: 0; padding: var(--s-2) var(--s-3); border-radius: var(--r-sm);
    background: var(--surface); color: var(--text-dim); font-size: 0.86rem;
  }
  .warn {
    margin: 0; padding: var(--s-2) var(--s-3); border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--c-pass) 16%, var(--surface));
    color: var(--text); font-size: 0.86rem;
  }
  .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s-2); }
  .row {
    display: flex; align-items: center; gap: var(--s-3); padding: var(--s-2);
    border-radius: var(--r-md); background: var(--surface); border: 1px solid var(--line);
  }
  .row.skipped { opacity: 0.72; }
  .thumb {
    flex: none; width: 76px; aspect-ratio: 4 / 3; border-radius: var(--r-sm); overflow: hidden;
    background: var(--bg-sunk); border: 1px solid var(--line);
  }
  .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--s-1); }
  .top { display: flex; align-items: center; gap: var(--s-2); min-width: 0; }
  .fname {
    flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: 0.88rem; font-weight: 600; color: var(--text);
  }
  .badge {
    flex: none; padding: 2px var(--s-2); border-radius: var(--r-pill);
    font-size: 0.8rem; font-weight: 700; line-height: 1.3;
  }
  .badge.exact {
    background: color-mix(in srgb, var(--c-good) 20%, transparent);
    color: var(--c-good);
  }
  .badge.guess {
    background: color-mix(in srgb, var(--c-pass) 22%, transparent);
    color: var(--c-pass);
  }
  .badge.pick {
    background: var(--overlay-strong);
    color: var(--text-dim);
  }
  .badge.skip {
    background: var(--overlay);
    color: var(--text-faint);
  }
  select {
    width: 100%; min-width: 0; min-height: var(--tap-min); padding: 0 var(--s-3);
    border-radius: var(--r-sm); border: 1.5px solid var(--line-strong);
    background: var(--bg-raised); color: var(--text); font-size: max(16px, 0.92rem);
  }
  .bad { margin: 0; color: var(--bad-ink); font-weight: 600; font-size: 0.9rem; }
  .acts { display: flex; justify-content: flex-end; gap: var(--s-2); flex-wrap: wrap; }
</style>
