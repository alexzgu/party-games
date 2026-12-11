<script lang="ts">
  // The winner's colour floods in, scores stack up, confetti falls. A tap during the entrance
  // shows everything at once (TapToFinish around it); any tap clears the confetti.
  import { onMount } from 'svelte';
  import Button from '../../components/Button.svelte';
  import AddMore from '../../components/AddMore.svelte';
  import Confetti from './Confetti.svelte';
  import { other, scores, type Game, type TeamIndex } from './state';
  import { winLine } from './summary';
  import { teamColor } from './look';
  import { cardId } from './cards';
  import { MORE_RANGE, moreCards } from './generate';
  import { learnTargetFor } from './learn';
  import { sfx } from '../../lib/sound';
  import { haptic } from '../../lib/haptics';
  import { hasKey } from '../../lib/claude';
  import { customTaboo, tabooPacks } from '../../lib/packs/taboo';
  import type { TabooCard, TabooPack } from '../../lib/packTypes';
  import { mergeOnTop } from '../../lib/addMore';
  import { NO_ROOM } from '../../lib/packfile';
  import type { ShareChoice } from '../../lib/shareChoice.svelte';

  let { game, demo = false, onrematch, onsetup, onhome }:
    { game: Game; demo?: boolean; onrematch: () => void; onsetup: () => void; onhome: () => void } = $props();

  const w = $derived((game.winner ?? 0) as TeamIndex);
  const l = $derived(other(w));
  const s = $derived(scores(game));
  let confetti = $state(true);

  const learnTarget = $derived.by(() => {
    if (demo || !hasKey()) return null;
    return learnTargetFor(game.turns, game.packIds, tabooPacks(), customTaboo.isBuiltin);
  });

  let learning = $state(false);
  let learningPackId = $state<string | null>(null);
  let learningSteer = $state('');
  let learnedNote = $state('');
  let deletedNote = $state('');

  const livePack = (id = learningPackId): TabooPack | undefined =>
    id ? tabooPacks().find((p) => p.id === id && !customTaboo.isBuiltin(p.id)) : undefined;
  const activeLearnPack = $derived(learning ? livePack() : undefined);
  const otherWords = (id: string): string[] => tabooPacks().filter((p) => p.id !== id).flatMap((p) => p.cards.map((c) => c.word));

  function packDeleted(): void {
    learning = false;
    learningPackId = null;
    deletedNote = 'That pack was deleted.';
  }

  function openLearn(): void {
    if (!learnTarget) return;
    const cur = livePack(learnTarget.pack.id);
    if (!cur) {
      packDeleted();
      return;
    }
    confetti = false;
    learnedNote = '';
    deletedNote = '';
    learningPackId = cur.id;
    learningSteer = learnTarget.steer;
    learning = true;
  }

  $effect(() => {
    if (learning && !livePack()) packDeleted();
  });

  function addLearned(kept: TabooCard[], share: ShareChoice): string | void {
    // Re-read the live pack right now (never a stale snapshot): a second Learn adds to the first,
    // and a pack deleted in another tab is never recreated.
    const target = livePack();
    if (!target) {
      packDeleted();
      return;
    }
    const cards = mergeOnTop(target.cards, $state.snapshot(kept), cardId);
    const { custom: _, ...plain } = target;
    if (!customTaboo.put({ ...plain, cards })) return NO_ROOM;
    share.added(target.id);
    learning = false;
    learningPackId = null;
    learnedNote = `Added ${kept.length} ${kept.length === 1 ? 'card' : 'cards'} to “${target.name}”.`;
    sfx.correct();
  }

  onMount(() => {
    sfx.win();
    haptic.end();
    const clear = () => (confetti = false);
    addEventListener('pointerdown', clear);
    return () => removeEventListener('pointerdown', clear);
  });
</script>

