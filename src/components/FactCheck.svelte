<script lang="ts" generics="T">
  import { onDestroy, type Snippet } from 'svelte';
  import Screen from './Screen.svelte';
  import Button from './Button.svelte';
  import LinkButton from './LinkButton.svelte';
  import MagicWords from './MagicWords.svelte';
  import { gameName, type PackGameId } from '../app.config';
  import { canWebVerify, hasKey, viaPass, WANTS, WebVerifyUnavailable, webVerifyLeft } from '../lib/claude';
  import {
    FACT_FORMATS, problemSummaryFrom, runFactCheck, runWebVerify, sortFactFlags, WEB_BATCH, WEB_PRIVATE, WEB_SEARCHES,
    type FactFlag, type WebFactResult,
  } from '../lib/factCheck';
  import type { FixContext } from '../lib/fixCards';
  import { ownPack } from '../lib/packfile';
  import { safeSourceUrl } from '../lib/webSources';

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
  // Phase 2: the opt-in web check of Stage A's flags.
  let webRunning = $state(false);
  let webDone = $state(false);
  let webStopped = $state(false);
  let webError = $state('');
  let webNote = $state('');
  let webChecked = $state(0);
  let webTotal = $state(0);
  let webLeft = $state<number | null>(webVerifyLeft());
  /** Indices a web check confirmed ('ok'): still shown, but unchecked by default. */
  let confirmed = $state<Set<number>>(new Set());
  let webCtrl: AbortController | null = null;

  const keyed = $derived(hasKey());
  const limit = $derived(maxFix ?? Infinity);
  const selectedFlags = $derived(flags.filter((f) => !unchecked.has(f.index)));
  const capped = $derived(Number.isFinite(limit) && selectedFlags.length > limit);
  const sendFlags = $derived(capped ? selectedFlags.slice(0, limit) : selectedFlags);
  const open = $derived(flags.filter((f) => !confirmed.has(f.index)));
  const wrongCount = $derived(open.filter((f) => f.status === 'wrong').length);
  const staleCount = $derived(open.filter((f) => f.status === 'stale').length);
  /** Flags not yet checked on the web. */
  const pending = $derived(open.filter((f) => f.basis !== 'web'));
  const webBatches = $derived(Math.ceil(pending.length / WEB_BATCH));

  onDestroy(() => {
    ctrl?.abort();
    webCtrl?.abort();
  });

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

  /** Live: re-read before every web batch; unsaved or private packs count as private. */
  function isPrivate(): boolean {
    if (context().isPrivate || !packId) return true;
    const saved = ownPack(game, packId);
    return !saved || saved.private === true;
  }

  async function run() {
    ctrl?.abort();
    webCtrl?.abort();
    const c = (ctrl = new AbortController());
    running = true;
    done = false;
    stopped = false;
    error = '';
    checked = 0;
    flags = [];
    unchecked = new Set();
    confirmed = new Set();
    webRunning = false;
    webDone = false;
    webStopped = false;
    webError = '';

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
    if (webRunning) {
      // Verdicts already in stay on screen; only the rest of the web pass stops.
      webStopped = true;
      webCtrl?.abort();
      webRunning = false;
    }
    if (!running) return;
    stopped = true;
    ctrl?.abort();
    running = false;
  }

  function applyVerdict(r: WebFactResult) {
    const prev = flags.find((f) => f.index === r.index);
    const source = r.source && { source: r.source };
    if (r.verdict === 'ok') {
      // Confirmed on the web: kept on screen, but unchecked so it is not sent to Fix.
      confirmed = new Set(confirmed).add(r.index);
      unchecked = new Set(unchecked).add(r.index);
    }
    upsertFlag({ index: r.index, status: r.verdict === 'ok' ? prev?.status ?? 'stale' : r.verdict, reason: r.reason, basis: 'web', ...source });
  }

  async function verifyWeb() {
    if (running || webRunning || !pending.length) return;
    if (isPrivate()) {
      webError = WEB_PRIVATE;
      return;
    }
    const todo: FactFlag[] = $state.snapshot(pending);
    const c = (webCtrl = new AbortController());
    webRunning = true;
    webDone = false;
    webStopped = false;
    webError = '';
    webChecked = 0;
    webTotal = todo.length;
    try {
      await runWebVerify({
        gameLabel: gameName(game),
        itemFormat: FACT_FORMATS[game],
        items: cards,
        flags: todo,
        lineOf,
        isPrivate,
        signal: c.signal,
        onVerdict: (r) => {
          if (!c.signal.aborted) applyVerdict(r);
        },
        onProgress: (n) => {
          if (!c.signal.aborted) webChecked = n;
        },
      });
      if (!c.signal.aborted) webDone = true;
    } catch (e) {
      if (c.signal.aborted) return;
      if (e instanceof WebVerifyUnavailable) webNote = e.message;
      else webError = (e as Error).message;
    } finally {
      if (webCtrl === c) {
        webRunning = false;
        webCtrl = null;
      }
      webLeft = webVerifyLeft();
    }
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
    webCtrl?.abort();
    const keys = sendFlags.flatMap((f) => (cards[f.index] !== undefined ? [keyOf(cards[f.index])] : []));
    if (!keys.length) return;
    onfix(keys, problemSummaryFrom(sendFlags));
  }

  function leave() {
    ctrl?.abort();
    webCtrl?.abort();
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
        <b>{open.length}</b> flagged
        {#if open.length}({#if wrongCount}{wrongCount} wrong{/if}{#if wrongCount && staleCount}, {/if}{#if staleCount}{staleCount} uncertain{/if}){/if}
        {#if confirmed.size}· {confirmed.size} confirmed on the web{/if}
        · <LinkButton onclick={() => run()} tip="Run the fact-check again from scratch">Check again</LinkButton>
      </p>
    {/if}

    {#if capped}
      <p class="cap-note" role="status">Fix handles up to {limit} cards at once — the first {limit} selected will be loaded.</p>
    {/if}

    {#if flags.length > 0 && !running}
      <div class="web">
        {#if webRunning}
          <p class="waiting" role="status"><span class="dot" aria-hidden="true"></span> 🌐 Web-checked {webChecked} of {webTotal}…</p>
        {:else if webNote || !canWebVerify()}
          <p class="web-note">{webNote || (viaPass() ? 'This wizard server cannot check the web yet.' : 'Checking the web takes a Claude or ChatGPT key, or the magic words.')} The model check above still stands.</p>
        {:else if pending.length > 0}
          {@const priv = isPrivate()}
          <Button variant="secondary" size="sm" onclick={verifyWeb} disabled={priv} tip="Re-checks only the flagged items with a web search">🌐 Verify {pending.length} on the web</Button>
          <p class="web-note">
            {#if priv}{WEB_PRIVATE}{:else}Takes ~20–60s · up to {webBatches * WEB_SEARCHES} web searches ({WEB_SEARCHES} per {WEB_BATCH} items){#if webLeft !== null} · {webLeft} left on the wizard server{/if} · public packs only.{/if}
          </p>
        {:else if webDone}
          <p class="web-note" role="status">🌐 Every flag has been checked on the web.</p>
        {/if}
        {#if webStopped}<p class="web-note" role="status">Web check stopped — verdicts so far are kept.</p>{/if}
        {#if webError}<div class="error" role="alert"><p>{webError}</p></div>{/if}
      </div>
    {/if}

    {#if flags.length > 0}
      <ul class="flags" aria-label="Flagged items">
        {#each flags as flag (flag.index)}
          {@const card = cards[flag.index]}
          {@const isSelected = !unchecked.has(flag.index)}
          {@const safe = flag.source ? safeSourceUrl(flag.source.url) : null}
          {@const s = safe && flag.source ? { ...flag.source, url: safe } : null}
          <li class="pop-in">
            <label class="card" class:selected={isSelected}>
              <input class="check" type="checkbox" checked={isSelected} onchange={() => toggle(flag.index)} />
              <span class="body">
                <span class="head">
                  {#if confirmed.has(flag.index)}
                    <span class="pill ok">✓ Confirmed</span>
                  {:else}
                    <span class="pill" class:wrong={flag.status === 'wrong'} class:stale={flag.status === 'stale'}>
                      {flag.status === 'wrong' ? 'Wrong' : 'Uncertain'}
                    </span>
                  {/if}
                  <span class="basis">{flag.basis === 'web' ? '🌐 Web-checked' : '🧠 Model guess'}</span>
                  <span class="reason">{flag.reason}</span>
                  {#if s}
                    <a class="src" href={s.url} target="_blank" rel="noopener noreferrer nofollow" referrerpolicy="no-referrer" title={s.title}>{s.host}</a>
                  {/if}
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
    {#if running || webRunning}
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
  .pill.ok { background: color-mix(in srgb, var(--c-good) 20%, var(--surface)); color: var(--c-good); }
  .basis { font-size: 0.8rem; font-weight: 600; color: var(--text-faint); white-space: nowrap; }
  .src { font-size: 0.82rem; font-weight: 600; color: var(--accent); overflow-wrap: anywhere; }
  .web { display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-2); }
  .web-note { margin: 0; color: var(--text-faint); font-size: 0.85rem; line-height: 1.35; }
</style>
