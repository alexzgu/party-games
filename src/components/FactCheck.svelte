<script lang="ts" generics="T">
  import { onDestroy, type Snippet } from 'svelte';
  import Screen from './Screen.svelte';
  import Button from './Button.svelte';
  import LinkButton from './LinkButton.svelte';
  import MagicWords from './MagicWords.svelte';
  import { gameName, type PackGameId } from '../app.config';
  import { hasKey, WANTS } from '../lib/claude';
  import { FACT_FORMATS, problemSummaryFrom, runFactCheck, sortFactFlags, type FactFlag } from '../lib/factCheck';
  import type { FixContext } from '../lib/fixCards';
  import { ownPack } from '../lib/packfile';

  // "🔍 Fact-check", opened from Smarty Pants or Big Board pack editors in place of the editor:
  // runs an offline AI audit in batches and streams back flagged items so the player can hand them
  // straight into FixCards.
  let { game, packId, name, cards, keyOf, lineOf, item, context, onfix, onclose, accent, maxFix }: {
    game: PackGameId;
    packId: string;
    name: string;
    cards: T[];
    keyOf: (t: T) => string;
    lineOf: (t: T) => string;
    item: Snippet<[T]>;
    context: () => FixContext;
    onfix: (pickedKeys: string[], problem: string) => void;
    onclose: () => void;
    accent?: string;
    /** Optional cap from `fixMax(game)` when handing selected flags into FixCards. */
    maxFix?: number;
  } = $props();

  let running = $state(false);
  let done = $state(false);
  let stopped = $state(false);
  let error = $state('');
  let checked = $state(0);
  let flags = $state<FactFlag[]>([]);
  /** Flag indices the user explicitly unchecked; every newly arrived flag starts checked. */
  let unchecked = $state<Set<number>>(new Set());
  let started = false;
  let ctrl: AbortController | null = null;

  const keyed = $derived(hasKey());
  const limit = $derived(maxFix ?? Infinity);
  const selectedFlags = $derived(flags.filter((f) => !unchecked.has(f.index)));
  const capped = $derived(Number.isFinite(limit) && selectedFlags.length > limit);
  const sendFlags = $derived(capped ? selectedFlags.slice(0, limit) : selectedFlags);
  const wrongCount = $derived(flags.filter((f) => f.status === 'wrong').length);
  const staleCount = $derived(flags.filter((f) => f.status === 'stale').length);

  onDestroy(() => ctrl?.abort());

  $effect(() => {
    if (!keyed) {
      started = false;
      return;
    }
    if (!started) {
      started = true;
      void run();
    }
  });

  function upsertFlag(flag: FactFlag) {
    const rest = flags.filter((f) => f.index !== flag.index);
    flags = sortFactFlags([...rest, flag]);
  }

  async function run() {
    ctrl?.abort();
    const c = (ctrl = new AbortController());
    running = true;
    done = false;
    stopped = false;
    error = '';
    checked = 0;
    flags = [];
    unchecked = new Set();

    const ctx = context();
    const checkPrivate = () => {
      if (ctx.isPrivate || !packId) return true;
      const saved = ownPack(game, packId);
      return !saved || saved.private === true;
    };

    try {
      const result = await runFactCheck({
        gameLabel: gameName(game),
        itemFormat: FACT_FORMATS[game],
        items: cards,
        lineOf,
        context: { ...ctx, isPrivate: checkPrivate() },
        isPrivate: checkPrivate,
        signal: c.signal,
        onFlag: (flag) => {
          if (!c.signal.aborted) upsertFlag(flag);
        },
        onProgress: (n) => {
          if (!c.signal.aborted) checked = n;
        },
      });
      if (!c.signal.aborted) {
        flags = result;
        done = true;
      }
    } catch (e) {
      if (!c.signal.aborted) error = (e as Error).message;
    } finally {
      if (ctrl === c) {
        running = false;
        ctrl = null;
      }
    }
  }

  function stop() {
    if (!running) return;
    stopped = true;
    ctrl?.abort();
    running = false;
  }

  function toggle(index: number) {
    const next = new Set(unchecked);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    unchecked = next;
  }

  function fixSelected() {
    if (!sendFlags.length) return;
    ctrl?.abort();
    const keys = sendFlags.flatMap((f) => (cards[f.index] !== undefined ? [keyOf(cards[f.index])] : []));
    if (!keys.length) return;
    onfix(keys, problemSummaryFrom(sendFlags));
  }

  function leave() {
    ctrl?.abort();
    onclose();
  }
</script>

