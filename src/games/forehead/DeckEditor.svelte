<script lang="ts">
  import { untrack } from 'svelte';
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import ListTools from '../../components/ListTools.svelte';
  import PinnedPanel from '../../components/PinnedPanel.svelte';
  import SharedMark from '../../components/SharedMark.svelte';
  import DeletePack from '../../components/DeletePack.svelte';
  import ToolPill from '../../components/ToolPill.svelte';
  import MenuButton from '../../components/MenuButton.svelte';
  import PackActions from '../../components/PackActions.svelte';
  import AddMore from '../../components/AddMore.svelte';
  import FixCards from '../../components/FixCards.svelte';
  import PackThumbPicker from '../../components/PackThumbPicker.svelte';
  import Popup from '../../components/Popup.svelte';
  import CardPicCropper from '../../components/CardPicCropper.svelte';
  import BulkPicSheet from './BulkPicSheet.svelte';
  import BulkLinkSheet from './BulkLinkSheet.svelte';
  import {
    cardPicFor, clearCardPic, clearDeckPics, getCardPic, hasCardPic, loadImageBlobFromUrl, pruneCardPics, renameCardPic, setCardPic,
  } from '../../lib/cardPics.svelte';
  import {
    COVER_PALETTES,
    COVER_PATTERNS,
    PATTERN_LABELS,
    coverBackdropCss,
    coverBackdropSize,
    defaultCoverFor,
    extractEmojis,
    randomCover,
    type CoverSpec,
  } from '../../lib/coverArt';
  import { renderCardCoverPic } from './bulkPicMatch';
  import { type PackThumb, clearThumb, setThumb, thumbFor } from '../../lib/packThumbs.svelte';
  import { mergeOnTop } from '../../lib/addMore';
  import { livePack, PACK_DELETED } from '../../lib/liveMerge';
  import { marksNow, withMarksOf } from '../../lib/library';
  import { NO_ROOM } from '../../lib/packfile';
  import { shareWaitNow } from '../../lib/shareWait';
  import type { ShareChoice } from '../../lib/shareChoice.svelte';
  import type { SortKey } from '../../lib/listing';
  import { customDecks, wordDecks } from '../../lib/packs/forehead';
  import { dedupe, slugify } from '../../lib/packTypes';
  import type { WordDeck } from '../../lib/packTypes';
  import { back, go } from '../../lib/router.svelte';
  import { sfx } from '../../lib/sound';
  import { prefs, savePrefs } from './state.svelte';
  import { findWords } from './find';
  import { hasKey } from '../../lib/wizardRoute';
  import { FIX, MORE_RANGE, moreWords, suggestIcons } from './generate';
  import { itemKey } from './words';
  import { DEFAULT_ICON, nextIcon } from '../../lib/icon';
  import { reveal } from '../../lib/panel';

  // See and edit any deck. Every change saves at once; there is no Save button to forget.
  // Changing a built-in deck saves an edit of it on this phone, which "Restore original" undoes.
  // A change that found no room stays on screen, saying it is not saved (Add more and Fix keep
  // their review open instead), and Share waits until a later save stores the deck.
  let { id }: { id: string } = $props();

  const openId = untrack(() => id); // the page is re-created for another id
  const existing = wordDecks().find((d) => d.id === openId);
  const builtin = customDecks.isBuiltin(openId);
  let deck = $state<WordDeck>(existing ?? { id: '', name: '', emoji: DEFAULT_ICON, blurb: '', words: [] });
  let edited = $state(customDecks.isEdited(openId));
  let thumbSaveError = $state('');
  let pendingThumb = $state<PackThumb | null>(null);
  const thumb = $derived(deck.id ? thumbFor('forehead', deck.id) : (pendingThumb ?? undefined));
  /**
   * The pack's icon: one character (an emoji, a flag or a letter). What is typed or pasted is cut
   * to its first character, and replaces the icon already there (`nextIcon`); an empty box means
   * the default icon. Focusing the box selects what is there too.
   */
  function iconTyped(e: Event & { currentTarget: HTMLInputElement }) {
    const one = nextIcon(deck.emoji, e.currentTarget.value);
    e.currentTarget.value = one;
    deck.emoji = one || DEFAULT_ICON;
    persist();
  }
  let iconIdeas = $state<string[]>([]);
  let iconError = $state('');
  let askingIcons = $state(false);
  let iconRequest: AbortController | undefined;
  $effect(() => {
    // Discard suggestions if the player renames the pack.
    void deck.name;
    iconIdeas = [];
    iconError = '';
    askingIcons = false;
    return () => iconRequest?.abort();
  });

  /** The icon box is being edited: from its focus until a tap or the focus goes anywhere but it and its ideas. */
  let iconEditing = $state(false);
  let iconTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(iconTimer));
  function editIcon(e: FocusEvent & { currentTarget: HTMLInputElement }) {
    e.currentTarget.select();
    iconEditing = true;
    if (!hasKey() || !deck.name.trim() || iconIdeas.length || askingIcons) return;
    // Passing through with the Tab key asks nothing.
    clearTimeout(iconTimer);
    iconTimer = setTimeout(() => { if (iconEditing && !askingIcons) void askIcons(); }, 400);
  }
  function leaveIcon(e: Event) {
    if (iconEditing && !(e.target instanceof Element && e.target.closest('[data-icon-edit]'))) iconEditing = false;
  }

  async function askIcons() {
    const ctl = new AbortController();
    iconRequest = ctl;
    askingIcons = true;
    iconError = '';
    iconIdeas = [];
    try {
      const options = await suggestIcons(deck.name, deck.emoji, ctl.signal);
      if (ctl.signal.aborted) return;
      iconIdeas = options;
      if (!options.length) iconError = 'No new icons this time. Type one instead.';
    } catch (err) {
      if (!ctl.signal.aborted) iconError = err instanceof Error ? err.message : 'Could not suggest icons.';
    } finally {
      if (!ctl.signal.aborted) askingIcons = false;
    }
  }

  let draft = $state('');
  let confirmDelete = $state(false);
  let confirmRestore = $state(false);
  let input: HTMLInputElement | undefined = $state();
  let query = $state('');
  let sort = $state<SortKey>('suggested');
  /** Filter the word list to cards that do not yet have a local picture. */
  let missingOnly = $state(false);
  /** The word just added: the list scrolls to it. */
  let fresh = $state('');
  const picCount = $derived(deck.id ? deck.words.filter((w) => hasCardPic(deck.id, w)).length : 0);
  const canFilterMissing = $derived(picCount > 0 && picCount < deck.words.length);
  const effectiveMissingOnly = $derived(missingOnly && canFilterMissing);
  const words = $derived.by(() => {
    const found = findWords(deck.words, query, sort);
    return effectiveMissingOnly && deck.id ? found.filter((w) => !hasCardPic(deck.id, w)) : found;
  });

  $effect(() => {
    if (!canFilterMissing && missingOnly) missingOnly = false;
  });

  /** A new deck is saved, and picked alone for the next round, when its first words arrive (never while empty). */
  let picked = (existing?.words.length ?? 0) > 0;
  /** The last save found no room: the deck on screen may hold a change not saved (what a waiting Share says). */
  let unsaved = $state(false);
  /** The deck as it is saved: its name tidied, as `persist` writes it (what Share checks against the saved one). */
  const asSaved = (d: WordDeck): WordDeck => ({ ...d, name: d.name.trim() || 'My pack' });
  const shown = $derived(asSaved(deck));
  /** Share waits while a word is being typed or the deck on screen is not the one saved (shareWait.ts). */
  const waiting = $derived(shareWaitNow('forehead', { editing: !!draft.trim(), shown, failed: unsaved }));

  /** Saves the deck; false when nothing was saved (an empty new deck, or no room: `unsaved`). */
  function persist(): boolean {
    if (!deck.id && deck.words.length === 0) return false;
    if (!deck.id) {
      deck.id = 'my-' + slugify(deck.name || 'deck') + '-' + Date.now().toString(36);
      history.replaceState(history.state, '', '#/forehead/deck?id=' + encodeURIComponent(deck.id)); // keeps the router's step count
    }
    const ok = customDecks.put(asSaved($state.snapshot(deck)));
    unsaved = !ok;
    if (!ok) return false;
    if (pendingThumb && deck.id) {
      const pic = pendingThumb;
      pendingThumb = null;
      thumbSaveError = '';
      void setThumb('forehead', deck.id, pic, (message) => { thumbSaveError = message; }).then((ok) => {
        if (!ok) thumbSaveError ||= 'Could not save the picture on this device.';
      });
    }
    edited = builtin;
    confirmRestore = false;
    if (!picked && deck.words.length > 0) {
      picked = true;
      prefs.deckIds = [deck.id];
      savePrefs();
    }
    return ok;
  }

  function add(e?: SubmitEvent) {
    e?.preventDefault();
    const items = draft.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    if (!items.length) return;
    deck.words = dedupe([...items.reverse(), ...deck.words]);
    const first = deck.words[0];
    fresh = first;
    setTimeout(() => { if (fresh === first) fresh = ''; }, 1600);
    draft = '';
    query = ''; // a search must not hide the word just added
    sfx.tick();
    persist();
    input?.focus();
  }

  /** The word last removed and where it was, for Undo; `pic` is its card picture, put back by Undo. */
  let removed = $state<{ word: string; at: number; pic?: string } | null>(null);
  const sameWord = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  async function removeWord(w: string) {
    const entry: { word: string; at: number; pic?: string } = { word: w, at: deck.words.indexOf(w) };
    removed = entry;
    deck.words = deck.words.filter((x) => x !== w);
    persist();
    const id = deck.id;
    if (!id || !hasCardPic(id, w) || deck.words.some((x) => sameWord(x, w))) return;
    // Keep the picture in memory for Undo, then drop it from this device.
    const pic = await getCardPic(id, w);
    if (removed === entry) removed = { ...entry, pic };
    await clearCardPic(id, w);
  }
  let restorePicError = $state('');
  function undoRemove() {
    if (!removed) return;
    const { word, at, pic } = removed;
    if (!deck.words.includes(word)) deck.words = [...deck.words.slice(0, at), word, ...deck.words.slice(at)];
    removed = null;
    persist();
    restorePicError = '';
    if (pic && deck.id) {
      void setCardPic(deck.id, word, pic, (message) => { restorePicError = message; }).then((ok) => {
        if (!ok) restorePicError ||= 'Could not restore the picture on this device.';
      });
    }
  }

  // ---- Card pictures (saved on this device only) ----
  /** The word whose card picture popup is open. */
  let picWord = $state<string | null>(null);
  /** A picture picked, pasted or fetched, waiting to be framed. */
  let cropFile = $state<Blob | null>(null);
  let picError = $state('');
  let picBusy = $state(false);
  let linkOpen = $state(false);
  let linkText = $state('');
  let coverOpen = $state(false);
  let cardCover = $state<CoverSpec>(defaultCoverFor());
  let coverEmojiInput = $state('');
  let picInput: HTMLInputElement | undefined = $state();
  let bulkInput: HTMLInputElement | undefined = $state();
  let bulkFiles = $state<File[] | null>(null);
  let bulkLinks = $state(false);
  /** Under the picture count: the two ways to add many pictures. */
  const bulkWays = [
    { icon: '🖼️', label: 'Saved photos', tip: 'Pick many photos; each goes to the word its file is named after', onselect: () => bulkInput?.click() },
    { icon: '🔗', label: 'Photo links', tip: 'Paste a picture link beside each word', onselect: () => { if (deck.id || persist()) bulkLinks = true; } },
  ];
  const picNow = $derived(picWord && deck.id ? cardPicFor(deck.id, picWord) : undefined);
  const picHas = $derived(!!picWord && !!deck.id && hasCardPic(deck.id, picWord));
  const coverEmojis = $derived(extractEmojis(coverEmojiInput, 3));
  const liveCardCover = $derived<CoverSpec>({
    palette: cardCover.palette,
    pattern: cardCover.pattern,
    emojis: coverEmojis,
  });

  function openPic(w: string) {
    if (!deck.id && !persist()) return;
    picWord = w;
    picError = '';
    linkOpen = false;
    linkText = '';
    coverOpen = false;
  }
  function closePic() {
    picWord = null;
    cropFile = null;
    linkOpen = false;
    coverOpen = false;
  }
  function toggleCardCover() {
    picError = '';
    if (coverOpen) {
      coverOpen = false;
      return;
    }
    linkOpen = false;
    const initial = defaultCoverFor(picWord ?? '');
    cardCover = initial;
    coverEmojiInput = initial.emojis.join(' ');
    coverOpen = true;
  }
  function shuffleCardCover() {
    let next = randomCover();
    for (let i = 0; i < 4 && next.palette === cardCover.palette && next.pattern === cardCover.pattern; i++) {
      next = randomCover();
    }
    cardCover = next;
    coverEmojiInput = next.emojis.join(' ');
    sfx.tick();
  }
  async function saveCardCover() {
    if (!picWord || !deck.id || picBusy || coverEmojis.length === 0) return;
    picBusy = true;
    picError = '';
    try {
      const dataUrl = await renderCardCoverPic(liveCardCover);
      if (!(await setCardPic(deck.id, picWord, dataUrl, (message) => { picError = message; }))) {
        picError ||= 'Could not save the picture on this device.';
        return;
      }
      coverOpen = false;
      sfx.tick();
    } catch (err) {
      picError = err instanceof Error ? err.message : 'Could not create cover art.';
    } finally {
      picBusy = false;
    }
  }
  function bulkFilesChosen(e: Event & { currentTarget: HTMLInputElement }) {
    const list = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = '';
    if (!list.length) return;
    if (!deck.id && !persist()) return;
    bulkFiles = list;
  }
  function picFileChosen(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    if ((file.type && !file.type.startsWith('image/')) || file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) { picError = 'Please choose a photo or picture (PNG, JPG or WebP).'; return; }
    picError = '';
    cropFile = file;
  }
  async function pasteImage() {
    picError = '';
    try {
      const items = await navigator.clipboard?.read?.();
      if (!items) throw new Error('unsupported');
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/') && t !== 'image/svg+xml');
        if (type) { cropFile = await item.getType(type); return; }
      }
      picError = 'No picture on the clipboard. Copy a picture first, then tap Paste image.';
    } catch {
      picError = 'This browser could not read the clipboard. Save the picture and tap Choose file.';
    }
  }
  /** A picture pasted with the keyboard (Ctrl/Cmd+V) while the card picture popup is open. */
  function pasted(e: ClipboardEvent) {
    if (!picWord || cropFile || linkOpen || coverOpen) return;
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/') && f.type !== 'image/svg+xml');
    if (!file) return;
    e.preventDefault();
    picError = '';
    cropFile = file;
  }
  async function fetchLink(e?: SubmitEvent) {
    e?.preventDefault();
    if (!linkText.trim() || picBusy) return;
    picError = '';
    picBusy = true;
    try {
      cropFile = await loadImageBlobFromUrl(linkText);
      linkOpen = false;
      linkText = '';
    } catch (err) {
      picError = err instanceof Error ? err.message : 'That link did not load.';
    } finally {
      picBusy = false;
    }
  }
  async function framed(dataUrl: string) {
    if (!picWord || !deck.id) return;
    let failure = 'Could not save the picture on this device.';
    if (!(await setCardPic(deck.id, picWord, dataUrl, (message) => { failure = message; }))) throw new Error(failure);
    cropFile = null;
    sfx.tick();
  }
  async function removePic() {
    if (!picWord || !deck.id) return;
    await clearCardPic(deck.id, picWord);
    picError = '';
    sfx.tick();
  }

  function remove() {
    if (deck.id) {
      customDecks.remove(deck.id);
      void clearThumb('forehead', deck.id);
      void clearDeckPics(deck.id);
      prefs.deckIds = prefs.deckIds.filter((x) => x !== deck.id);
      savePrefs();
    }
    back('/forehead');
  }

  function restore() {
    if (!confirmRestore) { confirmRestore = true; return; }
    customDecks.restore(deck.id);
    void clearThumb('forehead', deck.id);
    void clearDeckPics(deck.id);
    const original = customDecks.original(deck.id);
    if (original) deck = structuredClone(original);
    unsaved = false;
    edited = false;
    confirmRestore = false;
    sfx.tick();
  }

  /** "🧙 Add more" is open in place of the editor. */
  let adding = $state(false);
  function addMore(kept: string[], share: ShareChoice): string | void {
    if (unsaved) return NO_ROOM;
    // Merge onto the latest deck in storage so edits from another tab are never overwritten
    // and a deleted deck is never resurrected.
    const live = livePack(customDecks, deck.id);
    if (!live) return PACK_DELETED;
    const before = $state.snapshot(deck);
    deck = { ...live, words: mergeOnTop(live.words, kept, itemKey) };
    // No room: the deck is as it was, and the review stays open with its words.
    if (!persist()) { deck = before; return NO_ROOM; }
    share.added(deck.id); // never sent from here: a shared pack's editor offers "Share changes"
    deck = marksNow('forehead', deck);
    query = '';
    adding = false;
    sfx.correct();
  }

  /** "🧙 Fix" is open in place of the editor. */
  let fixing = $state(false);
  /** "🧙 Fix" saved: the words as they came back, replacements in place, saved as any edit is. */
  function fixed(list: string[]): string | void {
    const before = $state.snapshot(deck);
    deck.words = list;
    if (!persist()) { deck = before; return NO_ROOM; }
    fixedPicError = '';
    void moveFixedPics(deck.id, before.words, list);
    fixing = false;
    sfx.correct();
  }

  let fixedPicError = $state('');

  /** Fix rewrites words in place: each rewritten word keeps its card picture; dropped words lose theirs. */
  async function moveFixedPics(id: string, from: readonly string[], to: readonly string[]) {
    const keep = [...to];
    if (from.length === to.length) {
      for (let i = 0; i < from.length; i++) {
        if (sameWord(from[i], to[i]) || to.some((w) => sameWord(w, from[i]))) continue;
        let failure = '';
        const moved = await renameCardPic(id, from[i], to[i], (message) => { failure = message; });
        if (!moved && hasCardPic(id, from[i])) {
          keep.push(from[i]);
          if (failure) fixedPicError = failure;
          else fixedPicError ||= 'Could not move a card picture. The original is still saved on this device.';
        }
      }
    }
    await pruneCardPics(id, keep);
  }

  function paste() {
    // A built-in only becomes an edit once words are actually added (MakeDeck saves it).
    // A deck whose save found no room stays, saying so: leaving would lose what is on screen.
    if (!builtin && !persist() && unsaved) return;
    go('/forehead/make?tab=paste' + (deck.id ? '&into=' + encodeURIComponent(deck.id) : ''));
  }
