<script lang="ts">
  import { gameAbout, gameName } from '../../app.config';
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import PlayerList from '../../components/PlayerList.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import Toggle from '../../components/Toggle.svelte';
  import { unlockAudio } from '../../lib/sound';
  import Avatar from '../quick/Avatar.svelte';
  import Rules from './Rules.svelte';
  import { checkName, LIVES, MAX_PLAYERS, MIN_PLAYERS, type Game } from './logic';
  import { loadBest, loadSetup, saveSetup, type Setup } from './store';
  import { friendsFollow, friendsNow } from '../../lib/friends.svelte';

  let { saved, onresume, onstart, onhome }: { /** The game going on. */ saved: Game | null; onresume: () => void; onstart: (names: string[], setup: Setup) => void; onhome: () => void } = $props();

  const setup = $state(loadSetup());
  let names = $state(friendsNow());
  const best = loadBest();
  const short = $derived(!setup.solo && names.length < MIN_PLAYERS);

  // svelte-ignore state_referenced_locally
  const follow = friendsFollow(names);
  $effect(() => follow($state.snapshot(names)));
  $effect(() => saveSetup($state.snapshot(setup)));
</script>

<Screen title={gameName('copycat')} about={gameAbout('copycat')} onback={onhome} backLabel="Games">
  {#snippet trailing()}<Rules />{/snippet}
  <div class="setup">
    <Segmented label="How to play" options={[{ value: 0, label: 'Pass it round' }, { value: 1, label: 'Solo' }]} bind:value={() => (setup.solo ? 1 : 0), (v) => (setup.solo = v === 1)} />
    {#if setup.solo}
      <p class="solo">The phone plays a pattern, you tap it back. It gets one longer every time.{#if best}<br /><b>Your best: {best}</b>{/if}</p>
    {:else}
      <PlayerList faces friends room={440} bind:names min={MIN_PLAYERS} max={MAX_PLAYERS} check={checkName}>
        {#snippet avatar(name, i)}<Avatar {name} index={i} size={32} />{/snippet}
      </PlayerList>
      <div class="row">
        <span>Lives each</span>
        <Segmented label="Lives each" options={LIVES.map((n) => ({ value: n as number, label: String(n) }))} bind:value={setup.lives} />
      </div>
      <Toggle label="Play the pattern every turn" hint="Easier. Off: watch the others, or forget" bind:checked={setup.remind} />
    {/if}
  </div>
  {#snippet actions()}
    {#if saved}<Button size="lg" onclick={() => { unlockAudio(); onresume(); }} tip="Carries on with the game saved on this device">Resume {saved.solo ? 'solo game' : `on ${saved.players[saved.turn].name}'s turn`}</Button>{/if}
    <Button size={saved ? 'md' : 'lg'} variant={saved ? 'secondary' : 'primary'} disabled={short} onclick={() => { unlockAudio(); onstart($state.snapshot(names), $state.snapshot(setup)); }}>{short ? 'Add players' : saved ? 'New game' : 'Start game'}</Button>
  {/snippet}
</Screen>

<style>
  .setup { display: flex; flex-direction: column; gap: var(--s-3); }
  .solo { padding: var(--s-4); border-radius: var(--r-md); background: var(--surface); font-weight: 600; text-align: center; }
  .solo b { color: var(--c-gold); }
  .row > :global(.seg) { width: 150px; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: var(--s-3); padding: var(--s-2) var(--s-2) var(--s-2) var(--s-4); border-radius: var(--r-md); background: var(--surface); font-weight: 600; }
</style>
