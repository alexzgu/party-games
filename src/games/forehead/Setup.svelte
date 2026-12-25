<script lang="ts">
  import { gameAbout, gameName } from '../../app.config';
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import PackList from '../../components/PackList.svelte';
  import RulesCard from '../../components/RulesCard.svelte';
  import RoundSettings from './RoundSettings.svelte';
  import { wordDecks } from '../../lib/packs/forehead';
  import { back, go } from '../../lib/router.svelte';
  import { DEFAULT_DECKS, prefs, savePrefs, selectedDecks } from './state.svelte';
  import { keptPicks } from '../../lib/lend';
  import { startRound } from './flow';
  import { deckEntry } from './find';
  import { roundSummary } from './roundSummary';
  import { deckHasPics, ensureCardPicIndex } from '../../lib/cardPics.svelte';

  let decks = $state.raw(wordDecks());
  // Drop selections of decks that were deleted since; when every one was, Movies is ticked instead.
  // svelte-ignore state_referenced_locally
  prefs.deckIds = keptPicks(decks, prefs.deckIds, DEFAULT_DECKS);
  const entries = $derived(decks.map(deckEntry));
  // Every pick (a tap, an import) is kept for next time.
  $effect(() => {
    $state.snapshot(prefs.deckIds);
    savePrefs();
  });

  const chosen = $derived(selectedDecks(prefs.deckIds));
  const wordCount = $derived(chosen.reduce((n, d) => n + d.words.length, 0));
  // Only picture keys are read here (no image bytes): the toggle shows only when it matters.
  void ensureCardPicIndex();
  const hasPics = $derived(selectedDecks(prefs.deckIds).some((d) => deckHasPics(d.id)));

  function start() {
    startRound($state.snapshot(prefs.deckIds), prefs.seconds, prefs.input, false, prefs.showImages);
  }

  const startLabel = $derived(
    chosen.length === 0 ? 'Pick a pack' : wordCount === 0 ? 'Those packs have no words yet' : chosen.length === 1 ? `Start · ${chosen[0].name}` : `Start · ${chosen.length} packs mixed`,
  );
</script>

<Screen fill title={gameName('forehead')} about={gameAbout('forehead')} accent="var(--c-forehead)" onback={() => back('/games')} backLabel="Games">
  {#snippet trailing()}
    <HowTo>
      <ol>
        <li>Hold the phone sideways on your forehead, screen facing out.</li>
        <li>The countdown starts once the phone is steady.</li>
        <li>Your friends shout clues. They can't say the word itself.</li>
        <li><b>Tilt down</b> when you get it. <b>Tilt up</b> to pass.</li>
        <li>Rather tap? Your right hand taps <b>Got it</b>, your left hand taps <b>Pass</b>. Each side is labelled on its edge.</li>
        <li>Score as many as you can before the timer runs out. Set the round length under Round, just above Start.</li>
        <li>Tilted the wrong way? Tap the word on the results screen to fix it.</li>
      </ol>
    </HowTo>
  {/snippet}

  <PackList game="forehead" entries={entries} bind:selected={prefs.deckIds} noun="words" placeholder="Search packs or words"
    makeHint="Paste a list, type one or ask the wizard"
    onedit={(id) => go('/forehead/deck?id=' + encodeURIComponent(id))} onmake={() => go('/forehead/make')} onimported={() => (decks = wordDecks())} />

  {#snippet actions()}
    <RulesCard compact title="Round" summary={roundSummary(prefs.seconds, prefs.input)}>
      <RoundSettings {hasPics} oncalibrate={() => go('/forehead/calibrate')} />
    </RulesCard>
    <Button size="lg" disabled={wordCount === 0} onclick={start}>{startLabel}</Button>
  {/snippet}
</Screen>
