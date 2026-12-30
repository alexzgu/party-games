<script lang="ts">
  import Avatar from '../../components/room/Avatar.svelte';
  import DeviceIcon from '../../components/room/DeviceIcon.svelte';
  import { roleById } from './bosses';
  import BossArt from './BossArt.svelte';
  import type { ArenaView } from './view';

  let {
    v,
    left,
    mePid = '',
    compact = false,
  }: {
    v: ArenaView;
    /** Live-interpolated ms remaining on the active boss callout. */
    left: number | null;
    mePid?: string;
    compact?: boolean;
  } = $props();

  const boss = $derived(v.boss);
  const hpPct = $derived(boss ? Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100)) : 0);
  const callLeft = $derived(left ?? v.callout?.left ?? 0);
  const callPct = $derived(v.callout && v.callout.total > 0 ? Math.max(0, Math.min(100, (callLeft / v.callout.total) * 100)) : 0);
  const callSecs = $derived((callLeft / 1000).toFixed(1));
  const feedItems = $derived(compact ? v.feed.slice(0, 2) : v.feed.slice(0, 4));
</script>

<div class="arena" class:compact>
  {#if boss}
    <section class="boss-card" aria-label="{boss.name} status">
      <div class="boss-head">
        <div class="boss-id">
          <span class="emoji" aria-hidden="true">{boss.emoji}</span>
          <div>
            <h2>{boss.name}</h2>
            {#if !compact}<small class="muted">{boss.title}</small>{/if}
          </div>
        </div>
        <span class="phase-pill" class:enraged={boss.phase === 3}>
          {boss.phase === 3 ? '🔥 Phase 3 · ENRAGED' : `Phase ${boss.phase} / 3`}
        </span>
      </div>

      <div class="hp-wrap" role="progressbar" aria-label="Boss HP" aria-valuenow={boss.hp} aria-valuemin={0} aria-valuemax={boss.maxHp}>
        <div class="hp-fill" class:enraged={boss.phase === 3} style:width="{hpPct}%"></div>
        <span class="notch n2" title="Phase 2 (65%)" aria-hidden="true"></span>
        <span class="notch n3" title="Phase 3 Enraged (30%)" aria-hidden="true"></span>
        <span class="hp-text">{boss.hp.toLocaleString()} / {boss.maxHp.toLocaleString()} HP</span>
      </div>

      <BossArt
        bossId={boss.id}
        phase={boss.phase}
        callout={v.callout?.kind ?? 'skirmish'}
        hitFlash={boss.hitFlash}
        defeated={v.outcome === 'victory'}
        {compact}
      />

      {#if v.callout}
        <div class="callout kind-{v.callout.kind}" role="status" aria-live="polite">
          <div class="call-row">
            <strong>{v.callout.label}</strong>
            <span class="call-time">{callSecs}s</span>
          </div>
          <p class="call-detail">{v.callout.detail}</p>
          <div class="call-bar" aria-hidden="true">
            <div class="call-fill" style:width="{callPct}%"></div>
          </div>

          {#if v.parry}
            <div class="parry" class:ready={v.parry.ready}>
              <span>
                {v.parry.ready
                  ? '🛡️ PARRY READY! Boss will be stunned!'
                  : `🛡️ Parry progress: ${v.parry.power} / ${v.parry.needed} (Tanks count 2×)`}
              </span>
              <div class="parry-bar" aria-hidden="true">
                <div style:width="{Math.min(100, (v.parry.power / Math.max(1, v.parry.needed)) * 100)}%"></div>
              </div>
            </div>
          {/if}
        </div>
      {/if}
    </section>
  {/if}

  {#if feedItems.length}
    <ul class="feed" aria-label="Combat log">
      {#each feedItems as ev (ev.id)}
        <li class="tone-{ev.tone}">{ev.text}</li>
      {/each}
    </ul>
  {/if}

  <section class="party" aria-label="Party status">
    <ul class="roster" class:compact>
      {#each v.players as p (p.pid)}
        {@const role = roleById(p.role)}
        {@const pct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100))}
        <li class:me={p.pid === mePid} class:downed={p.downed} class:shielded={p.shielded} class:away={!p.online}>
          <div class="prow">
            <Avatar name={p.name} color={p.color} size={compact ? 26 : 32} dim={p.downed || !p.online} />
            <span class="pname">
              {role.emoji} {p.name}<DeviceIcon pid={p.pid} />
            </span>
            <span class="pstat">
              {#if p.downed}
                <b class="down-tag">DOWN {p.revive}%</b>
              {:else}
                {#if p.shielded}<span class="sh-tag" aria-label="Shielded">🛡️</span>{/if}
                <span>{p.hp}/{p.maxHp}</span>
              {/if}
            </span>
          </div>
          <div class="php" aria-hidden="true">
            {#if p.downed}
              <div class="rev-fill" style:width="{p.revive}%"></div>
            {:else}
              <div class="hp-p" class:low={pct <= 35} style:width="{pct}%"></div>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  </section>
</div>

<style>
  .arena {
    display: grid;
    gap: var(--s-3);
    width: min(100%, 960px);
    margin: 0 auto;
  }
  .arena.compact {
    gap: var(--s-2);
  }
  .boss-card {
    display: grid;
    gap: var(--s-2);
    padding: var(--s-3) var(--s-4);
    border-radius: var(--r-lg);
    background: var(--surface);
    border: 2px solid var(--line-strong);
  }
  .compact .boss-card {
    padding: var(--s-2) var(--s-3);
  }
  .boss-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    flex-wrap: wrap;
  }
  .boss-id {
    display: flex;
    align-items: center;
    gap: var(--s-2);
    min-width: 0;
  }
  .boss-id .emoji { font-size: 1.6rem; line-height: 1; }
  .boss-id h2 { margin: 0; font-size: clamp(1.1rem, 3.2vw, 1.5rem); line-height: 1.1; }
  .phase-pill {
    padding: 4px 10px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1.5px solid var(--line-strong);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.85rem;
  }
  .phase-pill.enraged {
    background: color-mix(in srgb, var(--c-bad) 22%, var(--bg-sunk));
    border-color: var(--c-bad);
    color: var(--on-danger);
  }

  .hp-wrap {
    position: relative;
    height: 26px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1.5px solid var(--line-strong);
    overflow: hidden;
    display: grid;
    place-items: center;
  }
  .hp-fill {
    position: absolute;
    inset: 0 auto 0 0;
    background: linear-gradient(90deg, var(--c-bad), var(--accent));
    transition: width 180ms var(--ease-out);
  }
  .hp-fill.enraged {
    background: linear-gradient(90deg, var(--c-bad), var(--c-pass));
  }
  .notch {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--bg);
    opacity: 0.7;
  }
  .n2 { left: 65%; }
  .n3 { left: 30%; }
  .hp-text {
    position: relative;
    z-index: 1;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.85rem;
    color: var(--text);
    text-shadow: 0 1px 4px var(--shade);
  }

  .callout {
    display: grid;
    gap: 4px;
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    border: 2px solid var(--line-strong);
  }
  .callout.kind-charge {
    border-color: var(--c-bad);
    background: color-mix(in srgb, var(--c-bad) 16%, var(--bg-sunk));
  }
  .callout.kind-weakspot,
  .callout.kind-stunned {
    border-color: var(--c-good);
    background: color-mix(in srgb, var(--c-good) 16%, var(--bg-sunk));
  }
  .callout.kind-blast {
    border-color: var(--c-pass);
    background: color-mix(in srgb, var(--c-pass) 16%, var(--bg-sunk));
  }
  .callout.kind-recover {
    border-color: var(--c-dial);
    background: color-mix(in srgb, var(--c-dial) 16%, var(--bg-sunk));
  }
  .call-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--s-2);
  }
  .call-row strong {
    font-family: var(--font-display);
    font-weight: 900;
    font-size: clamp(1rem, 3.2vw, 1.3rem);
    letter-spacing: 0.03em;
  }
  .call-time {
    font-family: var(--font-display);
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: var(--text-dim);
  }
  .call-detail {
    margin: 0;
    color: var(--text-dim);
    font-size: 0.9rem;
    font-weight: 600;
  }
  .call-bar {
    height: 8px;
    border-radius: var(--r-pill);
    background: var(--overlay-strong);
    overflow: hidden;
  }
  .call-fill {
    height: 100%;
    background: var(--accent);
    transition: width 160ms linear;
  }
  .kind-charge .call-fill { background: var(--c-bad); }
  .kind-weakspot .call-fill, .kind-stunned .call-fill { background: var(--c-good); }
  .kind-blast .call-fill { background: var(--c-pass); }
  .kind-recover .call-fill { background: var(--c-dial); }

  .parry {
    display: grid;
    gap: 4px;
    margin-top: 4px;
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--text);
  }
  .parry.ready { color: var(--c-good); }
  .parry-bar {
    height: 6px;
    border-radius: var(--r-pill);
    background: var(--overlay-strong);
    overflow: hidden;
  }
  .parry-bar > div {
    height: 100%;
    background: var(--c-gold);
    transition: width 150ms var(--ease-out);
  }
  .parry.ready .parry-bar > div { background: var(--c-good); }

  .feed {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 4px;
  }
  .feed li {
    padding: 5px var(--s-3);
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
    font-size: 0.88rem;
    font-weight: 600;
    border-left: 3px solid var(--line-strong);
  }
  .feed .tone-good { border-left-color: var(--c-good); }
  .feed .tone-warn { border-left-color: var(--c-pass); }
  .feed .tone-bad { border-left-color: var(--c-bad); }
  .feed .tone-info { border-left-color: var(--accent); }

  .roster {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--s-2);
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 195px), 1fr));
  }
  .roster.compact {
    gap: 6px;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 145px), 1fr));
  }
  .roster li {
    display: grid;
    gap: 5px;
    padding: 7px 10px;
    border-radius: var(--r-md);
    background: var(--surface);
    border: 1.5px solid var(--line);
    min-width: 0;
  }
  .roster li.me { border-color: var(--accent); }
  .roster li.shielded { border-color: var(--c-gold); }
  .roster li.downed {
    border-color: var(--c-bad);
    background: color-mix(in srgb, var(--c-bad) 12%, var(--surface));
  }
  .roster li.away { opacity: 0.65; }
  .prow {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .pname {
    flex: 1;
    min-width: 0;
    font-weight: 700;
    font-size: 0.88rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pstat {
    flex: none;
    font-size: 0.8rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: var(--text-dim);
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .down-tag { color: var(--bad-ink); }
  .php {
    height: 6px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    overflow: hidden;
  }
  .hp-p {
    height: 100%;
    background: var(--c-good);
    transition: width 160ms var(--ease-out);
  }
  .hp-p.low { background: var(--c-bad); }
  .rev-fill {
    height: 100%;
    background: var(--c-pass);
    transition: width 160ms var(--ease-out);
  }
</style>
