<script lang="ts">
  import Button from '../../components/Button.svelte';
  import Confetti from '../../components/room/Confetti.svelte';
  import Avatar from '../../components/room/Avatar.svelte';
  import { roleById } from './bosses';
  import BossArt from './BossArt.svelte';
  import type { ArenaView } from './view';

  let {
    v,
    mePid = '',
    onagain,
    onclose,
  }: {
    v: ArenaView;
    mePid?: string;
    onagain?: () => void;
    onclose?: () => void;
  } = $props();

  const victory = $derived(v.outcome === 'victory');
  const boss = $derived(v.boss);
  const mins = $derived(Math.floor(v.durationSecs / 60));
  const secs = $derived(String(v.durationSecs % 60).padStart(2, '0'));
</script>

{#if victory}
  <Confetti colors={['var(--c-raid)', 'var(--c-gold)', 'var(--c-good)', 'var(--c-snark)', 'var(--c-gibberish)']} />
{/if}

<div class="summary pop-in">
  <section class="banner" class:victory class:defeat={!victory}>
    {#if boss}
      <BossArt bossId={boss.id} phase={boss.phase} defeated={victory} compact />
    {/if}
    <h2>{victory ? `🏆 ${boss?.name ?? 'Boss'} Defeated!` : `💀 ${boss?.name ?? 'Boss'} Won`}</h2>
    <p class="muted">
      {v.settings.difficulty === 'heroic' ? 'Heroic' : 'Normal'} · {mins}:{secs}
      {#if !victory && boss} · {Math.ceil((boss.hp / Math.max(1, boss.maxHp)) * 100)}% boss HP left{/if}
    </p>
  </section>

  {#if v.awards.length}
    <section class="mvps" aria-label="MVP Awards">
      {#each v.awards as a (a.id)}
        <div class="mvp">
          <span class="badge" aria-hidden="true">{a.emoji}</span>
          <span class="title">{a.title}</span>
          <strong>{a.name}</strong>
          <small class="muted">{a.detail}</small>
        </div>
      {/each}
    </section>
  {/if}

  <ul class="board" aria-label="Party stats">
    {#each v.players as p (p.pid)}
      {@const role = roleById(p.role)}
      <li class:me={p.pid === mePid}>
        <Avatar name={p.name} color={p.color} size={34} />
        <div class="who">
          <strong>{role.emoji} {p.name}</strong>
          <small class="muted">
            ⚔️ {p.damageDealt} · 🛡️ {p.damageBlocked}{p.parries ? ` (${p.parries}p)` : ''} · 💚 {p.healingDone}{p.revives ? ` (${p.revives}r)` : ''}
          </small>
        </div>
        <b class="pts">{p.score.toLocaleString()}</b>
      </li>
    {/each}
  </ul>

  {#if onagain || onclose}
    <div class="acts">
      {#if onagain}
        <Button size="lg" onclick={onagain} tip="Returns to the lobby with the same party to fight again">Play again</Button>
      {/if}
      {#if onclose}
        <Button variant="secondary" onclick={onclose} tip="Closes the room and sends every phone back">Close room</Button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .summary {
    display: grid;
    gap: var(--s-4);
    width: min(100%, 720px);
    margin: 0 auto;
    padding: var(--s-2) 0 var(--s-4);
  }
  .banner {
    display: grid;
    gap: var(--s-2);
    text-align: center;
    padding: var(--s-4);
    border-radius: var(--r-lg);
    background: var(--surface);
    border: 2px solid var(--line-strong);
  }
  .banner.victory {
    border-color: var(--c-good);
    background: color-mix(in srgb, var(--c-good) 14%, var(--surface));
  }
  .banner.defeat {
    border-color: var(--c-bad);
    background: color-mix(in srgb, var(--c-bad) 14%, var(--surface));
  }
  .banner h2 { margin: 0; font-size: clamp(1.4rem, 5vw, 2rem); }
  .banner p { margin: 0; }

  .mvps {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: var(--s-2);
  }
  .mvp {
    display: grid;
    gap: 2px;
    justify-items: center;
    text-align: center;
    padding: var(--s-3);
    border-radius: var(--r-md);
    background: var(--surface);
    border: 1.5px solid color-mix(in srgb, var(--c-gold) 45%, var(--line));
  }
  .mvp .badge { font-size: 1.5rem; }
  .mvp .title {
    font-size: 0.8rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-weight: 800;
    color: var(--c-gold);
  }
  .mvp strong { font-family: var(--font-display); font-size: 1.05rem; }

  .board {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--s-2);
  }
  .board li {
    display: flex;
    align-items: center;
    gap: var(--s-3);
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: var(--surface);
    border: 1.5px solid var(--line);
  }
  .board li.me { border-color: var(--accent); }
  .who { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .who strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .who small { font-size: 0.82rem; }
  .pts { font-family: var(--font-display); font-size: 1.15rem; color: var(--accent); }

  .acts { display: grid; gap: var(--s-2); }
</style>
