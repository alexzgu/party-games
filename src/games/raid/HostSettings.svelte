<script lang="ts">
  import Screen from '../../components/Screen.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import { botLevel, type BotLevel } from '../../lib/room/botLevel.svelte';
  import { BOSSES } from './bosses';
  import { host } from './host.svelte';
  import type { BossPick, Difficulty } from './state';
  import { loadSettings } from './store';

  let { onback }: { onback: () => void } = $props();

  const initial = host.game?.settings ?? loadSettings();
  let boss = $state<BossPick>(initial.boss);
  let difficulty = $state<Difficulty>(initial.difficulty);

  function save() {
    host.settings({ boss, difficulty });
  }

  const DIFF_OPTIONS: { value: Difficulty; label: string; tip: string }[] = [
    { value: 'normal', label: 'Normal', tip: 'Standard boss HP and forgiving callout timings' },
    { value: 'heroic', label: 'Heroic', tip: '25% tougher boss, harder hits, faster callouts' },
  ];

  const BOT_OPTIONS: { value: BotLevel; label: string; tip: string }[] = [
    { value: 'easy', label: 'Easy', tip: 'Bots react slowly and sometimes miss Shield callouts' },
    { value: 'hard', label: 'Hard', tip: 'Bots parry, revive and burst weak spots accurately' },
  ];

  const BOSS_CHOICES: { id: BossPick; emoji: string; name: string; sub: string; tip: string }[] = [
    { id: 'random', emoji: '🎲', name: 'Random Boss', sub: 'Surprise encounter each raid', tip: 'Picks Ember Wyrm, Glitch Kraken or Clockwork Titan at random' },
    ...BOSSES.map((b) => ({
      id: b.id as BossPick,
      emoji: b.emoji,
      name: b.name,
      sub: `${b.title} · ${b.blurb}`,
      tip: `Face ${b.name} (${b.title})`,
    })),
  ];
</script>

<Screen title="Raid settings" {onback}>
  <section class="group">
    <h3>Boss</h3>
    <div class="bosses" role="radiogroup" aria-label="Choose a boss">
      {#each BOSS_CHOICES as b (b.id)}
        <button
          type="button"
          role="radio"
          aria-checked={boss === b.id}
          class="bcard"
          class:on={boss === b.id}
          data-tip={b.tip}
          onclick={() => {
            boss = b.id;
            save();
          }}
        >
          <span class="em" aria-hidden="true">{b.emoji}</span>
          <span class="txt">
            <strong>{b.name}</strong>
            <small>{b.sub}</small>
          </span>
        </button>
      {/each}
    </div>
  </section>

  <section class="group">
    <h3>Difficulty</h3>
    <Segmented label="Raid difficulty" options={DIFF_OPTIONS} bind:value={difficulty} onchange={save} />
  </section>

  <section class="group">
    <h3>Bot skill</h3>
    <Segmented
      label="How well bots play"
      options={BOT_OPTIONS}
      bind:value={() => botLevel.now, (l) => botLevel.set(l)}
    />
  </section>
</Screen>

<style>
  .group { display: grid; gap: var(--s-2); }
  h3 {
    margin: 0;
    color: var(--text-dim);
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-family: var(--font-body);
    font-weight: 700;
  }
  .bosses { display: grid; gap: var(--s-2); }
  .bcard {
    display: flex;
    align-items: center;
    gap: var(--s-3);
    text-align: left;
    min-height: 60px;
    padding: var(--s-3);
    border-radius: var(--r-md);
    background: var(--surface);
    border: 2px solid var(--line);
    color: var(--text);
    cursor: pointer;
  }
  .bcard.on {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, var(--surface));
  }
  .em { font-size: 1.7rem; flex: none; }
  .txt { display: grid; gap: 2px; min-width: 0; }
  .txt strong { font-family: var(--font-display); font-size: 1.05rem; }
  .txt small { color: var(--text-dim); font-size: 0.86rem; line-height: 1.3; }
</style>
