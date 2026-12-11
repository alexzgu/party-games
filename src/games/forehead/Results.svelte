<script lang="ts">
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import AddMore from '../../components/AddMore.svelte';
  import { sfx } from '../../lib/sound';
  import { haptic } from '../../lib/haptics';
  import { hasKey } from '../../lib/claude';
  import { customDecks, wordDecks } from '../../lib/packs/forehead';
  import type { WordDeck } from '../../lib/packTypes';
  import { mergeOnTop } from '../../lib/addMore';
  import { NO_ROOM } from '../../lib/packfile';
  import type { ShareChoice } from '../../lib/shareChoice.svelte';
  import { MORE_RANGE, moreWords } from './generate';
  import { itemKey } from './words';
  import { score, toggle, type Round } from './round';
  import { relogRound } from './log';
  import { clearSession, deckLabel, recordScore, selectedDecks, session, setRound } from './state.svelte';

  // Score headline, every word (tap to fix a mis-tilt), this sitting's scores, what next.
  let { round, onagain, ondecks, onhome }: {
    round: Round;
    onagain: () => void;
    ondecks: () => void;
    onhome: () => void;
  } = $props();

  const points = $derived(score(round.shown));
  const decks = $derived(deckLabel(selectedDecks(round.deckIds)));
  const best = $derived(Math.max(0, ...session.rounds.map((r) => r.score)));
  const cheer = $derived(
    points >= 12 ? 'Legend 👑' : points >= 8 ? 'On fire 🔥' : points >= 5 ? 'Nice one!' : points >= 2 ? 'Warming up' : 'Tough crowd',
  );

  /** The most a learned steer takes of AddMore's 120 characters, so the player has room to type more. */
  const STEER_MAX = 96;
  /** A played word as a steer may carry it: no angle brackets or line breaks, spaces squeezed, at most 24 characters. */
  const cleanWord = (w: string) => w.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24).trim();

  /**
   * "More like …; avoid ones like …" from the words got and passed, taking one of each in turn so
   * both halves get a say, and only whole words: a word that would take it past `STEER_MAX` ends its side.
   */
  function steerFrom(gotWords: string[], passedWords: string[]): string {
    const tidy = (list: string[]) => [...new Map(list.map(cleanWord).filter(Boolean).map((w) => [w.toLowerCase(), w])).values()];
    const lists = [tidy(gotWords), tidy(passedWords)];
    const picked: string[][] = [[], []];
    const text = (p: string[][]) => [p[0].length ? `More like ${p[0].join(', ')}` : '', p[1].length ? `avoid ones like ${p[1].join(', ')}` : ''].filter(Boolean).join('; ');
    const open = [lists[0].length > 0, lists[1].length > 0];
    for (let turn = 0; open[0] || open[1]; turn = 1 - turn) {
      if (!open[turn]) continue;
      const next = lists[turn][picked[turn].length];
      const tried = picked.map((p, k) => (k === turn ? [...p, next] : p));
      if (text(tried).length > STEER_MAX) { open[turn] = false; continue; }
      picked[turn].push(next);
      if (picked[turn].length >= lists[turn].length) open[turn] = false;
    }
    return text(picked);
  }

  // "Learn from a round": find the custom pack with the most played words in this round.
  const learnTarget = $derived.by(() => {
    if (!hasKey() || !round.shown.length) return null;
    const counts = new Map<string, number>();
    for (const s of round.shown) {
      if (s.packId && !customDecks.isBuiltin(s.packId)) counts.set(s.packId, (counts.get(s.packId) ?? 0) + 1);
    }
    let bestId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!bestId) {
      const customIds = round.deckIds.filter((id) => !customDecks.isBuiltin(id));
      if (customIds.length === 1) bestId = customIds[0];
    }
    if (!bestId) return null;
    const pack = wordDecks().find((d) => d.id === bestId);
    if (!pack) return null;
    const items = round.shown.filter((s) => !s.packId || s.packId === bestId);
    const got = items.filter((s) => s.ok).map((s) => s.word);
    const passed = items.filter((s) => !s.ok).map((s) => s.word);
    return { pack, steer: steerFrom(got, passed) };
  });

  let learning = $state(false);
  let learnedNote = $state('');

  function addLearned(kept: string[], share: ShareChoice): string | void {
    const shown = learnTarget?.pack;
    if (!shown) return;
    // The deck as saved now, not as it was when this screen opened: a second Learn adds to the first.
    const target = wordDecks().find((d) => d.id === shown.id) ?? shown;
    const words = mergeOnTop(target.words, kept, itemKey);
    const { custom: _, ...plain } = target as WordDeck & { custom?: boolean };
    if (!customDecks.put({ ...plain, words })) return NO_ROOM;
    share.added(target.id);
    learning = false;
    learnedNote = `Added ${kept.length} ${kept.length === 1 ? 'word' : 'words'} to “${target.name}”.`;
    sfx.correct();
  }

  function fix(i: number) {
    const shown = toggle(round.shown, i);
    const next = { ...round, shown };
    setRound(next);
    if (round.logId) relogRound(round.logId, next);
    recordScore({ id: round.id, score: score(shown), total: shown.length, decks });
    if (shown[i].ok) { sfx.correct(); haptic.correct(); } else { sfx.pass(); haptic.pass(); }
  }
