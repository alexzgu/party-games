<script lang="ts">
  import { haptic } from '../../lib/haptics';
  import { sfx, unlockAudio } from '../../lib/sound';
  import type { ClaimChoice } from './logic';
  import Tile from './Tile.svelte';
  import { kindOf, rankOf, tileHanzi, tileName, type TileId } from './tiles';
  import type { View } from './view';

  let {
    v,
    left,
    onclaim,
  }: {
    v: View;
    left: number | null;
    onclaim: (choice: ClaimChoice) => void;
  } = $props();

  let sentAt = $state<number | null>(null);

  $effect(() => {
    void v.at;
    sentAt = null;
  });

  // Safety fallback if a claim message was dropped or refused without advancing v.at.
  $effect(() => {
    if (sentAt === null) return;
    const t = setTimeout(() => {
      sentAt = null;
    }, 1500);
    return () => clearTimeout(t);
  });

  const sent = $derived(sentAt === v.at);
  const locked = $derived(v.paused || sent);
  const pending = $derived(v.pending);
  const fromName = $derived(pending ? (v.seats[pending.from]?.name ?? 'Player') : '');
  const frac = $derived(
    left !== null && v.total && v.total > 0 ? Math.max(0, Math.min(100, (left / v.total) * 100)) : 0,
  );

  function chowLabel(pair: [TileId, TileId], discardTile: TileId): string {
    const ranks = [rankOf(kindOf(pair[0])), rankOf(kindOf(pair[1])), rankOf(kindOf(discardTile))].sort(
      (a, b) => a - b,
    );
    return ranks.join('-');
  }

  function pick(choice: ClaimChoice) {
    if (locked) return;
    sentAt = v.at;
    unlockAudio();
    if (choice === 'pass') sfx.tick();
    else sfx.tap();
    haptic.light();
    onclaim(choice);
  }
</script>

{#if v.phase === 'claim' && pending}
  <section class="claim-bar" aria-label="Claim options">
    {#if v.claimOptions && v.myClaim === null}
      <div class="claim-top">
        <Tile tile={pending.tile} size="md" fresh={true} labeled={v.settings.labels} />
        <div class="claim-meta">
          <strong>
            {sent ? 'Sent…' : pending.robKong ? 'Rob the Kong?' : 'Claim this tile?'}
          </strong>
          <span>
            {fromName} {pending.robKong ? 'added' : 'discarded'}
            <b>{tileName(kindOf(pending.tile))} ({tileHanzi(kindOf(pending.tile))})</b>
          </span>
        </div>
      </div>

      <div class="bar-track" aria-hidden="true">
        <span class="bar-fill" style:width="{frac}%"></span>
      </div>

      <div class="claim-acts">
        {#if v.claimOptions.win}
          <button
            type="button"
            class="cbtn win"
            disabled={locked}
            data-no-hold=""
            data-tip="Call Mahjong (食糊) and win the hand with this tile"
            onclick={() => pick('win')}
          >
            🀄 Mahjong! {#if v.claimOptions.winFan !== undefined}<span>+{v.claimOptions.winFan} Fan</span>{/if}
          </button>
        {/if}

        {#if v.claimOptions.kong}
          <button
            type="button"
            class="cbtn kong"
            disabled={locked}
            data-no-hold=""
            data-tip="Call Kong (槓) to meld 4 matching tiles and draw a bonus tile"
            onclick={() => pick('kong')}
          >
            槓 Kong
          </button>
        {/if}

        {#if v.claimOptions.pong}
          <button
            type="button"
            class="cbtn pong"
            disabled={locked}
            data-no-hold=""
            data-tip="Call Pong (碰) to meld 3 identical tiles"
            onclick={() => pick('pong')}
          >
            碰 Pong
          </button>
        {/if}

        {#each v.claimOptions.chows as pair, i (`chow-${i}`)}
          {@const seq = chowLabel(pair, pending.tile)}
          <button
            type="button"
            class="cbtn chow"
            disabled={locked}
            data-no-hold=""
            data-tip="Call Chow (上) to complete the {seq} sequence"
            onclick={() => pick({ t: 'chow', pair })}
          >
            上 Chow {seq}
          </button>
        {/each}

        <button
          type="button"
          class="cbtn pass"
          disabled={locked}
          data-no-hold=""
          data-tip="Pass on claiming this tile"
          onclick={() => pick('pass')}
        >
          Pass
        </button>
      </div>
    {:else if v.claimOptions && v.myClaim !== null}
      <div class="waiting-note" role="status">
        <span>✓ Choice sent — waiting for other players…</span>
      </div>
    {:else}
      <div class="waiting-note" role="status">
        <span>
          Checking claims on <b>{tileName(kindOf(pending.tile))}</b> from {fromName}…
        </span>
      </div>
    {/if}
  </section>
{/if}

<style>
  .claim-bar {
    display: grid;
    gap: var(--s-2);
    padding: var(--s-3);
    border-radius: var(--r-lg);
    background: color-mix(in srgb, var(--c-gold) 12%, var(--surface));
    border: 2px solid color-mix(in srgb, var(--c-gold) 65%, var(--line));
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.25);
    min-width: 0;
  }

  .claim-top {
    display: flex;
    align-items: center;
    gap: var(--s-3);
    min-width: 0;
  }
  .claim-meta {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .claim-meta strong {
    font-family: var(--font-display);
    font-size: 1.08rem;
  }
  .claim-meta span {
    font-size: 0.88rem;
    color: var(--text-dim);
  }
  .claim-meta b { color: var(--text); }

  .bar-track {
    height: 6px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    overflow: hidden;
  }
  .bar-fill {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, var(--c-mahjong), var(--c-gold));
    transition: width 100ms linear;
  }

  .claim-acts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s-2);
  }
  .cbtn {
    flex: 1 1 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: var(--tap);
    padding: 0 var(--s-4);
    border-radius: var(--r-pill);
    border: 2px solid var(--line-strong);
    background: var(--surface-hi);
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 1rem;
    cursor: pointer;
    touch-action: manipulation;
  }
  .cbtn:active:not(:disabled) { transform: scale(0.96); }
  .cbtn:disabled { opacity: 0.5; cursor: not-allowed; }
  .cbtn.win {
    background: linear-gradient(135deg, var(--c-gold), var(--c-mahjong));
    border-color: var(--c-gold);
    color: #120d24;
  }
  .cbtn.win span {
    padding: 2px 7px;
    border-radius: var(--r-pill);
    background: rgb(18 13 36 / 0.2);
    font-size: 0.84rem;
  }
  .cbtn.kong, .cbtn.pong {
    background: color-mix(in srgb, var(--c-mahjong) 24%, var(--surface));
    border-color: var(--c-mahjong);
  }
  .cbtn.chow {
    background: color-mix(in srgb, var(--c-gold) 18%, var(--surface));
    border-color: color-mix(in srgb, var(--c-gold) 65%, var(--line));
  }
  .cbtn.pass {
    background: var(--bg-sunk);
    color: var(--text-dim);
  }

  .waiting-note {
    text-align: center;
    font-size: 0.92rem;
    font-weight: 600;
    color: var(--text-dim);
    padding: var(--s-1) 0;
  }
  .waiting-note b { color: var(--text); }
</style>
