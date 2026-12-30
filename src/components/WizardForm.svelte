<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import Button from './Button.svelte';
  import CapCount from './CapCount.svelte';
  import PackNameField from './PackNameField.svelte';
  import PreRunPrivate from './PreRunPrivate.svelte';
  import WizardEffort from './WizardEffort.svelte';
  import WizardRequest from './WizardRequest.svelte';
  import { EFFORTS, modelFor } from '../lib/wizard';
  import { settings } from '../lib/settings.svelte';
  import { fizz, takeWish } from '../lib/fizz/fizz.svelte';
  import { REQUEST_MAX } from '../lib/wizardAsk';
  import { libraryOn, sharesPacks, SHARED_NOTE } from '../lib/library';
  import { route } from '../lib/router.svelte';
  import { CAP_MAX, type Cap, type CapRange } from '../lib/cap';
  import type { PackName } from '../lib/packName.svelte';
  import type { RemakeSource } from '../lib/remake';
  import { sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';

  // Asking Fizzwick for a pack, the same in every game: he asks what it is about, the player
  // answers or taps an idea, and Make starts him. Everything else has a sensible answer already, so
  // it waits behind one line that says what it is set to (how many, his pace, who sees it).
  let {
    id, value = $bindable(''), placeholder, ideas, source = null, count = $bindable(null), range, noun = '',
    name, isPrivate, onprivate, set = [], options, note = '', cta, ready, autofocus = false, onrun,
  }: {
    id: string;
    value?: string;
    /** A descriptive example request for this game, starting "e.g.". */
    placeholder: string;
    ideas: readonly string[];
    /** The pack this one remakes: then no ideas, and nothing need be typed. */
    source?: RemakeSource | null;
    count?: Cap;
    /** The game's cap steps; none when its size is chosen in `options` (Big Board). */
    range?: CapRange;
    noun?: string;
    /** The new pack's name; null when adding to a saved pack, which has its own name and sharing. */
    name: PackName | null;
    isPrivate: boolean;
    onprivate: (on: boolean) => void;
    /** What `options` is set to, first in the line ("Adds to Our Friends"). */
    set?: string[];
    /** The game's own choices, first behind the line. */
    options?: Snippet;
    /** What comes of it, under the choices. */
    note?: string;
    /** The button's words. */
    cta: string;
    ready: boolean;
    autofocus?: boolean;
    onrun: () => void;
  } = $props();

  const locked = $derived(source?.pack.private === true);
  const hidden = $derived(locked || isPrivate);
  const effort = $derived(EFFORTS.find((e) => e.id === modelFor(settings.model)));
  const line = $derived([
    ...set,
    ...(range ? [count === null ? `Any number of ${noun}` : `Up to ${count} ${noun}`] : []),
    ...(effort ? [`${effort.emoji} ${effort.label}`] : []),
    ...(name ? [hidden ? '🔒 Private' : '🌍 Public'] : []),
    ...(name?.ahead.trim() ? [`“${name.ahead.trim()}”`] : []),
  ]);
  /** Saving shares the pack to Community unless Private: said in sight, never only behind the line. */
  const shared = $derived(!!name && !hidden && sharesPacks() && libraryOn(route.path.split('/').filter(Boolean)[0] ?? ''));

  // Asked for in Fizzwick's panel ("make a pack about…"): the form fills itself in, and the player starts it.
  $effect(() => {
    if (source || !fizz.wish) return;
    const game = route.path.split('/').filter(Boolean)[0] ?? '';
    if (fizz.wish.game !== game) return;
    untrack(() => {
      const wish = takeWish(game);
      if (!wish) return;
      if (wish.about) value = wish.about.slice(0, REQUEST_MAX);
      if (wish.count && range) count = Math.max(range.min, Math.min(CAP_MAX, wish.count));
    });
  });

  let open = $state(false);
  function fold() {
    open = !open;
    sfx.tick();
  }

  /** An idea fills an empty box (or takes another idea's place), and joins what the player typed. */
  function idea(t: string) {
    const typed = value.trim();
    value = typed === t ? '' : !typed || ideas.includes(typed) ? t : typed.includes(t) ? value : `${typed}, ${t}`;
    sfx.tick();
    haptic.light();
  }
  function surprise() {
    const others = ideas.filter((t) => t !== value.trim());
    value = others[Math.floor(Math.random() * others.length)] ?? value;
    sfx.tap();
    haptic.light();
  }
</script>

<form onsubmit={(e) => { e.preventDefault(); if (ready) onrun(); }}>
  <WizardRequest {id} bind:value {placeholder} {autofocus} asks={source ? `I’ll remake “${source.pack.name}”. Anything to change?` : 'What should your pack be about?'} />
  {#if !source}
    <div class="ideas" role="group" aria-label="Ideas">
      <button type="button" class="dice" onclick={surprise} aria-label="Pick an idea for me" data-tip="Picks one of these at random">🎲</button>
      {#each ideas as t (t)}
        <button type="button" class:on={value.trim() === t} onclick={() => idea(t)}>{t}</button>
      {/each}
    </div>
  {/if}

  <div class="more" class:open>
    <button type="button" class="line" aria-expanded={open} aria-controls="{id}-more" onclick={fold} data-tip="How many, his pace, the name and who sees it">
      <span class="sr-only">Options: </span>
      <span class="bits">{#each line as b (b)}<span>{b}</span>{/each}</span>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    {#if open}
      <div class="body fade-in" id="{id}-more">
        {@render options?.()}
        {#if range}<CapCount bind:value={count} {range} {noun} />{/if}
        {#if name}<PackNameField {name} ahead />{/if}
        <WizardEffort shares={false} />
        {#if name}<PreRunPrivate checked={hidden} {locked} onchange={onprivate} />{/if}
        {#if note}<p class="faint small">{note}</p>{/if}
      </div>
    {/if}
  </div>
  {#if shared}<p class="faint small">{SHARED_NOTE}</p>{/if}
  <Button type="submit" size="lg" disabled={!ready} tip="Fizzwick writes it; you choose what to keep">{cta}</Button>
</form>

<style>
  form { display: flex; flex-direction: column; gap: var(--s-3); }
  /* One row to swipe through on a phone; a mouse sees them all. */
  .ideas { display: flex; gap: var(--s-2); overflow-x: auto; scrollbar-width: none; margin-inline: calc(-1 * var(--gutter-l)) calc(-1 * var(--gutter-r)); padding-inline: var(--gutter-l) var(--gutter-r); scroll-padding-inline: var(--gutter-l); }
  @media (pointer: fine) { .ideas { flex-wrap: wrap; overflow: visible; } }
  .ideas button {
    flex: none; min-height: 44px; padding: 0 var(--s-4); border-radius: var(--r-pill); border: 1.5px solid var(--line-strong); background: var(--surface);
    color: var(--text); font-weight: 600; transition: transform var(--dur-fast) var(--ease-out);
  }
  .ideas button:active { transform: scale(0.95); }
  .ideas .on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 22%, var(--surface)); }
  .ideas .dice { width: 48px; padding: 0; font-size: 1.3rem; }
  .more { border-radius: var(--r-md); background: var(--surface); }
  .line { width: 100%; min-height: var(--tap-md); display: flex; align-items: center; gap: var(--s-2); padding: var(--s-2) var(--s-3) var(--s-2) var(--s-4); border: 0; border-radius: inherit; background: transparent; color: var(--text-dim); text-align: left; font-weight: 600; font-size: 0.95rem; }
  .bits { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 2px var(--s-3); }
  .bits > span { overflow-wrap: anywhere; }
  .line svg { flex: none; transition: transform var(--dur) var(--ease-out); }
  .open .line svg { transform: rotate(180deg); }
  .body { display: flex; flex-direction: column; gap: var(--s-4); padding: var(--s-2) var(--s-4) var(--s-4); }
  /* The count's own box would be a box in a box here. */
  .body > :global(.stepper) { background: transparent; padding-inline: 0; }
  .small { margin: 0; font-size: 0.85rem; }
</style>
