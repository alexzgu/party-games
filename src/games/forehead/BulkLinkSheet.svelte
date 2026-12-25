<script lang="ts">
  import { untrack } from 'svelte';
  import Popup from '../../components/Popup.svelte';
  import Button from '../../components/Button.svelte';
  import { hasCardPic, loadImageBlobFromUrl, setCardPic } from '../../lib/cardPics.svelte';
  import { sfx } from '../../lib/sound';
  import { cropFileToCardPic } from './bulkPicMatch';
  import { inTurns, pastedLines, spread } from './bulkLinks';

  // Picture links for a whole Heads Down. deck: every word with a box for a link beside it, the
  // words without a picture first. Each picture is loaded, center-cropped to 4:3 and saved on this
  // device; the links are not kept. One that does not load says why under its box and stays there
  // to fix; the rest are saved.
  let { deckId, words, onclose }: { deckId: string; words: readonly string[]; onclose: () => void } = $props();

  // The order stays as the sheet opened with, so a row never moves once its picture is in.
  const order = untrack(() => [...words.filter((w) => !hasCardPic(deckId, w)), ...words.filter((w) => hasCardPic(deckId, w))]);
  let links = $state<Record<string, string>>({});
  let errors = $state<Record<string, string>>({});
  let done = $state<Record<string, boolean>>({});
  let progress = $state<{ at: number; of: number } | null>(null);
  let full = $state('');
  let closed = false;
  $effect(() => () => { closed = true; }); // Back closes it too

  const filled = $derived(order.filter((w) => links[w]?.trim()));
  const BLOCKED = 'That site does not let other apps load its pictures. Try a link from another site, or save the picture and use Bulk photos.';
  const pictures = (n: number) => `${n} ${n === 1 ? 'picture' : 'pictures'}`;

  function paste(e: ClipboardEvent, word: string) {
    const lines = pastedLines(e.clipboardData?.getData('text') ?? '');
    if (!lines) return;
    e.preventDefault();
    links = spread(links, order, word, lines);
  }

  async function load(e?: SubmitEvent) {
    e?.preventDefault();
    if (progress || !filled.length) return;
    const jobs = filled.map((word) => ({ word, link: links[word] }));
    errors = {};
    full = '';
    progress = { at: 0, of: jobs.length };
    let saved = 0;
    await inTurns(jobs, async ({ word, link }) => {
      try {
        const pic = await cropFileToCardPic(await loadImageBlobFromUrl(link, BLOCKED));
        if (closed) return;
        if (!(await setCardPic(deckId, word, pic, (message) => { full = message; }))) throw new Error(full || 'Could not save the picture on this device.');
        saved++;
        done[word] = true;
        links[word] = '';
      } catch (err) {
        errors[word] = err instanceof Error ? err.message : 'That link did not load.';
      }
      if (progress) progress = { ...progress, at: progress.at + 1 };
    }, () => closed || !!full);
    progress = null;
    if (saved) sfx.tick();
    if (!closed && !Object.keys(errors).length && !full) close();
  }

  function close() {
    closed = true;
    onclose();
  }
</script>

<Popup title="Picture links" wide onclose={close}>
  <form id="bulk-links" class="sheet" onsubmit={load}>
    <p class="faint lead">Paste a picture’s link beside its word. A copied column of links fills the boxes below it. Pictures are saved on this device only.</p>
    {#if full}<p class="bad" role="alert">{full}</p>{/if}
    <ul>
      {#each order as w, i (w)}
        <li>
          <label for="bulk-link-{i}">{w}{#if done[w]}<span class="ok">✓ Saved</span>{:else if hasCardPic(deckId, w)}<span class="has">Has a picture</span>{/if}</label>
          <input id="bulk-link-{i}" type="text" inputmode="url" placeholder="https://…" bind:value={() => links[w] ?? '', (v) => (links[w] = v)} onpaste={(e) => paste(e, w)}
            readonly={!!progress} aria-invalid={!!errors[w]} aria-describedby={errors[w] ? `bulk-link-${i}-bad` : undefined}
            autocomplete="off" autocapitalize="off" spellcheck="false" />
          {#if errors[w]}<p id="bulk-link-{i}-bad" class="bad">{errors[w]}</p>{/if}
        </li>
      {/each}
    </ul>
  </form>

  {#snippet footer()}
    <div class="acts">
      <Button variant="ghost" onclick={close}>{Object.keys(done).length ? 'Close' : 'Cancel'}</Button>
      <Button onclick={() => load()} disabled={!!progress || !filled.length}>
        {#if progress}Loading {progress.at} of {progress.of}…{:else}Add {pictures(filled.length)}{/if}
      </Button>
    </div>
  {/snippet}
</Popup>

<style>
  .sheet { display: flex; flex-direction: column; gap: var(--s-3); }
  .lead { margin: 0; font-size: 0.9rem; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s-3); }
  li { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); align-items: center; gap: var(--s-1) var(--s-3); }
  label { font-weight: 700; overflow-wrap: anywhere; line-height: 1.2; }
  label span { display: block; font-size: 0.82rem; font-weight: 600; color: var(--text-dim); }
  label .ok { color: var(--c-good); }
  input { width: 100%; min-width: 0; min-height: var(--tap-min); }
  .bad { margin: 0; grid-column: 1 / -1; color: var(--bad-ink); font-weight: 600; font-size: 0.88rem; }
  .acts { display: flex; justify-content: flex-end; gap: var(--s-2); flex-wrap: wrap; }
</style>
