<script lang="ts">
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import Face from '../../components/Face.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Screen from '../../components/Screen.svelte';
  import HostTools from '../../components/room/HostTools.svelte';
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import Moments from '../../components/room/Moments.svelte';
  import PausedCard from '../../components/room/PausedCard.svelte';
  import SeatWait from '../../components/room/SeatWait.svelte';
  import { stepAside } from '../../lib/fizz/fizz.svelte';
  import { haptic } from '../../lib/haptics';
  import { cleanCode } from '../../lib/room/code';
  import type { Hosted } from '../../lib/room/hosted';
  import { back, route } from '../../lib/router.svelte';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import Arena from './Arena.svelte';
  import { roleById, ROLES } from './bosses';
  import { hostCmd, phone, sendCheer, sendHeal, sendRole, sendShield, sendStrike } from './player.svelte';
  import Rules from './Rules.svelte';
  import {
    CHEER_CD_MS,
    HEAL_CD_MS,
    MIN_PLAYERS,
    NAME_MAX,
    SHIELD_CD_MS,
    STRIKE_CD_MS,
    type Role,
  } from './state';
  import Summary from './Summary.svelte';
  import type { PhoneView } from './view';

  /** On the device that opened the room: the host's buttons take the place of the phone leader's. */
  let { hosted }: { hosted?: Hosted } = $props();

  const routeCode = $derived(cleanCode(route.params.get('code') ?? ''));
  const v = $derived<PhoneView | null>(phone.view);
  const pid = $derived(phone.me?.pid ?? '');
  const you = $derived(v?.you ?? null);
  const isLeader = $derived(!!v && !v.spectator && v.hostPid === pid);

  let now = $state(Date.now());
  let viewAt = $state(Date.now());
  let leaving = $state(false);
  let strikePulse = $state(0);

  $effect(() => {
    const requested = routeCode;
    untrack(() => {
      if (requested && phone.me?.code !== requested) phone.leave();
      if (phone.link === 'idle' && phone.me?.code && phone.me.joined && (!requested || requested === phone.me.code)) {
        phone.rejoin();
      }
    });
  });

  $effect(() => {
    const interval = setInterval(() => {
      now = Date.now();
    }, 100);
    return () => clearInterval(interval);
  });

  $effect(() => {
    void v;
    untrack(() => {
      viewAt = Date.now();
      if (v?.phase !== 'battle' || v?.paused) phone.batcher.clear();
    });
  });

  $effect(() => () => phone.batcher.clear());

  const awake = $derived(['live', 'joining', 'lost'].includes(phone.link));
  $effect(() => {
    if (awake) return holdAwake();
  });

  // Step Fizzwick aside during active combat so action buttons are never covered.
  const inCombat = $derived(!!v && v.phase === 'battle' && !v.paused && !v.spectator);
  $effect(() => {
    if (inCombat) return stepAside();
  });

  // Haptic alert on urgent boss callouts (Charge / Weak Spot / Stunned / Recover).
  let lastCallId = 0;
  $effect(() => {
    const id = v?.callout?.id ?? 0;
    const kind = v?.callout?.kind;
    if (!id || id === lastCallId) return;
    lastCallId = id;
    if (!v?.spectator && (kind === 'charge' || kind === 'weakspot' || kind === 'stunned' || kind === 'recover')) {
      haptic.light();
    }
  });

  const elapsed = $derived(v?.paused ? 0 : Math.max(0, now - viewAt));
  const callLeft = $derived(v ? phone.left(now) : null);
  const strikeCd = $derived(you ? Math.max(0, you.strikeCd - elapsed) : 0);
  const shieldCd = $derived(you ? Math.max(0, you.shieldCd - elapsed) : 0);
  const healCd = $derived(you ? Math.max(0, you.healCd - elapsed) : 0);
  const cheerCd = $derived(you ? Math.max(0, you.cheerCd - elapsed) : 0);

  const strikeReady = $derived(!!you && !you.downed && strikeCd <= 0);
  const shieldReady = $derived(!!you && !you.downed && shieldCd <= 0);
  const healReady = $derived(!!you && !you.downed && healCd <= 0);
  const cheerReady = $derived(!!you && you.downed && cheerCd <= 0);

  const exposed = $derived(v?.callout?.kind === 'weakspot' || v?.callout?.kind === 'stunned');
  const charging = $derived(v?.callout?.kind === 'charge');
  const healUrgent = $derived(!!v && (v.anyDowned || v.callout?.kind === 'recover'));
  const myRole = $derived(you ? roleById(you.role) : null);

  function tapStrike() {
    if (!v || !you || !strikeReady || v.paused || v.spectator) return;
    unlockAudio();
    sfx.tap();
    haptic.light();
    strikePulse++;
    sendStrike();
  }

  function tapShield() {
    if (!v || !you || !shieldReady || v.paused || v.spectator) return;
    unlockAudio();
    sfx.count();
    haptic.light();
    sendShield();
  }

  function tapHeal() {
    if (!v || !you || !healReady || v.paused || v.spectator) return;
    unlockAudio();
    sfx.correct();
    haptic.light();
    sendHeal();
  }

  function tapCheer() {
    if (!v || !you || !cheerReady || v.paused || v.spectator) return;
    unlockAudio();
    sfx.warn();
    haptic.light();
    sendCheer();
  }

  function pickRole(role: Role) {
    unlockAudio();
    sfx.tick();
    sendRole(role);
  }

  const mine = $derived.by(() => {
    if (!v || !you || v.spectator || v.phase !== 'battle') return null;
    return {
      seat: `${v.code}/${pid}`,
      step: `${v.callout?.id ?? 0}:${v.callout?.kind ?? ''}`,
      need: charging && !you.shielded,
      done: charging && you.shielded,
      score: 0,
    };
  });