{#if learning && activeLearnPack}
  {@const p = activeLearnPack}
  <AddMore game="taboo" pack={p} title="🧙 Learn from this round" name={p.name} noun="cards" range={MORE_RANGE} accent="var(--c-taboo)"
    steerHint="e.g. more about food, easier" initialSteer={learningSteer}
    ask={(o) => {
      const cur = livePack();
      if (!cur) {
        packDeleted();
        return Promise.resolve(0);
      }
      return moreCards(cur, otherWords(cur.id), { ...o, isPrivate: o.isPrivate || cur.private === true });
    }} keyOf={cardId} onadd={addLearned} onclose={() => { learning = false; learningPackId = null; }}>
    {#snippet item(c: TabooCard)}<span class="txt"><span class="w">{c.word}</span><span class="b">{c.banned.join(' · ')}</span></span>{/snippet}
  </AddMore>
{:else}
  {#if confetti}<Confetti colors={[teamColor(w), teamColor(w), teamColor(l), 'var(--c-gold)']} />{/if}
  <div class="win fade-in t{w}" style:--team={teamColor(w)} style:--accent={teamColor(w)}>
    <div class="trophy pop-in" aria-hidden="true">🏆</div>
    <h1 class="pop-in" style:animation-delay="120ms"><span>{game.names[w]}</span> win!</h1>
    <div class="final" aria-label="Final score">
      <div class="row pop-in" style:animation-delay="320ms" style:--team={teamColor(w)}><span>{game.names[w]}</span><b>{s[w]}</b></div>
      <div class="row lose pop-in" style:animation-delay="440ms" style:--team={teamColor(l)}><span>{game.names[l]}</span><b>{s[l]}</b></div>
    </div>
    <p class="faint pop-in" style:animation-delay="560ms">
      {winLine(game)}
    </p>
    <div class="actions pop-in" style:animation-delay="680ms">
      {#if learnTarget}
        <Button variant="secondary" onclick={openLearn} tip="Uses what worked and what got skipped this round to conjure better cards for your pack">
          🧙 Learn for “{learnTarget.pack.name}”
        </Button>
      {/if}
      {#if learnedNote}<p class="learned" role="status">{learnedNote}</p>{/if}
      {#if deletedNote}<p class="deleted" role="status">{deletedNote}</p>{/if}
      <Button size="lg" onclick={onrematch} tip="Same teams and packs, scores back to zero">Rematch</Button>
      <Button variant="secondary" onclick={onsetup}>Setup</Button>
      <Button variant="ghost" onclick={onhome}>Home</Button>
    </div>
  </div>
{/if}

<style>
  .win {
    --x: 25%;
    position: relative; isolation: isolate;
    min-height: 100dvh; max-width: 640px; margin: 0 auto;
    display: flex; flex-direction: column; align-items: center; gap: var(--s-4); text-align: center;
    padding: calc(var(--safe-top) + var(--s-7)) calc(var(--safe-right) + var(--s-4)) calc(var(--safe-bottom) + var(--s-4)) calc(var(--safe-left) + var(--s-4));
  }
  .win.t1 { --x: 75%; }
  .win::before {
    content: ''; position: fixed; inset: 0; z-index: -1; pointer-events: none;
    background: radial-gradient(110% 55% at var(--x) 0%, color-mix(in srgb, var(--team) 38%, transparent), transparent 75%), var(--bg);
  }
  .trophy { font-size: 5rem; line-height: 1; filter: drop-shadow(0 10px 24px color-mix(in srgb, var(--shade) 50%, transparent)); }
  h1 { font-size: clamp(2.6rem, calc(12vw * var(--text-scale)), 4rem); line-height: 1; }
  h1 span { color: var(--team); display: block; text-shadow: 0 0 36px color-mix(in srgb, var(--team) calc(55% * var(--glow)), transparent); overflow-wrap: anywhere; }
  .final { width: 100%; display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-3); }
  .row {
    display: flex; justify-content: space-between; align-items: center;
    padding: var(--s-3) var(--s-4); border-radius: var(--r-md);
    background: color-mix(in srgb, var(--team) 18%, var(--surface)); border: 2px solid var(--team);
    box-shadow: 0 0 24px color-mix(in srgb, var(--team) calc(35% * var(--glow)), transparent);
    font-weight: 800; font-size: 1.15rem; color: var(--team);
  }
  .row b { font-family: var(--font-display); font-size: 2rem; line-height: 1; color: var(--text); }
  .row.lose { background: color-mix(in srgb, var(--team) 8%, var(--surface)); border-color: color-mix(in srgb, var(--team) 35%, transparent); box-shadow: none; }
  .row.lose b { color: var(--text-dim); }
  .actions { width: 100%; margin-top: auto; display: flex; flex-direction: column; gap: var(--s-2); }
  .learned { margin: 0; color: var(--c-good); font-weight: 600; font-size: 0.9rem; }
  .deleted { margin: 0; color: var(--text-dim); font-weight: 600; font-size: 0.9rem; }
  .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .w { font-weight: 800; font-family: var(--font-display); font-size: 1.05rem; }
  .b { font-size: 0.85rem; color: var(--text-faint); overflow-wrap: anywhere; }
  /* A phone on its side (as Spectrum's win): the winner and how the game went on the left, the
     scores and buttons on the right. */
  @media (orientation: landscape) and (max-height: 500px) {
    .win {
      max-width: 960px; display: grid; align-items: center; column-gap: var(--s-5); row-gap: var(--s-2);
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      padding-top: calc(var(--safe-top) + var(--s-3)); padding-bottom: calc(var(--safe-bottom) + var(--s-2));
    }
    .trophy { grid-column: 1; grid-row: 1; align-self: end; font-size: 3rem; }
    h1 { grid-column: 1; grid-row: 2; font-size: clamp(2rem, calc(6vw * var(--text-scale)), 3.2rem); }
    .faint { grid-column: 1; grid-row: 3; align-self: start; }
    .final, .actions { grid-column: 2; margin: 0; }
    .final { grid-row: 1 / 3; }
    .actions { grid-row: 3; }
    .row { padding: var(--s-2) var(--s-4); }
    .row b { font-size: 1.6rem; }
  }
</style>
