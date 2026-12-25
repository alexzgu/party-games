<script module lang="ts">
  import type { PackHit } from '../lib/packList';

  export function visibleRadioIds(sections: PackHit[][]) {
    return sections.flatMap(section => section.map(hit => hit.entry.id));
  }

  export function radioTabStop(visible: string[], selected: string[]) {
    return visible.find(id => selected.includes(id)) ?? visible[0];
  }

  export function arrowTarget(visible: string[], current: string, key: string) {
    const index = visible.indexOf(current);
    if (index < 0) return;
    switch (key) {
      case 'ArrowDown':
      case 'ArrowRight':
        return visible[(index + 1) % visible.length];
      case 'ArrowUp':
      case 'ArrowLeft':
        return visible[(index + visible.length - 1) % visible.length];
    }
  }
</script>

<script lang="ts">
  import type { PackGameId } from '../app.config';
  import PackPicture from './PackPicture.svelte';
  import PickNext from './PickNext.svelte';
  import { history } from '../lib/history';
  import { playsFor, recentPackCounts } from '../lib/recommend';
  import ListTools from './ListTools.svelte';
  import PackFile, { openCommunityOverlay } from './PackFile.svelte';
  import Button from './Button.svelte';
  import CommunityPreviewStrip from './CommunityPreviewStrip.svelte';
  import PinnedPanel from './PinnedPanel.svelte';
  import { afterImport, findEntries, pickedLine, tapped, type PackEntry } from '../lib/packList';
  import { bulkTargets, idsToToggle, showBulkStrip } from '../lib/packListBulk';
  import { sorted, type SortKey } from '../lib/listing';
  import { settings, saveSettings } from '../lib/settings.svelte';
  import { sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';
  import { TAP_GUARD_MS, tapGuard } from '../lib/tapGuard';
  import { thumbFor } from '../lib/packThumbs.svelte';
  import { libraryOn } from '../lib/library';
  import type { Snippet } from 'svelte';

  // Every pack game's pack page body (in a Screen with `fill`). Tapping a pack ticks it (Big Board:
  // picks it); its pencil opens it to see and edit; "Make a pack" comes last. Tiles or rows, one
  // choice for every game (Settings has it too). Search and sort only change what is shown: picks
  // on hidden packs stay and still count. Only the packs scroll: above them stay the game's `top`
  // (players or teams), which the packs row can hide, and the packs row; under them the pack
  // actions row (✨ Make, 🌍 Community, ⋯ Import / Export), just over the start bar (the layout:
  // PinnedPanel). A pack's picture (packThumbs) fills its tile behind a dark scrim, its icon kept
  // as a small badge; in rows it is a small square at the start. Blurbs are not shown: a search
  // that matches only a blurb shows it as the hit line.
  let {
    game,
    entries,
    selected = $bindable(),
    single = false,
    title: heading = 'Packs',
    noun,
    placeholder,
    makeHint,
    top,
    topName,
    topNeeded = false,
    notice,
    keepOnImport = false,
    guard = 0,
    toolsKey = `${game}:packs`,
    footNote,
    onedit,
    onmake,
    onimported,
  }: {
    game: PackGameId;
    /** Every pack, in the suggested order. */
    entries: PackEntry[];
    selected: string[];
    /** Big Board: exactly one pack, picked with a round mark. */
    single?: boolean;
    title?: string;
    /** What a pack holds, plural ("words"), for the header's total. */
    noun: string;
    placeholder: string;
    /** Under "Make a pack": the ways there ("Paste a list or ask the wizard"). */
    makeHint: string;
    /** Above the packs row, pinned: players or teams. The packs row can hide it (one choice for every game). */
    top?: Snippet;
    /** What `top` holds, plural and lowercase, for its toggle ("players"). */
    topName?: string;
    /** The game cannot start without changes in `top` (too few players): it shows, with no toggle. */
    topNeeded?: boolean;
    /** At the top of the panel, always shown (a game in progress, a note about the pick). */
    notice?: Snippet;
    /** Snark Tank: imported packs join the picked ones instead of replacing them. */
    keepOnImport?: boolean;
    /** Taps in the first `guard` ms are the tail of a double tap on the screen before (Brain Freeze). */
    guard?: number;
    /** Where search and sort are remembered: a game playing another game's packs keeps its own. */
    toolsKey?: string;
    /** Under the packs, in place of "Make a pack" (a game playing another game's packs says where to make them). */
    footNote?: string;
    /** The pencil on each pack; without it packs are only picked here. */
    onedit?: (id: string) => void;
    /** "Make a pack", ✨ Make and ✨ Ask Fizzwick: the game's way to make a pack; without it none shows. */
    onmake?: () => void;
    /** After an import: the parent reloads `entries`. */
    onimported: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const ready = tapGuard(guard);
  // The tiles/list switch sits where the last screen's buttons often were: a double tap there is ignored.
  const settled = tapGuard(TAP_GUARD_MS);

  let query = $state('');
  let sort = $state<SortKey>('suggested');
  const past = history();
  const counts = $derived(recentPackCounts(game, past));
  const shown = $derived(sort === 'notPlayed'
    ? sorted(findEntries(entries, query, 'suggested'), sort, (p) => p.entry.name, () => 0, (p) => playsFor(p.entry, counts)?.lastPlayed)
    : findEntries(entries, query, sort));
  let pickingNext = $state(false);
  const searching = $derived(!!query.trim());
  const rows = $derived(settings.packView === 'rows');
  const headId = $derived(`${game}-packs-h`);
  let collapsed = $state<{ mine: boolean; builtin: boolean }>({ mine: false, builtin: false });
  const mineHits = $derived(shown.filter((h) => h.entry.tag === 'Mine'));
  const builtinHits = $derived(shown.filter((h) => h.entry.tag !== 'Mine'));
  const grouped = $derived(!searching && sort === 'suggested' && mineHits.length > 0 && builtinHits.length > 0);
  const visible = $derived(visibleRadioIds(grouped
    ? [collapsed.mine ? [] : mineHits, collapsed.builtin ? [] : builtinHits]
    : [shown]));
  const tabStop = $derived(radioTabStop(visible, selected));
  let group = $state<HTMLDivElement>();

  function navigate(event: KeyboardEvent, current: string) {
    const target = arrowTarget(visible, current, event.key);
    if (target === undefined) return;
    event.preventDefault();
    group?.querySelector<HTMLButtonElement>(`[data-pack-id="${CSS.escape(target)}"]`)?.focus();
    tap(target);
  }

  const pickedIn = (list: typeof shown) => list.filter((h) => selected.includes(h.entry.id)).length;
  const bulk = $derived(bulkTargets(shown.map((h) => ({ id: h.entry.id, custom: h.entry.tag === 'Mine' })), selected));
  const showBulk = $derived(
    showBulkStrip(entries.length, shown.length, selected.length, single)
    && (bulk.canSelectAll || bulk.canOnlyMine || bulk.canClear),
  );

  function applyBulk(targetIds: readonly string[]) {
    if (!ready() || single) return;
    const toggles = idsToToggle(selected, targetIds);
    if (!toggles.length) return;
    let next = selected;
    for (const id of toggles) next = tapped(next, id, false);
    selected = next;
    sfx.tap();
    haptic.light();
  }

  function tap(id: string) {
    if (!ready()) return;
    selected = tapped(selected, id, single);
    sfx.tap();
    haptic.light();
  }

  function imported(ids: string[]) {
    selected = afterImport(selected, ids, single, keepOnImport);
    onimported();
  }

  /** "+ Get" in the Community strip: a pack added to the picks, never in place of them (Big Board: picked). */
  function fromStrip(ids: string[]) {
    selected = afterImport(selected, ids, single, true);
    onimported();
  }

  const community = $derived(libraryOn(game));
  /** Changes when a pack is imported or deleted anywhere, so the strip drops packs already here. */
  const ownedKey = $derived(entries.map((e) => e.id).join('\n'));
  const browse = (q = '') => { if (ready()) openCommunityOverlay(q); };

  function tick(id: string) {
    if (!selected.includes(id)) {
      selected = tapped(selected, id, single);
      sfx.tap();
      haptic.light();
    }
  }

  function recommendedImport(id: string) {
    onimported();
    tick(id);
  }

  const topId = $derived(`${game}-top`);

  function switchView() {
    if (!settled()) return;
    settings.packView = rows ? 'tiles' : 'rows';
    saveSettings();
  }
</script>

{#snippet pencil()}
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/></svg>
{/snippet}

{#snippet packItem(e: PackEntry, hit: string)}
  {@const on = selected.includes(e.id)}
  {@const thumb = thumbFor(game, e.id)}
  {@const photo = !!thumb && !rows}
  <li role={single ? 'presentation' : undefined} class="item" class:photo>
    <button class="pack" class:on class:photo class:designed={photo && typeof thumb === 'object'} role={single ? 'radio' : undefined} data-pack-id={single ? e.id : undefined}
      tabindex={single ? (e.id === tabStop ? 0 : -1) : undefined}
      onkeydown={single ? (event) => navigate(event, e.id) : undefined}
      aria-checked={single ? on : undefined} aria-pressed={single ? undefined : on} onclick={() => tap(e.id)}>
      {#if photo && thumb}
        <span class="tile-bg"><PackPicture picture={thumb} tile /></span>
        <span class="scrim" aria-hidden="true"></span>
      {/if}
      <span class="mark" class:round={single} aria-hidden="true">
        {#if single}<span class="dot"></span>{:else}<svg viewBox="0 0 24 24" width="16" height="16"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>{/if}
      </span>
      {#if rows && thumb}<span class="thumb"><PackPicture picture={thumb} /></span>{/if}
      {#if e.icon && !(rows && thumb)}<span class="icon" class:badge={photo} aria-hidden="true">{e.icon}</span>{/if}
      <span class="txt">
        <span class="name">{#if rows && thumb && e.icon}<span class="inline-icon" aria-hidden="true">{e.icon}</span>{/if}{e.name}{#if rows && e.tag === 'Edited'}<span class="tag">{e.tag}</span>{/if}</span>
        {#if rows && e.details}<span class="details">{e.details}</span>{/if}
        {#if hit}<span class="hit">{hit}</span>{/if}
        <span class="meta">{e.sizeLabel}{#if !rows && e.tag === 'Edited'}{` · ${e.tag}`}{/if}{#if e.warn}<span class="warn">{` · ${e.warn}`}</span>{/if}</span>
      </span>
    </button>
    {#if onedit}<button class="edit" onclick={() => ready() && onedit(e.id)} aria-label="See and edit {e.name}" data-tip="See and edit this pack">{@render pencil()}</button>{/if}
  </li>
{/snippet}

{#snippet makeItem()}
  {#if !searching && onmake}
    <li role={single ? 'presentation' : undefined} class="item">
      <button class="pack make" onclick={() => ready() && onmake()} data-tip="Make a new pack yourself or with Fizzwick">
        <span class="mark spark" aria-hidden="true">✨</span>
        <span class="txt">
          <span class="name">Make a pack</span>
          <span class="blurb">{makeHint}</span>
        </span>
      </button>
    </li>
  {/if}
{/snippet}

{#snippet choices()}
  {#if grouped}
    {@const minePicked = pickedIn(mineHits)}
    {@const builtinPicked = pickedIn(builtinHits)}
    <div class="sec">
      <button type="button" class="sec-head" aria-expanded={!collapsed.mine} onclick={() => (collapsed.mine = !collapsed.mine)}>
        <span class="chev" aria-hidden="true">{collapsed.mine ? '▸' : '▾'}</span>
        <span>Custom ({mineHits.length}){#if collapsed.mine && minePicked} · {minePicked} picked{/if}</span>
      </button>
      {#if !collapsed.mine}
        <ul class="items" class:rows role={single ? 'presentation' : 'list'} aria-label={single ? undefined : 'Custom packs'}>
          {#each mineHits as { entry: e, hit } (e.id)}{@render packItem(e, hit)}{/each}
          {@render makeItem()}
        </ul>
      {/if}
    </div>
    <div class="sec">
      <button type="button" class="sec-head" aria-expanded={!collapsed.builtin} onclick={() => (collapsed.builtin = !collapsed.builtin)}>
        <span class="chev" aria-hidden="true">{collapsed.builtin ? '▸' : '▾'}</span>
        <span>Base ({builtinHits.length}){#if collapsed.builtin && builtinPicked} · {builtinPicked} picked{/if}</span>
      </button>
      {#if !collapsed.builtin}
        <ul class="items" class:rows role={single ? 'presentation' : 'list'} aria-label={single ? undefined : 'Base packs'}>
          {#each builtinHits as { entry: e, hit } (e.id)}{@render packItem(e, hit)}{/each}
        </ul>
      {/if}
    </div>
  {:else}
    <ul class="items" class:rows role={single ? 'presentation' : 'list'} aria-labelledby={single ? undefined : headId}>
      {#each shown as { entry: e, hit } (e.id)}{@render packItem(e, hit)}{/each}
      {@render makeItem()}
    </ul>
  {/if}
{/snippet}

<PinnedPanel label={headId} foldId={topId} foldName={topName} needed={topNeeded} keep="packs" {notice} {top}>
  {#snippet row(toggle)}
    <ListTools packHistory key={toolsKey} bind:query bind:sort {placeholder} shown={shown.length} total={entries.length}>
      {#snippet title()}
        <div class="head">
          <h3 id={headId}>{heading}</h3>
          <span class="picked">{pickedLine(entries, selected, noun, single)}</span>
        </div>
      {/snippet}
      {#snippet extra()}
        <button class="view" aria-label={rows ? 'Show packs as tiles' : 'Show packs as a list'} onclick={switchView} data-tip={rows ? 'Shows packs as tiles, in every game' : 'Shows packs as a list, in every game'}>
          {#if rows}
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.2"><rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/></g></svg>
          {:else}
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
          {/if}
        </button>
        <button class="view" aria-label="Suggest packs to play" data-tip="Suggest packs based on what you played recently or a vibe"
          onclick={() => { if (settled()) pickingNext = true; }}>🎲</button>
        {@render toggle()}
      {/snippet}
    </ListTools>
  {/snippet}

  {#if searching && !shown.length}
    <div class="none">
      <p>No packs match “{query.trim()}”</p>
      {#if onmake || community}
        <div class="none-actions">
          {#if onmake}<Button size="sm" variant="secondary" onclick={() => ready() && onmake()} tip="Make a pack yourself or with Fizzwick">✨ Ask Fizzwick</Button>{/if}
          {#if community}<Button size="sm" variant="secondary" onclick={() => browse(query)} tip="Search packs other people shared">🌍 Browse Community</Button>{/if}
        </div>
      {/if}
    </div>
  {/if}
  {#if showBulk}
    <div class="bulk" role="group" aria-label="Quick pack selection">
      {#if bulk.canSelectAll}
        <button type="button" onclick={() => applyBulk(bulk.withAllShown)}>All shown</button>
      {/if}
      {#if bulk.canOnlyMine}
        <button type="button" onclick={() => applyBulk(bulk.onlyMine)}>Only mine</button>
      {/if}
      {#if bulk.canClear}
        <button type="button" onclick={() => applyBulk([])}>Clear</button>
      {/if}
    </div>
  {/if}
  {#if single}
    <div role="radiogroup" aria-labelledby={headId} bind:this={group}>{@render choices()}</div>
  {:else}
    {@render choices()}
  {/if}
  {#if !searching}<CommunityPreviewStrip {game} {ownedKey} onimported={fromStrip} onbrowse={() => browse()} />{/if}
  {#if footNote}<p class="note">{footNote}</p>{/if}

  {#snippet foot()}<PackFile {game} {onmake} onimported={imported} />{/snippet}
</PinnedPanel>

{#if pickingNext}
  <PickNext {game} {entries} {selected} {past} ontick={tick} onget={recommendedImport} {onmake} onclose={() => pickingNext = false} />
{/if}

<style>
  .head { display: flex; flex-direction: column; min-width: 0; }
  .picked { color: var(--text-faint); font-size: 0.85rem; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .view {
    flex: none; width: var(--tap-min); height: var(--tap-min); border: 0; border-radius: var(--r-pill); display: grid; place-items: center;
    color: var(--text-faint); background: transparent;
  }
  .view:active { background: var(--overlay); }
  .none { margin: 0 0 var(--s-3); color: var(--text-dim); text-align: center; display: flex; flex-direction: column; align-items: center; gap: var(--s-2); }
  .none p { margin: 0; }
  .none-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--s-2); }
  .note { margin: var(--s-3) 0 0; color: var(--text-dim); font-size: 0.9rem; text-align: center; }
  .bulk { display: flex; flex-wrap: wrap; gap: 8px 6px; margin-bottom: var(--s-2); }
  .bulk button {
    position: relative; padding: 6px 12px; border-radius: var(--r-pill); font-size: 0.84rem; font-weight: 600;
    min-height: 36px; color: var(--text-dim); background: var(--surface); border: 1.5px solid var(--line);
    transition: border-color var(--dur-fast) ease, color var(--dur-fast) ease, background var(--dur-fast) ease;
  }
  .bulk button::after { content: ''; position: absolute; inset: min(0px, (100% - 44px) / 2) -1.5px; }
  .bulk button:active { border-color: var(--accent); color: var(--text); background: color-mix(in srgb, var(--accent) 14%, var(--surface)); }

  .items { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: var(--s-2); }
  .items.rows { grid-template-columns: minmax(0, 1fr); }
  .item { position: relative; min-width: 0; }
  .pack {
    position: relative; overflow: hidden;
    width: 100%; height: 100%; min-height: 120px; text-align: left; color: var(--text);
    padding: var(--s-3); border-radius: var(--r-md); border: 2px solid var(--line); background: var(--surface);
    display: flex; flex-direction: column;
    transition: transform var(--dur-fast) var(--ease-out), border-color var(--dur-fast) ease, background var(--dur-fast) ease;
  }
  .pack:active { transform: scale(0.97); }
  .pack.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--surface)); }
  .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .icon { font-size: 1.7rem; line-height: 1.1; margin-bottom: var(--s-1); }
  .thumb { width: 44px; height: 44px; border-radius: var(--r-sm); overflow: hidden; flex: none; display: block; background: var(--bg-sunk); }
  .inline-icon { font-size: 1.05em; line-height: 1; }
  .name { font-family: var(--font-display); font-weight: 800; font-size: 1.12rem; line-height: 1.15; letter-spacing: -0.01em; padding-right: 30px; overflow-wrap: anywhere; }
  .blurb { color: var(--text-dim); font-size: 0.86rem; line-height: 1.28; }
  .hit { color: var(--text-faint); font-size: 0.8rem; font-style: italic; line-height: 1.25; overflow-wrap: anywhere; }
  .meta { margin-top: auto; padding: var(--s-1) 40px 0 0; min-height: 30px; display: flex; align-items: flex-end; flex-wrap: wrap; color: var(--text-faint); font-size: 0.8rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .warn { color: var(--c-pass); white-space: pre; }

  /* The tick (several packs) is a rounded square; the single pick (Big Board) is round. */
  .mark {
    position: absolute; top: 10px; right: 10px; width: 26px; height: 26px; border-radius: 8px;
    border: 2px solid var(--line-strong); display: grid; place-items: center; color: transparent;
    transition: background var(--dur-fast) ease, border-color var(--dur-fast) ease, color var(--dur-fast) ease;
  }
  .on .mark { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
  .mark.round { border-radius: 50%; }
  .on .mark.round { background: transparent; }
  .dot { width: 12px; height: 12px; border-radius: 50%; background: currentColor; transform: scale(0); transition: transform var(--dur-fast) var(--ease-spring); }
  .on .mark.round { color: var(--accent); }
  .on .dot { transform: scale(1); }

  /* Tiles with a picture: the photo fills the tile under a dark scrim, with light words on it in
     both themes; the icon is a small badge at the top left. */
  .tile-bg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  .scrim { position: absolute; inset: 0; background: linear-gradient(to top, rgb(10 8 20 / 0.92) 0%, rgb(10 8 20 / 0.58) 52%, rgb(10 8 20 / 0.16) 100%); }
  /* Generated art leaves the upper part clear for the emoji. Keep contrast under the text. */
  .pack.designed { --art-height: 88px; padding-top: calc(var(--art-height) - 8px); }
  .designed .icon.badge { position: absolute; top: var(--s-3); left: var(--s-3); }
  .designed .scrim {
    background: linear-gradient(to bottom, transparent calc(var(--art-height) - 32px),
      rgb(10 8 20 / 0.72) calc(var(--art-height) - 8px), rgb(10 8 20 / 0.94));
  }
  .pack.photo { min-height: 140px; background: rgb(10 8 20); }
  .pack.photo .txt { position: relative; justify-content: flex-end; }
  .pack.photo .name { color: #fff; }
  .pack.photo .meta, .pack.photo .hit { color: rgb(255 255 255 / 0.85); }
  .pack.photo .meta { margin-top: 0; }
  .pack.photo.on { border-color: var(--accent); box-shadow: inset 0 0 0 2px var(--accent); }
  .sec + .sec { margin-top: var(--s-3); }
  .sec-head {
    width: 100%; min-height: var(--tap-min); padding: 0 var(--s-1); border: 0; background: transparent;
    display: flex; align-items: center; gap: var(--s-2); text-align: left;
    font-family: var(--font-body); font-size: 0.84rem; font-weight: 800;
    text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-dim);
  }
  .sec-head .chev { font-size: 0.9rem; width: 14px; text-align: center; }
  .icon.badge {
    position: relative; align-self: flex-start; font-size: 1.15rem; line-height: 1.2; margin-bottom: var(--s-2);
    background: rgb(10 8 20 / 0.62); border-radius: var(--r-sm); padding: 2px 6px;
  }
  .photo .mark { z-index: 1; background: rgb(10 8 20 / 0.65); border-color: rgb(255 255 255 / 0.7); }
  .photo.on .mark { background: var(--accent); border-color: var(--accent); }
  .photo.on .mark.round { background: rgb(10 8 20 / 0.65); }
  .photo .edit { color: #fff; }
  .photo .edit::before { background: rgb(10 8 20 / 0.65); border-color: rgb(255 255 255 / 0.55); }

  /* Tiles: the description ("Make a pack") cut to two lines. */
  .items:not(.rows) .blurb { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }

  /* Rows: the mark on the left, everything said, the pencil on the right. */
  .rows .pack { min-height: var(--tap-xxl); flex-direction: row; align-items: center; gap: var(--s-3); padding: var(--s-3) 60px var(--s-3) var(--s-3); }
  .rows .mark { position: static; flex: none; }
  .rows .txt { gap: 1px; }
  .rows .icon { flex: none; margin: 0; font-size: 1.5rem; }
  .rows .name { padding-right: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 2px var(--s-2); }
  .rows .meta { margin-top: 2px; padding: 0; min-height: 0; }
  .details { color: var(--text-faint); font-size: max(min(var(--text-floor), calc(0.78rem / var(--text-scale))), 0.78rem); line-height: 1.3; margin-top: 2px; }
  .tag {
    font-family: var(--font-body); font-size: max(min(var(--text-floor), calc(0.68rem / var(--text-scale))), 0.68rem); font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
    padding: 1px 7px; border-radius: var(--r-pill); background: var(--overlay-strong); color: var(--text-dim);
  }

  .make { border-style: dashed; border-color: color-mix(in srgb, var(--accent) 55%, transparent); background: transparent; }
  .make .name { color: var(--accent); padding-right: 0; }
  .make .spark { position: static; border: 0; color: inherit; font-size: 1.4rem; width: auto; height: auto; margin-bottom: var(--s-1); align-self: flex-start; }
  .rows .make { padding-right: var(--s-3); }
  .rows .make .spark { width: 26px; margin: 0; align-self: center; }

  /* 48px to tap, drawn as a smaller circle so it reads as part of the pack. */
  .edit {
    position: absolute; bottom: 2px; right: 2px; width: 48px; height: 48px; padding: 0;
    border: 0; background: transparent; color: var(--text-dim); display: grid; place-items: center;
  }
  .rows .edit { bottom: auto; top: 50%; right: 4px; translate: 0 -50%; }
  .edit::before { content: ''; position: absolute; inset: 7px; border-radius: 50%; background: var(--overlay); border: 1.5px solid var(--line-strong); }
  .edit svg { position: relative; }
  .edit:active::before { background: color-mix(in srgb, var(--accent) 30%, var(--surface)); }
  .edit:focus-visible { outline-offset: -2px; border-radius: 50%; }

  @media (prefers-reduced-motion: reduce) {
    .pack:active { transform: none; }
  }
</style>