</script>

<Moments {mine} said="Shielded!" />
<SeatWait link={phone} />

{#if !v || phone.stopped}
  {#key routeCode}
    <JoinRoom
      game="raid"
      {phone}
      nameMax={NAME_MAX}
      rules={Rules}
      code={routeCode || phone.me?.code || ''}
      fixed={false}
      allowSpectate={true}
    />
  {/key}
{:else}
  <Screen
    title={gameName('raid')}
    onback={() => (hosted ? hosted.back() : (leaving = true))}
  >
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}

    {#if hosted}
      {@render hosted.tools()}
    {:else if isLeader && v.phase === 'battle'}
      <div class="leader-row">
        <HostTools folds onresume={v.paused ? () => hostCmd('pause') : undefined}>
          <Button
            size="sm"
            variant="secondary"
            onclick={() => hostCmd('pause')}
            tip={v.paused ? 'Resumes the raid on every phone' : 'Pauses the raid on every phone'}
          >
            {v.paused ? 'Resume' : 'Pause'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onclick={() => hostCmd('skip')}
            tip="Advances the current boss callout immediately"
          >
            Next
          </Button>
        </HostTools>
      </div>
    {/if}

    <div class="play" inert={v.paused}>
      {#if phone.link !== 'live'}
        <p class="lost" role="status">{phone.trouble || 'Reconnecting… stay on this screen'}</p>
      {/if}

      <div class="me-bar">
        <p>
          {#if v.spectator}
            <b>👀 Spectating</b> · Room {v.code}
          {:else if you && myRole}
            <b><Face name={you.name} />{you.name}</b> · {myRole.emoji} {myRole.name}
          {/if}
        </p>
        {#if you && v.phase === 'battle'}
          <span class="my-hp" class:down={you.downed}>
            {you.downed ? `DOWN (${you.revive}%)` : `HP ${you.hp}/${you.maxHp}`}
          </span>
        {/if}
      </div>

      {#if v.phase === 'lobby'}
        <section class="lobby-phone">
          <h2>{v.spectator ? 'Watching the Raid Lobby' : 'Pick your role'}</h2>
          {#if !v.spectator && you}
            <div class="role-grid" role="group" aria-label="Choose your raid role">
              {#each ROLES as r (r.id)}
                <button
                  type="button"
                  class="role-card"
                  class:on={you.role === r.id}
                  aria-pressed={you.role === r.id}
                  data-tip={r.tip}
                  onclick={() => pickRole(r.id)}
                >
                  <span class="rem" aria-hidden="true">{r.emoji}</span>
                  <span class="rtxt">
                    <strong>{r.name}</strong>
                    <small>{r.short}</small>
                  </span>
                </button>
              {/each}
            </div>
          {:else}
            <p class="muted">You’ll see the full Boss Arena live when the raid begins.</p>
          {/if}

          <LobbySeats players={v.players} />

          {#if isLeader && !hosted && v.canStart && v.players.length >= MIN_PLAYERS}
            <Button size="lg" onclick={() => hostCmd('start')} tip="Starts the boss battle for everyone in the room">
              Start Raid
            </Button>
          {/if}
        </section>

      {:else if v.phase === 'battle'}
        <Arena {v} left={callLeft} mePid={v.spectator ? '' : pid} compact={!v.spectator} />

        {#if !v.spectator && you}
          <section class="pad" aria-label="Combat actions">
            {#if you.downed}
              <button
                type="button"
                class="act rescue"
                disabled={!cheerReady}
                data-no-hold
                data-tip="Calls for teammates to revive you and speeds up your rescue bar"
                onclick={tapCheer}
              >
                <span class="a-ico" aria-hidden="true">📣</span>
                <span class="a-lbl">
                  <strong>{cheerReady ? 'CALL FOR RESCUE!' : `Rescuing… ${(cheerCd / 1000).toFixed(1)}s`}</strong>
                  <small>Revive bar {you.revive}% — teammates tap 💚 Revive!</small>
                </span>
                {#if cheerCd > 0}
                  <span class="cd-bar" style:width="{Math.min(100, (cheerCd / CHEER_CD_MS) * 100)}%" aria-hidden="true"></span>
                {/if}
              </button>
            {:else}
              <div class="act-grid">
                <button
                  type="button"
                  class="act strike"
                  class:glow={exposed}
                  class:pulse={strikePulse % 2 === 1}
                  data-no-hold
                  data-tip="Attack the boss; rapid taps batch together cleanly and deal huge damage during Weak Spot or Stunned windows"
                  onclick={tapStrike}
                >
                  <span class="a-ico" aria-hidden="true">⚔️</span>
                  <strong>Strike</strong>
                  <small>
                    {#if exposed}
                      {myRole?.weakSpotMult}× BURST!
                    {:else if !strikeReady}
                      {(strikeCd / 1000).toFixed(1)}s
                    {:else}
                      {myRole?.strikeDmg} dmg
                    {/if}
                  </small>
                  {#if strikeCd > 0}
                    <span class="cd-bar" style:width="{Math.min(100, (strikeCd / STRIKE_CD_MS) * 100)}%" aria-hidden="true"></span>
                  {/if}
                </button>

                <button
                  type="button"
                  class="act shield"
                  class:glow={charging && !you.shielded}
                  class:active={you.shielded}
                  disabled={!shieldReady}
                  data-no-hold
                  data-tip="Blocks incoming damage and contributes to Parrying & Stunning the boss during Charge Attacks"
                  onclick={tapShield}
                >
                  <span class="a-ico" aria-hidden="true">🛡️</span>
                  <strong>{you.shielded ? 'Shielded' : 'Shield'}</strong>
                  <small>
                    {#if shieldCd > 0}
                      {(shieldCd / 1000).toFixed(1)}s
                    {:else if charging}
                      {you.role === 'tank' ? '2× PARRY!' : 'PARRY!'}
                    {:else}
                      {Math.round((myRole?.shieldMitigation ?? 0.6) * 100)}% block
                    {/if}
                  </small>
                  {#if shieldCd > 0}
                    <span class="cd-bar" style:width="{Math.min(100, (shieldCd / SHIELD_CD_MS) * 100)}%" aria-hidden="true"></span>
                  {/if}
                </button>

                <button
                  type="button"
                  class="act heal"
                  class:glow={healUrgent && healReady}
                  disabled={!healReady}
                  data-no-hold
                  data-tip="Heals the party, or revives a downed teammate (Medics revive in one tap)"
                  onclick={tapHeal}
                >
                  <span class="a-ico" aria-hidden="true">💚</span>
                  <strong>{v.anyDowned ? 'Revive' : 'Heal'}</strong>
                  <small>
                    {#if healCd > 0}
                      {(healCd / 1000).toFixed(1)}s
                    {:else if v.anyDowned}
                      {you.role === 'medic' ? 'INSTANT!' : '+50% rescue'}
                    {:else}
                      +{myRole?.partyHeal} party
                    {/if}
                  </small>
                  {#if healCd > 0}
                    <span class="cd-bar" style:width="{Math.min(100, (healCd / HEAL_CD_MS) * 100)}%" aria-hidden="true"></span>
                  {/if}
                </button>
              </div>
            {/if}
          </section>
        {/if}

      {:else if v.phase === 'over'}
        <Summary
          {v}
          mePid={v.spectator ? '' : pid}
          onagain={isLeader && !hosted ? () => hostCmd('rematch') : undefined}
        />
      {/if}
    </div>

    {#if !hosted}
      <Button
        variant="ghost"
        onclick={() => (leaving = true)}
        tip="Leaves this raid after asking; the same room code lets you back in"
      >
        Leave room
      </Button>
    {/if}

    {#if v.paused}
      <PausedCard
        onresume={hosted ? hosted.resume : isLeader ? () => hostCmd('pause') : undefined}
      />
    {/if}
  </Screen>
{/if}

{#if leaving}
  <Popup title="Leave the raid?" onclose={() => (leaving = false)}>
    <p>You can rejoin with the same room code at any time.</p>
    <div class="pop-acts">
      <Button
        variant="danger"
        onclick={() => {
          leaving = false;
          phone.leave();
          back('/raid');
        }}
        tip="Leaves the room now"
      >
        Leave
      </Button>
      <Button variant="secondary" onclick={() => (leaving = false)} tip="Stay in the raid">
        Stay
      </Button>
    </div>
  </Popup>
{/if}

<style>
  .play { display: grid; gap: var(--s-3); padding-bottom: var(--s-3); }
  .lost {
    margin: 0;
    padding: var(--s-2) var(--s-3);
    text-align: center;
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--c-pass) 18%, var(--surface));
    font-weight: 700;
  }
  .me-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    color: var(--text-dim);
  }
  .me-bar p { margin: 0; overflow-wrap: anywhere; }
  .me-bar b { color: var(--accent); font-family: var(--font-display); }
  .my-hp {
    padding: 3px 10px;
    border-radius: var(--r-pill);
    background: var(--surface);
    border: 1px solid var(--line-strong);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.85rem;
    color: var(--c-good);
  }
  .my-hp.down { color: var(--bad-ink); border-color: var(--c-bad); }
  .leader-row { display: flex; flex-wrap: wrap; gap: var(--s-2); }

  .lobby-phone { display: grid; gap: var(--s-3); }
  .lobby-phone h2 { margin: 0; }
  .role-grid { display: grid; gap: var(--s-2); }
  .role-card {
    display: flex;
    align-items: center;
    gap: var(--s-3);
    min-height: 62px;
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    border: 2px solid var(--line);
    background: var(--surface);
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }
  .role-card.on {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 16%, var(--surface));
  }
  .rem { font-size: 1.65rem; flex: none; }
  .rtxt { display: grid; gap: 2px; min-width: 0; }
  .rtxt strong { font-family: var(--font-display); font-size: 1.05rem; }
  .rtxt small { color: var(--text-dim); font-size: 0.86rem; }

  .pad {
    position: sticky;
    bottom: calc(var(--safe-bottom) + var(--s-2));
    z-index: 5;
  }
  .act-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--s-2);
  }
  .act {
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: 78px;
    padding: var(--s-2) var(--s-1);
    border-radius: var(--r-md);
    border: 2px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-display);
    cursor: pointer;
    touch-action: manipulation;
    user-select: none;
    transition: transform var(--dur-fast) var(--ease-out), border-color var(--dur-fast) ease;
  }
  .act:active:not(:disabled) { transform: scale(0.95); }
  .act:disabled { opacity: 0.55; cursor: not-allowed; }
  .a-ico { font-size: 1.45rem; line-height: 1; }
  .act strong { font-size: 1rem; line-height: 1.1; }
  .act small { font-family: var(--font-body); font-size: 0.8rem; font-weight: 700; color: var(--text-dim); }

  .act.strike {
    border-color: color-mix(in srgb, var(--c-raid) 60%, var(--line));
    background: color-mix(in srgb, var(--c-raid) 14%, var(--surface));
  }
  .act.shield {
    border-color: color-mix(in srgb, var(--c-gold) 60%, var(--line));
    background: color-mix(in srgb, var(--c-gold) 12%, var(--surface));
  }
  .act.shield.active {
    border-color: var(--c-gold);
    background: color-mix(in srgb, var(--c-gold) 26%, var(--surface));
  }
  .act.heal {
    border-color: color-mix(in srgb, var(--c-good) 60%, var(--line));
    background: color-mix(in srgb, var(--c-good) 12%, var(--surface));
  }
  .act.glow {
    border-width: 3px;
    box-shadow: 0 0 18px color-mix(in srgb, var(--accent) calc(45% * var(--glow)), transparent);
  }
  .act.strike.glow { border-color: var(--c-good); box-shadow: 0 0 18px color-mix(in srgb, var(--c-good) calc(50% * var(--glow)), transparent); }
  .act.shield.glow { border-color: var(--c-bad); box-shadow: 0 0 18px color-mix(in srgb, var(--c-bad) calc(50% * var(--glow)), transparent); }
  .act.heal.glow { border-color: var(--c-good); box-shadow: 0 0 18px color-mix(in srgb, var(--c-good) calc(50% * var(--glow)), transparent); }

  .act.rescue {
    width: 100%;
    flex-direction: row;
    gap: var(--s-3);
    min-height: 72px;
    padding: var(--s-3);
    border-color: var(--c-pass);
    background: color-mix(in srgb, var(--c-pass) 18%, var(--surface));
  }
  .a-lbl { display: grid; text-align: left; }

  .cd-bar {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 4px;
    background: var(--accent);
    opacity: 0.85;
    pointer-events: none;
  }

  .pop-acts { display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-3); }
</style>