<Screen title="🔍 Fact-check" {accent} onback={leave} backLabel="Back to the pack">
  <p class="to">In “{name}” · {cards.length} {cards.length === 1 ? 'item' : 'items'}</p>
  <p class="disclaimer">Offline AI check — flags likely mistakes, outdated records, or ambiguous clues (does not search the live web).</p>

  {#if !keyed}
    {#if error}
      <div class="error" role="alert"><p>{error}</p></div>
    {/if}
    <MagicWords intro={WANTS} />
  {:else}
    {#if running}
      <p class="waiting" role="status"><span class="dot" aria-hidden="true"></span> Checked {checked} of {cards.length}…</p>
    {:else if error}
      <div class="error" role="alert">
        <p>{error}</p>
      </div>
    {:else if done && flags.length === 0}
      <div class="clean" role="status">
        <p>✅ Nothing flagged — all {cards.length} items looked solid.</p>
      </div>
    {:else if stopped && flags.length === 0}
      <p class="summary" role="status">Stopped after checking {checked} of {cards.length} — nothing flagged so far.</p>
    {:else if flags.length > 0}
      <p class="summary" role="status">
        {#if stopped}Stopped at {checked} of {cards.length} · {/if}
        <b>{flags.length}</b> flagged
        ({#if wrongCount}{wrongCount} wrong{/if}{#if wrongCount && staleCount}, {/if}{#if staleCount}{staleCount} uncertain{/if})
        · <LinkButton onclick={() => run()} tip="Run the fact-check again from scratch">Check again</LinkButton>
      </p>
    {/if}

    {#if capped}
      <p class="cap-note" role="status">Fix handles up to {limit} cards at once — the first {limit} selected will be loaded.</p>
    {/if}

    {#if flags.length > 0}
      <ul class="flags" aria-label="Flagged items">
        {#each flags as flag (flag.index)}
          {@const card = cards[flag.index]}
          {@const isSelected = !unchecked.has(flag.index)}
          <li class="pop-in">
            <label class="card" class:selected={isSelected}>
              <input class="check" type="checkbox" checked={isSelected} onchange={() => toggle(flag.index)} />
              <span class="body">
                <span class="head">
                  <span class="pill" class:wrong={flag.status === 'wrong'} class:stale={flag.status === 'stale'}>
                    {flag.status === 'wrong' ? 'Wrong' : 'Uncertain'}
                  </span>
                  <span class="reason">{flag.reason}</span>
                </span>
                {#if card}
                  <span class="preview">{@render item(card)}</span>
                {/if}
              </span>
            </label>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}

  {#snippet actions()}
    {#if running}
      <Button size="lg" variant="secondary" onclick={stop} tip="Stops checking; anything flagged so far stays on screen">Stop</Button>
    {:else if !keyed}
      <Button size="lg" variant="secondary" onclick={leave}>Back to pack</Button>
    {:else if flags.length > 0}
      <Button size="lg" onclick={fixSelected} disabled={sendFlags.length === 0} tip="Opens Fix with the selected cards pre-checked">🧙 Fix {sendFlags.length} flagged</Button>
    {:else}
      <Button size="lg" variant="secondary" onclick={() => run()}>Check again</Button>
      <Button size="lg" onclick={leave}>Back to pack</Button>
    {/if}
  {/snippet}
</Screen>

<style>
  .to { margin: 0; color: var(--text-dim); font-weight: 600; }
  .disclaimer { margin: 0; color: var(--text-faint); font-size: 0.85rem; line-height: 1.35; }
  .waiting { display: flex; align-items: center; gap: var(--s-2); color: var(--text-dim); font-weight: 600; margin: 0; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); animation: pulse 1s ease-in-out infinite; flex: none; }
  @keyframes pulse { 50% { opacity: 0.3; transform: scale(0.7); } }
  .summary { margin: 0; color: var(--text-dim); font-size: 0.9rem; }
  .cap-note { margin: 0; color: var(--c-pass); font-size: 0.85rem; font-weight: 600; }
  .clean {
    padding: var(--s-4); border-radius: var(--r-md);
    border: 1.5px solid color-mix(in srgb, var(--c-good) 45%, var(--line));
    background: color-mix(in srgb, var(--c-good) 12%, var(--surface));
  }
  .clean p { margin: 0; font-weight: 600; }
  .error {
    display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-2);
    padding: var(--s-3) var(--s-4); border-radius: var(--r-md);
    background: color-mix(in srgb, var(--c-bad) 16%, var(--surface));
  }
  .error p { margin: 0; }
  .flags { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s-2); }
  .card {
    display: flex; align-items: flex-start; gap: var(--s-3);
    min-height: var(--tap-min); padding: var(--s-3) var(--s-4);
    border-radius: var(--r-md); border: 1.5px solid var(--line); background: var(--surface);
    cursor: pointer; transition: border-color var(--dur-fast) ease, background var(--dur-fast) ease;
  }
  .card.selected {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 10%, var(--surface));
  }
  .check {
    flex: none; width: 20px; height: 20px; margin-top: 2px;
    accent-color: var(--accent); cursor: pointer;
  }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--s-2); }
  .head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--s-2); }
  .pill {
    flex: none; padding: 2px 8px; border-radius: var(--r-pill);
    font-size: 0.8rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
  }
  .pill.wrong {
    background: color-mix(in srgb, var(--c-bad) 20%, var(--surface));
    color: var(--bad-ink);
  }
  .pill.stale {
    background: color-mix(in srgb, var(--c-pass) 20%, var(--surface));
    color: var(--c-pass);
  }
  .reason { font-size: 0.9rem; font-weight: 600; color: var(--text); line-height: 1.35; overflow-wrap: anywhere; }
  .preview { color: var(--text-dim); font-size: 0.88rem; overflow-wrap: anywhere; }
</style>