</script>

<svelte:window onpaste={pasted} onpointerdown={leaveIcon} onfocusin={leaveIcon} />

{#if adding}
  <AddMore game="forehead" pack={deck} name={deck.name} noun="words" range={MORE_RANGE} accent="var(--c-forehead)" steerHint="e.g. more 90s ones, harder"
    ask={(o) => moreWords($state.snapshot(deck), o)} keyOf={(s: string) => s} onadd={addMore} onclose={() => (adding = false)}>
    {#snippet item(s: string)}<span class="word">{s}</span>{/snippet}
  </AddMore>
{:else if fixing && deck.id}
  {@const d = $state.snapshot(deck)}
  <FixCards name={d.name} cards={d.words} keyOf={(s: string) => s} game={FIX} packGame="forehead" packId={d.id} context={() => ({ request: '', name: d.name, blurb: d.blurb, about: d.about, isPrivate: d.private === true })} others={() => []}
    accent="var(--c-forehead)" onsave={fixed} onclose={() => (fixing = false)}>
    {#snippet item(s: string)}<span class="word">{s}</span>{/snippet}
  </FixCards>
{:else}
<Screen title={existing ? (builtin ? 'Built-in pack' : 'Edit pack') : 'New pack'} accent="var(--c-forehead)" fill>
  <PinnedPanel kind="editor" label="forehead-words-h" foldId="forehead-details" foldName="details" foldSpoken="pack details" needed={!deck.id} keep="items">
    {#snippet top()}
      {#if builtin}
        <div class="note" class:edited>
          {#if edited}
            <p><b>Edited</b> on this phone. {confirmRestore ? 'All your edits will be lost.' : 'Your changes replace the original everywhere.'}</p>
            <Button size="sm" variant={confirmRestore ? 'danger' : 'secondary'} onclick={restore} tip="Undoes your changes and brings back the original pack">
              {confirmRestore ? 'Confirm restore' : 'Restore original'}
            </Button>
          {:else}
            <p>Edits save here. You can restore the original.</p>
          {/if}
        </div>
      {/if}

      <section class="stack">
        <div class="identity">
          <label class="field">
            <span class="lbl">Icon</span>
            <input class="pack-icon" type="text" inputmode="text" value={deck.emoji} oninput={iconTyped} onfocus={editIcon} data-icon-edit
              placeholder={DEFAULT_ICON} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="Pack icon" aria-describedby="icon-hint" data-tip="Type or paste one emoji or letter" />
            <span hidden id="icon-hint">One emoji or letter</span>
          </label>
          <label class="field">
            <span class="lbl">Name</span>
            <input type="text" placeholder="e.g. Our Friend Group" bind:value={deck.name} oninput={persist} maxlength="40" />
          </label>
        </div>
        <div class="field">
          {#if iconEditing && (askingIcons || iconIdeas.length || iconError)}
            <div class="icon-ideas" role="group" aria-label="Icon ideas from Fizzwick" data-icon-edit>
              <span class="faint" role="status">{askingIcons ? '🧙 Finding icons…' : iconIdeas.length ? '🧙 Try' : ''}</span>
              {#each iconIdeas as glyph (glyph)}
                <button type="button" aria-label="Use {glyph} as pack icon" aria-pressed={deck.emoji === glyph}
                  onclick={() => { deck.emoji = glyph; persist(); }}>{glyph}</button>
              {/each}
            </div>
            {#if iconError}<p class="bad" role="alert">{iconError}</p>{/if}
          {/if}
          {#if thumbSaveError && !thumb}<p class="bad" role="alert">{thumbSaveError}</p>{/if}
          <PackThumbPicker game="forehead" packId={deck.id} pending={pendingThumb} onpending={(u) => (pendingThumb = u)}
            packName={deck.name.trim().replace(/\s+/g, ' ')} packEmoji={deck.emoji} isPrivate={deck.private === true} />
        </div>
      </section>

      {#if deck.id}<PackActions game="forehead" pack={shown} {waiting} onmarks={(s) => (deck = withMarksOf(deck, s))} onreload={(s) => { deck = s as WordDeck; unsaved = false; void pruneCardPics(deck.id, deck.words); }}
        ondelete={builtin ? undefined : () => (confirmDelete = true)} />{/if}
    {/snippet}
    <!-- Typing words in is this page's main job: the box stays pinned, never folded away. -->
    {#snippet row(toggle)}
      <div class="stack words">
        {#if fixedPicError}<p class="bad" role="alert">{fixedPicError}</p>{/if}
        {#if restorePicError}<p class="bad" role="alert">{restorePicError}</p>{/if}
        <div class="head">
          <ListTools key="forehead:words" bind:query bind:sort placeholder="Search words" shown={words.length} total={deck.words.length}>
            {#snippet title()}
              <div class="words-title">
                <h3 id="forehead-words-h">Words <span class="faint n">{deck.words.length}</span></h3>
                {#if deck.id && !builtin && deck.words.length}<ToolPill onclick={() => (fixing = true)} tip="Mark some for Fizzwick to rewrite">🧙 Fix</ToolPill>{/if}
              </div>
            {/snippet}
            {#snippet extra()}{@render toggle()}{/snippet}
          </ListTools>
        </div>
        <form class="add" onsubmit={add}>
          <input type="text" placeholder="Type a word, press Enter" bind:value={draft} bind:this={input} enterkeyhint="done" autocapitalize="words" aria-label="New word" />
          <Button type="submit" size="sm" disabled={!draft.trim()} tip="Adds what you typed; commas separate several words">Add</Button>
        </form>
        {#if deck.id && deck.words.length}
          <div class="pic-bar">
            <MenuButton label="{picCount} of {deck.words.length} words have a picture. Add photos in bulk" tip="Add photos to many words at once" items={bulkWays}>
              📷 {picCount} / {deck.words.length}
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </MenuButton>
            {#if canFilterMissing}
              <button
                type="button"
                class="filter-chip"
                class:active={missingOnly}
                aria-pressed={missingOnly}
                onclick={() => { missingOnly = !missingOnly; sfx.tick(); }}
                data-tip="Show only words without a picture"
              >
                Missing pics
              </button>
            {/if}
            <input bind:this={bulkInput} type="file" accept="image/*" multiple class="hidden" onchange={bulkFilesChosen} aria-label="Choose multiple card pictures" />
          </div>
        {/if}
        {#if unsaved}<p class="bad" role="alert">{NO_ROOM}</p>{/if}
        {#if removed}
          <p class="undo" role="status">Removed “{removed.word}” <button class="link" onclick={undoRemove} data-tip="Puts the removed word back">Undo</button></p>
        {/if}
      </div>
    {/snippet}

    {#if words.length}
      <ul class="chips">
        {#each words as w (w)}
          {@const has = !!deck.id && hasCardPic(deck.id, w)}
          <li class="chip pop-in" use:reveal={w === fresh}>
            <span>{w}</span>
            <button class="pic-btn" class:has aria-label="{has ? 'Change' : 'Add'} picture for {w}" onclick={() => openPic(w)}
              data-tip={has ? 'This card has a picture' : 'Add a picture to this card'}>
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 7h3l1.6-2h6.8L17 7h3v12H4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.4" fill="none" stroke="currentColor" stroke-width="2"/></svg>
              {#if has}<span class="pic-dot" aria-hidden="true"></span>{/if}
            </button>
            <button aria-label="Remove {w}" onclick={() => removeWord(w)}>
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>
            </button>
          </li>
        {/each}
      </ul>
    {:else if deck.words.length}
      {#if effectiveMissingOnly && query.trim()}
        <p class="faint none">No words without a picture match “{query.trim()}”</p>
      {:else if query.trim()}
        <p class="faint none">No words match “{query.trim()}”</p>
      {:else}
        <p class="faint none">Every word has a picture.</p>
      {/if}
    {:else}
      <p class="faint">No words yet. Add them one by one, or paste a whole list.</p>
    {/if}
  </PinnedPanel>

  {#if confirmDelete}
    <DeletePack name={shown.name} what={`${deck.words.length} ${deck.words.length === 1 ? 'word' : 'words'}`} shared={!!deck.shared} ondelete={remove} onclose={() => (confirmDelete = false)} />
  {/if}

  {#if picWord}
    {#if cropFile}
      <CardPicCropper file={cropFile} onsave={framed} onclose={() => (cropFile = null)} />
    {:else}
      <Popup title="Picture: {picWord}" onclose={closePic}>
        <div class="pic-pop">
          <div class="pic-preview">
            {#if coverOpen}
              <div
                class="card-art"
                style:background={coverBackdropCss(liveCardCover)}
                style:background-size={coverBackdropSize(liveCardCover.pattern)}
                aria-label="Cover art preview for {picWord}"
              >
                {#if liveCardCover.emojis.length === 1}
                  <span class="art-e art-e1" aria-hidden="true">{liveCardCover.emojis[0]}</span>
                {:else if liveCardCover.emojis.length === 2}
                  <span class="art-e art-e2-b" aria-hidden="true">{liveCardCover.emojis[1]}</span>
                  <span class="art-e art-e2-a" aria-hidden="true">{liveCardCover.emojis[0]}</span>
                {:else if liveCardCover.emojis.length >= 3}
                  <span class="art-e art-e3-b" aria-hidden="true">{liveCardCover.emojis[1]}</span>
                  <span class="art-e art-e3-c" aria-hidden="true">{liveCardCover.emojis[2]}</span>
                  <span class="art-e art-e3-a" aria-hidden="true">{liveCardCover.emojis[0]}</span>
                {/if}
              </div>
            {:else if picNow}
              <img src={picNow} alt="Card picture for {picWord}" />
            {:else if picHas}
              <span class="faint">Loading…</span>
            {:else}
              <span class="faint">No picture yet</span>
            {/if}
          </div>
          <input bind:this={picInput} type="file" accept="image/*" class="hidden" onchange={picFileChosen} aria-label="Choose card picture" />
          <div class="pic-acts">
            <Button size="sm" variant="secondary" disabled={picBusy} onclick={() => { coverOpen = false; picInput?.click(); }} label="Choose file" tip="Pick a picture from this device">File</Button>
            <Button size="sm" variant="secondary" disabled={picBusy} onclick={() => { coverOpen = false; void pasteImage(); }} label="Paste image" tip="Use a picture you copied">Paste</Button>
            <Button size="sm" variant="secondary" disabled={picBusy} onclick={toggleCardCover} aria-expanded={coverOpen} label="Design cover" tip="Make a picture from colors, a pattern and emojis">Design</Button>
            <Button size="sm" variant="secondary" disabled={picBusy} onclick={() => { if (!linkOpen) coverOpen = false; linkOpen = !linkOpen; picError = ''; }} aria-expanded={linkOpen} label="Use image link" tip="Load a picture from an https:// link">Link</Button>
          </div>
          {#if picHas}<Button size="sm" variant="ghost" disabled={picBusy} onclick={removePic} tip="Removes the picture from this device">Remove picture</Button>{/if}
          {#if coverOpen}
            <div class="cover-box" role="region" aria-label="Card cover art">
              <div class="cover-row">
                <input
                  type="text"
                  class="emoji-in"
                  bind:value={coverEmojiInput}
                  maxlength={32}
                  placeholder="🎉 ✨"
                  aria-label="Cover emojis (1 to 3)"
                  autocomplete="off"
                  spellcheck="false"
                />
                <Button size="sm" variant="secondary" disabled={picBusy} onclick={shuffleCardCover} tip="Pick a random palette, pattern and emoji combo">🎲 Shuffle</Button>
              </div>
              <div class="swatches" role="group" aria-label="Color palette">
                {#each COVER_PALETTES as p (p.id)}
                  <button
                    type="button"
                    class="swatch"
                    class:active={cardCover.palette === p.id}
                    style:background={`linear-gradient(135deg, ${p.from}, ${p.to})`}
                    aria-label={p.label}
                    aria-pressed={cardCover.palette === p.id}
                    title={p.label}
                    onclick={() => { cardCover = { ...cardCover, palette: p.id }; sfx.tick(); }}
                  ></button>
                {/each}
              </div>
              <div class="patterns" role="group" aria-label="Background pattern">
                {#each COVER_PATTERNS as pat (pat)}
                  <button
                    type="button"
                    class="pat-pill"
                    class:active={cardCover.pattern === pat}
                    aria-pressed={cardCover.pattern === pat}
                    onclick={() => { cardCover = { ...cardCover, pattern: pat }; sfx.tick(); }}
                  >
                    {PATTERN_LABELS[pat]}
                  </button>
                {/each}
              </div>
              {#if coverEmojis.length === 0}<p class="faint hint">Add 1–3 emojis above to save this cover.</p>{/if}
              <div class="cover-acts">
                <Button size="sm" variant="primary" disabled={picBusy || coverEmojis.length === 0} onclick={saveCardCover}>
                  {picBusy ? 'Saving…' : 'Use cover art'}
                </Button>
                <Button size="sm" variant="ghost" disabled={picBusy} onclick={() => (coverOpen = false)}>Cancel</Button>
              </div>
            </div>
          {/if}
          {#if linkOpen}
            <form class="pic-link" onsubmit={fetchLink}>
              <input type="url" inputmode="url" placeholder="https://…" bind:value={linkText} aria-label="Picture link" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" />
              <Button type="submit" size="sm" disabled={!linkText.trim() || picBusy}>{picBusy ? 'Loading…' : 'Load'}</Button>
            </form>
          {/if}
          {#if picError}<p class="bad" role="alert">{picError}</p>{/if}
          <p class="faint hint">Saved on this device only (never shared to Community).</p>
        </div>
      </Popup>
    {/if}
  {/if}

  {#if bulkFiles && deck.id}
    <BulkPicSheet
      deckId={deck.id}
      words={deck.words}
      files={bulkFiles}
      onclose={() => (bulkFiles = null)}
    />
  {/if}
  {#if bulkLinks && deck.id}
    <BulkLinkSheet deckId={deck.id} words={deck.words} onclose={() => (bulkLinks = false)} />
  {/if}

  {#snippet trailing()}{#if !builtin && deck.shared}<SharedMark />{/if}{/snippet}
  {#snippet actions()}
    {#if deck.id && !builtin}<Button size="lg" onclick={() => (adding = true)} tip="Fizzwick writes more; you choose which to add">🧙 Add more</Button>{/if}
    <Button size="lg" variant="secondary" onclick={paste} disabled={!deck.name.trim() && !deck.words.length} tip="Add a whole list of words at once">📋 Paste words</Button>
  {/snippet}
</Screen>
{/if}

<style>
  .word { font-family: var(--font-display); font-weight: 700; font-size: 1.05rem; }
  .note {
    display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-2); padding: var(--s-3) var(--s-4);
    border-radius: var(--r-md); background: var(--surface); color: var(--text-dim); font-size: 0.95rem;
  }
  .note.edited { background: color-mix(in srgb, var(--accent) 14%, var(--surface)); border: 1.5px solid color-mix(in srgb, var(--accent) 40%, transparent); }
  .note b { color: var(--accent); }
  .field { display: flex; flex-direction: column; gap: var(--s-1); }
  .lbl { font-weight: 600; color: var(--text-dim); font-size: 0.92rem; }
  .identity { display: grid; grid-template-columns: 3.4rem minmax(0, 1fr); gap: var(--s-1) var(--s-3); }
  input.pack-icon { min-width: 0; padding: 0; text-align: center; font-size: 1.4rem; }
  .icon-ideas { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s-1); }
  .icon-ideas button {
    min-width: var(--tap-min); min-height: var(--tap-min); font-size: 1.4rem; padding: 0;
    background: var(--surface); border: 2px solid var(--line); border-radius: var(--r-md);
  }
  .icon-ideas button[aria-pressed="true"] { border-color: var(--accent); }
  .hint { font-size: 0.88rem; }
  .words-title { display: flex; align-items: center; gap: var(--s-2); }
  .words-title h3 { white-space: nowrap; }
  .n { font-family: var(--font-body); font-weight: 500; font-size: 0.95rem; }
  .add { display: flex; gap: var(--s-2); align-items: center; }
  .add input { flex: 1; }
  /* ListTools brings its own space below; the stack's gap already gives it. */
  .head { margin-bottom: calc(-1 * var(--s-3)); }
  .words { padding-bottom: var(--s-3); }
  .none { text-align: center; padding: var(--s-2) 0; }
  .chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: flex; align-items: center; gap: 2px; padding-left: var(--s-3); border-radius: var(--r-pill); background: var(--surface); min-height: 44px; }
  .chip button { width: var(--tap-min); height: var(--tap-min); border: 0; background: transparent; color: var(--text-faint); display: grid; place-items: center; border-radius: 50%; }
  .bad { margin: 0; color: var(--bad-ink); font-weight: 600; font-size: 0.92rem; }
  .pic-btn { position: relative; }
  .pic-btn.has { color: var(--accent); }
  .pic-dot {
    position: absolute; top: 9px; right: 9px; width: 8px; height: 8px; border-radius: 50%;
    background: var(--accent); box-shadow: 0 0 0 2px var(--surface);
  }
  .pic-pop { display: flex; flex-direction: column; gap: var(--s-3); }
  .pic-preview {
    width: 100%; aspect-ratio: 4 / 3; border-radius: var(--r-md); overflow: hidden; background: var(--bg-sunk);
    display: grid; place-items: center;
  }
  .pic-preview img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .pic-acts { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: var(--s-2); }
  .pic-acts :global(button) { padding: var(--s-1); border-radius: var(--r-md); }
  .pic-link { display: flex; gap: var(--s-2); align-items: center; }
  .pic-link input { flex: 1; min-width: 0; }
  .pic-bar {
    display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap;
  }
  .filter-chip {
    min-height: var(--tap-min); padding: 0 var(--s-3); border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong); background: var(--surface); color: var(--text-dim);
    font-family: var(--font-display); font-weight: 700; font-size: 0.86rem; cursor: pointer;
    transition: background var(--dur-fast) ease, color var(--dur-fast) ease, border-color var(--dur-fast) ease;
  }
  .filter-chip.active {
    background: var(--accent); color: var(--on-accent); border-color: var(--accent);
  }
  .card-art {
    position: relative; width: 100%; height: 100%; overflow: hidden; user-select: none;
  }
  .art-e {
    position: absolute; line-height: 1; transform: translate(-50%, -50%);
    filter: drop-shadow(0 3px 6px rgb(0 0 0 / 0.32));
  }
  .art-e1 { left: 50%; top: 52%; font-size: 4.4rem; }
  .art-e2-a { left: 42%; top: 56%; font-size: 3.9rem; transform: translate(-50%, -50%) rotate(-6deg); }
  .art-e2-b { left: 65%; top: 36%; font-size: 2.6rem; transform: translate(-50%, -50%) rotate(8deg); }
  .art-e3-a { left: 50%; top: 53%; font-size: 3.7rem; }
  .art-e3-b { left: 27%; top: 31%; font-size: 2.2rem; transform: translate(-50%, -50%) rotate(-9deg); }
  .art-e3-c { left: 74%; top: 72%; font-size: 2.2rem; transform: translate(-50%, -50%) rotate(9deg); }
  .cover-box {
    display: flex; flex-direction: column; gap: var(--s-2); padding: var(--s-3);
    border-radius: var(--r-md); background: var(--surface); border: 1.5px solid var(--line);
  }
  .cover-row { display: flex; flex-wrap: wrap; gap: var(--s-2); align-items: center; }
  input.emoji-in { width: min(100%, 8rem); min-width: 0; text-align: center; font-size: 1.15rem; letter-spacing: 0.08em; }
  .swatches { display: flex; flex-wrap: wrap; gap: var(--s-2); align-items: center; }
  .filter-chip, .pat-pill, .swatch { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  .swatch {
    position: relative;
    width: 32px; height: 32px; border-radius: 50%; border: 2px solid rgb(255 255 255 / 0.25);
    padding: 0; cursor: pointer; transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) ease;
  }
  .swatch::after { content: ''; position: absolute; inset: -6px; }
  .swatch:active { transform: scale(0.92); }
  .swatch.active {
    border-color: var(--bg-raised); box-shadow: 0 0 0 2.5px var(--accent); transform: scale(1.06);
  }
  .patterns { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .pat-pill {
    min-height: var(--tap-min); padding: 0 var(--s-3); border-radius: var(--r-pill);
    border: 1.5px solid var(--line); background: var(--bg-raised); color: var(--text-dim);
    font-family: var(--font-display); font-weight: 700; font-size: 0.86rem; cursor: pointer;
  }
  .pat-pill.active { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
  .cover-acts { display: flex; gap: var(--s-2); flex-wrap: wrap; align-items: center; }
  .hidden { display: none; }
  .undo { display: flex; align-items: center; gap: var(--s-2); margin: 0; color: var(--text-dim); font-size: 0.92rem; }
  .undo .link { border: 0; background: transparent; color: var(--accent); font-weight: 700; min-height: var(--tap-min); padding: 0 var(--s-2); }
</style>