</script>

{#if learning && learnTarget}
  {@const p = learnTarget.pack}
  <AddMore game="forehead" pack={p} title="🧙 Learn from this round" name={p.name} noun="words" range={MORE_RANGE} accent="var(--c-forehead)"
    steerHint="e.g. easier, more pop culture" initialSteer={learnTarget.steer}
    ask={(o) => moreWords(p, o)} keyOf={itemKey} onadd={addLearned} onclose={() => (learning = false)}>
    {#snippet item(w: string)}<span>{w}</span>{/snippet}
  </AddMore>
{:else}
<Screen title="Round over" accent="var(--c-forehead)" onback={ondecks} backLabel="Change packs">
  <div class="hero pop-in">
    <span class="big" aria-hidden="true">{points}</span>
    <div class="hero-txt">
      <p class="cheer">{cheer}</p>
      <p class="muted">{points} got · {round.shown.length - points} passed · {decks}</p>
    </div>
  </div>

  {#if round.shown.length}
    <p class="faint tip">{round.tilt ? 'Tilted the wrong way?' : 'Tapped the wrong side?'} Tap a word to fix it.</p>
    <ul class="words">
      {#each round.shown as s, i (i)}
        <li class="pop-in" style:animation-delay="{Math.min(i, 20) * 22}ms">
          <button class="w" class:ok={s.ok} onclick={() => fix(i)} aria-label="{s.word}: {s.ok ? 'got it' : 'passed'}. Tap to change." data-tip={s.ok ? 'Got it. Click to change it to passed' : 'Passed. Click to change it to got it'}>
            <span class="mark" aria-hidden="true">{s.ok ? '✓' : '✗'}</span>
            <span class="text">{s.word}</span>
            <span class="state">{s.ok ? 'Got it' : 'Passed'}</span>
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">No words this round.</p>
  {/if}

  {#if learnTarget}
    <div class="learn">
      <Button variant="secondary" onclick={() => { learnedNote = ''; learning = true; }} tip="Uses what worked and what got skipped this round to conjure better words for your pack">
        🧙 Learn for “{learnTarget.pack.name}”
      </Button>
      {#if learnedNote}<p class="learned" role="status">{learnedNote}</p>{/if}
    </div>
  {/if}

  {#if session.rounds.length > 1}
    <section class="session">
      <div class="sess-head">
        <h3>This session</h3>
        <button class="link" onclick={clearSession} data-tip="Empties this list of rounds">Clear</button>
      </div>
      <ol>
        {#each session.rounds as r, i (r.id)}
          <li class:me={r.id === round.id}>
            <span class="rn">Round {i + 1}</span>
            <span class="rd faint">{r.decks}</span>
            <span class="rs">{r.score === best ? '👑 ' : ''}{r.score}</span>
          </li>
        {/each}
      </ol>
    </section>
  {/if}

  {#snippet actions()}
    <Button size="lg" onclick={onagain}>Next player</Button>
    <div class="row2">
      <Button variant="secondary" onclick={ondecks}>Change packs</Button>
      <Button variant="ghost" onclick={onhome}>Home</Button>
    </div>
  {/snippet}
</Screen>
{/if}

<style>
  .hero { display: flex; align-items: center; gap: var(--s-4); padding: var(--s-2) 0; }
  .big {
    font-family: var(--font-display); font-weight: 800; font-size: clamp(5rem, calc(26vw * var(--text-scale)), 7.5rem); line-height: 0.9;
    color: var(--accent); letter-spacing: -0.05em; font-variant-numeric: tabular-nums;
    text-shadow: 0 10px 40px color-mix(in srgb, var(--accent) calc(40% * var(--glow)), transparent);
  }
  .hero-txt { display: flex; flex-direction: column; gap: var(--s-1); }
  .cheer { font-family: var(--font-display); font-weight: 800; font-size: 1.7rem; line-height: 1.05; letter-spacing: -0.02em; }
  .tip { font-size: 0.92rem; margin-bottom: calc(-1 * var(--s-2)); }
  .words { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .w {
    width: 100%; min-height: var(--tap); display: flex; align-items: center; gap: var(--s-3); text-align: left;
    padding: var(--s-2) var(--s-4) var(--s-2) var(--s-2); border-radius: var(--r-md); border: 1.5px solid transparent;
    background: var(--surface); transition: background var(--dur) ease, border-color var(--dur) ease, transform var(--dur-fast) var(--ease-out);
  }
  .w:active { transform: scale(0.98); }
  .w.ok { background: color-mix(in srgb, var(--c-good) 16%, var(--surface)); border-color: color-mix(in srgb, var(--c-good) 45%, transparent); }
  .mark {
    flex: none; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; font-weight: 900; font-size: 1.1rem;
    background: color-mix(in srgb, var(--c-pass) 22%, transparent); color: var(--c-pass);
    transition: background var(--dur) ease, color var(--dur) ease;
  }
  .ok .mark { background: var(--c-good); color: var(--on-accent); }
  .text { flex: 1; font-family: var(--font-display); font-weight: 700; font-size: 1.2rem; letter-spacing: -0.01em; }
  .w:not(.ok) .text { color: var(--text-dim); }
  .state { font-size: 0.82rem; font-weight: 600; color: var(--c-pass); }
  .ok .state { color: var(--c-good); }
  .session { background: var(--bg-raised); border-radius: var(--r-lg); padding: var(--s-3) var(--s-4); border: 1.5px solid var(--line); }
  .sess-head { display: flex; justify-content: space-between; align-items: center; }
  .link { border: 0; background: transparent; color: var(--text-faint); min-height: 44px; padding: 0 var(--s-2); font-weight: 600; }
  .session ol { list-style: none; margin: 0; padding: 0; }
  .session li { display: flex; align-items: baseline; gap: var(--s-3); padding: 6px 0; border-top: 1px solid var(--line); }
  .session li.me .rn, .session li.me .rs { color: var(--accent); }
  .rn { font-weight: 700; flex: none; }
  .rd { flex: 1; font-size: 0.85rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rs { font-family: var(--font-display); font-weight: 800; font-size: 1.25rem; font-variant-numeric: tabular-nums; }
  .row2 { display: flex; gap: var(--s-2); }
  .learn { display: flex; flex-direction: column; gap: var(--s-1); }
  .learned { margin: 0; color: var(--c-good); font-weight: 600; font-size: 0.9rem; }
</style>
