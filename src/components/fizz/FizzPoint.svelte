<script lang="ts">
  // "What's this?": a clear sheet over the page catches the taps, so nothing is pressed; Fizzwick
  // says what was tapped, and can press it for the player. On a keyboard, Tab moves through the page and he
  // explains what has the focus. Escape, Done or another page ends it.
  import Button from '../Button.svelte';
  import Fizzwick from '../Fizzwick.svelte';
  import { aboutPage, explain, type Seen } from '../../lib/fizz/explain';
  import { fizz } from '../../lib/fizz/fizz.svelte';
  import { haptic } from '../../lib/haptics';
  import { onRouteChange, route } from '../../lib/router.svelte';
  import { sfx } from '../../lib/sound';

  const THING = 'label:has(input), [data-tip], button, a, input, textarea, select, summary, [role="radio"], [role="tab"], [role="application"], h1, h2, h3, p';
  let sheet: HTMLElement;
  let note: HTMLElement;
  let el = $state.raw<HTMLElement | null>(null);
  let ring = $state<{ x: number; y: number; w: number; h: number } | null>(null);
  let title = $state('');
  let say = $state('Tap anything. I’ll tell you what it does, and nothing gets pressed.');

  const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const nameOf = (e: Element): string => (e.getAttribute('aria-label') ?? [...e.childNodes].filter((n) => !(n instanceof Element && n.matches('[aria-hidden="true"], .sticker'))).map((n) => n.textContent).join(' ').replace(/\s+/g, ' ')).trim();
  const pressable = $derived(!!el && el.matches('button, a, summary, label') && !(el as HTMLButtonElement).disabled);

  function read(e: HTMLElement): Seen {
    const input = e.matches('input, textarea, select') ? (e as HTMLInputElement) : e.querySelector('input');
    const tip = e.dataset.tip;
    const off = (e as HTMLButtonElement).disabled === true;
    if (input?.matches('[type="checkbox"]')) return { kind: 'switch', name: words(e.querySelector('.label')) || nameOf(e), tip: tip ?? words(e.querySelector('.hint')), on: input.checked, off: input.disabled };
    if (input && !e.matches('button')) return { kind: 'field', name: input.getAttribute('aria-label') ?? (words(input.labels?.[0]) || input.placeholder), tip, off: input.disabled };
    if (e.getAttribute('role') === 'radio') return { kind: 'choice', name: nameOf(e), tip, group: e.closest('[role="radiogroup"]')?.getAttribute('aria-label') ?? undefined, on: e.getAttribute('aria-checked') === 'true', off };
    if (e.getAttribute('role') === 'tab') return { kind: 'tab', name: nameOf(e), tip, on: e.getAttribute('aria-selected') === 'true', off };
    if (e.getAttribute('role') === 'application') return { kind: 'board', name: nameOf(e) };
    if (e.matches('a')) return { kind: 'link', name: nameOf(e), tip };
    if (tip || e.matches('button, summary')) return { kind: 'button', name: nameOf(e), tip, off };
    return { kind: 'text', name: words(e) };
  }

  function show(found: HTMLElement | null) {
    sfx.tick();
    haptic.light();
    el = found;
    if (!found) { ring = null; title = ''; say = aboutPage(route.path); return; }
    const r = found.getBoundingClientRect();
    ring = { x: r.left, y: r.top, w: r.width, h: r.height };
    const seen = read(found);
    title = seen.name.length > 60 ? `${seen.name.slice(0, 57)}…` : seen.name;
    say = explain(seen);
  }

  function tapped(e: MouseEvent) {
    // What lies under the sheet there, topmost first: the first thing that is, or is in, something with a meaning.
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((x) => !sheet.contains(x) && !note.contains(x));
    show(under?.closest<HTMLElement>(THING) ?? null);
  }

  const end = () => { fizz.pointing = false; };
  function press() {
    const target = el;
    end();
    if (target?.isConnected) { target.focus({ preventScroll: true }); target.click(); }
  }

  // The page moves under the ring when it scrolls: the ring goes, the words stay.
  function keys(e: KeyboardEvent) {
    if (e.key === 'Escape') { e.stopImmediatePropagation(); end(); return; }
    // Nothing on the page is pressed from here.
    if (e.key !== 'Tab' && !note.contains(e.target as Node)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
  function focused(e: FocusEvent) {
    const t = e.target;
    if (t instanceof HTMLElement && !note.contains(t) && t.matches(':focus-visible')) show(t.closest<HTMLElement>(THING));
  }
  $effect(() => onRouteChange(end));
  const high = $derived(!!ring && ring.y + ring.h / 2 > innerHeight / 2);
</script>

<svelte:window onkeydowncapture={keys} onfocusin={focused} onscrollcapture={() => (ring = null)} onresize={() => (ring = null)} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="sheet" bind:this={sheet} onclick={tapped}></div>
{#if ring}<div class="ring" style:left="{ring.x - 4}px" style:top="{ring.y - 4}px" style:width="{ring.w + 8}px" style:height="{ring.h + 8}px"></div>{/if}
<div class="note" class:high role="dialog" aria-label="What’s this?" bind:this={note}>
  <div role="status"><Fizzwick>{#if title}<b>{title}</b>{/if}<span>{say}</span></Fizzwick></div>
  <div class="row">
    {#if pressable}<Button size="sm" onclick={press}>Press it</Button>{/if}
    <Button size="sm" variant="secondary" onclick={end}>Done</Button>
  </div>
</div>

<style>
  .sheet { position: fixed; inset: 0; z-index: var(--z-fizz); cursor: help; background: color-mix(in srgb, var(--accent) 7%, transparent); }
  .ring { position: fixed; z-index: var(--z-fizz); pointer-events: none; border: 3px solid var(--accent); border-radius: var(--r-md); box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 30%, transparent); }
  .note {
    position: fixed; z-index: var(--z-fizz); left: 50%; translate: -50%; bottom: calc(var(--safe-bottom) + var(--s-3)); width: min(440px, calc(100vw - 2 * var(--s-3)));
    display: flex; flex-direction: column; gap: var(--s-2); padding: var(--s-3); border-radius: var(--r-lg);
    background: var(--bg-raised); border: 1.5px solid var(--line-strong); box-shadow: var(--shadow);
  }
  .high { bottom: auto; top: calc(var(--safe-top) + var(--s-3)); }
  .row { display: flex; gap: var(--s-2); justify-content: flex-end; }
</style>
