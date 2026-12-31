<script lang="ts">
  import type { Component, Snippet } from 'svelte';
  import { gameName, type GameId } from '../../app.config';
  import Button from '../Button.svelte';
  import HowTo from '../HowTo.svelte';
  import Popup from '../Popup.svelte';
  import type { Hosted } from '../../lib/room/hosted';
  import type { HostLink, HostStatus } from '../../lib/room/host-link.svelte';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { crown } from '../../lib/room/passing.svelte';
  import { back } from '../../lib/router.svelte';
  import Connection from './Connection.svelte';
  import HostTools from './HostTools.svelte';
  import NewPhone from './NewPhone.svelte';
  import PausedCard from './PausedCard.svelte';
  import SeatAsk from './SeatAsk.svelte';
  import SwitchGame from './SwitchGame.svelte';

  export interface ShellPlayer {
    pid: string;
    name: string;
  }

  export interface ShellSession {
    readonly link: HostLink;
    readonly status: HostStatus;
    readonly trouble: string;
    readonly saveFailed?: boolean;
    readonly localPid?: string | null;
    readonly seat?: { readonly pid: string; leave(): void } | null;
    close?(): void;
    end?(): void;
    kick(pid: string): void;
    leaveLocal?(): void;
    passOn?(): void;
    rebroker(): void;
  }

  export interface ShellCopy {
    closeBody?: string;
    keepLabel?: string;
    leaveSeatBody?: string;
    playersBody?: string;
    kickBody?: string;
  }

  export interface ShellActions {
    askKick: (pid: string) => void;
    askClose: () => void;
    openConnection: () => void;
  }

  export type HostedPhoneProps = Hosted;

  let {
    game,
    session,
    code,
    playing,
    paused = false,
    canControl = true,
    players = [],
    kickable,
    recoverable,
    demo = false,
    folds = true,
    showCodeChip = true,
    backTo,
    copy,
    onback,
    onpause,
    onskip,
    skipLabel = 'Next',
    skipTip = 'Moves on to the next step immediately',
    onrebroker,
    onspace,
    usePhone = false,
    rules: Rules,
    children,
    phone,
    header,
    tools,
    phoneTools,
    overlays,
  }: {
    game: GameId;
    session: ShellSession;
    code: string;
    playing: boolean;
    paused?: boolean;
    canControl?: boolean;
    players?: readonly ShellPlayer[];
    kickable?: readonly ShellPlayer[];
    recoverable?: readonly ShellPlayer[];
    demo?: boolean;
    folds?: boolean;
    showCodeChip?: boolean;
    backTo?: string;
    copy?: ShellCopy;
    onback?: () => void;
    onpause?: () => void;
    onskip?: () => void;
    skipLabel?: string;
    skipTip?: string;
    onrebroker?: () => void;
    onspace?: () => void;
    usePhone?: boolean;
    rules?: Component;
    children: Snippet<[ShellActions]>;
    phone?: Snippet<[HostedPhoneProps]>;
    header?: Snippet;
    tools?: Snippet;
    phoneTools?: Snippet;
    overlays?: Snippet;
  } = $props();

  let confirmClose = $state(false);
  let leavingSeat = $state(false);
  let showConn = $state(false);
  let showPlayers = $state(false);
  let kickingPid = $state<string | null>(null);

  const selfPid = $derived(session.localPid ?? (session.seat?.pid || null));
  const removable = $derived(kickable ?? players.filter((p) => p.pid !== selfPid));
  const phoneList = $derived(recoverable ?? players);
  const kicking = $derived(removable.find((p) => p.pid === kickingPid) ?? null);
  const canResume = $derived(paused && canControl && Boolean(onpause));

  function goBack() {
    if (onback) onback();
    else back(backTo ?? `/${game}`);
  }

  function askKick(pid: string) {
    if (pid === selfPid) return;
    if (removable.some((p) => p.pid === pid)) kickingPid = pid;
  }

  function askClose() {
    confirmClose = true;
  }

  function openConnection() {
    showConn = true;
  }

  function handleRebroker() {
    if (onrebroker) onrebroker();
    else if (!demo) session.rebroker();
  }

  function handleLeaveSeat() {
    if (session.leaveLocal) session.leaveLocal();
    else session.seat?.leave();
    leavingSeat = false;
  }

  function handleCloseRoom() {
    confirmClose = false;
    if (!demo) {
      if (session.close) session.close();
      else session.end?.();
    }
    goBack();
  }

  function isInteractiveTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return Boolean(
      target.closest(
        'input, textarea, select, button, a, summary, [role="button"], [contenteditable="true"], [role="dialog"], [role="alertdialog"]',
      ),
    );
  }

  function shortcuts(e: KeyboardEvent) {
    if (
      demo ||
      e.code !== 'Space' ||
      e.repeat ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      confirmClose ||
      leavingSeat ||
      showConn ||
      showPlayers ||
      kickingPid !== null ||
      Boolean(session.link.recovery) ||
      crown.on ||
      isInteractiveTarget(e.target) ||
      Boolean(typeof document !== 'undefined' && document.querySelector('[role="dialog"], [role="alertdialog"]'))
    ) {
      return;
    }
    if (onspace) {
      e.preventDefault();
      onspace();
    } else if (playing && canControl && onpause) {
      e.preventDefault();
      onpause();
    }
  }
</script>

<svelte:window onkeydown={shortcuts} />

{#snippet strip()}
  <HostTools {folds} onresume={canResume ? onpause : undefined}>
    {#if playing && canControl && onpause}
      <Button
        size="sm"
        variant="secondary"
        onclick={onpause}
        tip={paused ? 'Resumes the game on every phone' : 'Pauses the game on every phone'}
      >
        {paused ? 'Resume' : 'Pause'}
      </Button>
    {/if}
    {#if playing && canControl && onskip}
      <Button size="sm" variant="secondary" onclick={onskip} tip={skipTip}>
        {skipLabel}
      </Button>
    {/if}
    {@render tools?.()}
    {#if playing}
      <Button
        size="sm"
        variant="ghost"
        onclick={() => (showPlayers = true)}
        tip="Remove another player from this room"
      >
        Players
      </Button>
      {#if !demo && selfPid}
        <Button
          size="sm"
          variant="ghost"
          onclick={() => (leavingSeat = true)}
          tip="Give up your seat and switch this device to watch only"
        >
          Leave seat
        </Button>
      {/if}
    {/if}
    {#if !demo && phoneList.length}
      <NewPhone
        link={session.link}
        players={phoneList}
        onpass={() => (session.passOn ? session.passOn() : session.link.passOn())}
      />
    {/if}
    {#if !demo && code}
      <SwitchGame
        {game}
        link={session.link}
        onclose={() => {
          if (session.close) session.close();
          else session.end?.();
        }}
      />
    {/if}
    {#if code}
      <Button
        size="sm"
        variant="ghost"
        onclick={askClose}
        tip={playing ? 'Ends the game and closes the room after asking' : 'Closes the room and sends every phone back'}
      >
        Close
      </Button>
    {/if}
  </HostTools>
{/snippet}

{#snippet hostedTools()}
  <div class="tools">
    {@render phoneTools?.()}
    {@render strip()}
  </div>
  {#if !demo && session.trouble}
    <p class="tools warn-line" role="status">
      {session.trouble}
      <Button
        size="sm"
        variant="secondary"
        onclick={openConnection}
        tip="See how phones connect, or switch to a backup server"
      >
        Trouble connecting?
      </Button>
    </p>
  {/if}
  {#if !demo && session.saveFailed}
    <p class="save-warn" role="alert">
      Storage is full on this device — the room keeps running, but reloading will lose progress.
    </p>
  {/if}
{/snippet}

{#if usePhone && phone}
  {@render phone({
    tools: hostedTools,
    back: goBack,
    resume: () => {
      if (canControl) onpause?.();
    },
  })}
{:else}
  <div class="host">
    <header class="bar">
      <div class="where">
        <Button
          size="sm"
          variant="ghost"
          label="Back to {gameName(game)} (the room stays open)"
          tip="Returns to the {gameName(game)} menu while keeping this room open"
          onclick={goBack}
        >
          ←
        </Button>
        <b>{gameName(game)}</b>
        {#if showCodeChip && code && playing}
          <span class="chip">Room <b>{code}</b></span>
        {/if}
        {@render header?.()}
      </div>
      {#if Rules}
        <div class="help"><HowTo><Rules /></HowTo></div>
      {/if}
      {@render strip()}
    </header>

    {#if !demo && session.status !== 'open'}
      <p class="connection" role="status">
        {session.trouble || (session.link.elsewhere ? ELSEWHERE : `Opening room ${code}…`)}
        {#if session.trouble}
          <Button
            size="sm"
            variant="secondary"
            onclick={openConnection}
            tip="See how phones connect, or switch to a backup server"
          >
            Trouble connecting?
          </Button>
        {/if}
      </p>
    {/if}

    {#if !demo && session.saveFailed}
      <p class="save-warn" role="alert">
        Storage is full on this device — the room keeps running, but reloading will lose progress.
      </p>
    {/if}

    <main class="stage" inert={paused}>
      {@render children({ askKick, askClose, openConnection })}
    </main>

    {#if paused}
      <PausedCard onresume={canResume ? onpause : undefined} />
    {/if}
  </div>
{/if}

{@render overlays?.()}

{#if confirmClose}
  <Popup title="Close the room?" onclose={() => (confirmClose = false)}>
    <p>
      {copy?.closeBody ??
        `This closes room ${code} and sends every phone back to the start.${playing ? ' The current game ends.' : ''}`}
    </p>
    <div class="pop-acts">
      <Button variant="danger" onclick={handleCloseRoom} tip="Closes the room now">
        Close
      </Button>
      <Button variant="secondary" onclick={() => (confirmClose = false)} tip="Keep the room open">
        {playing ? (copy?.keepLabel ?? 'Keep playing') : 'Stay'}
      </Button>
    </div>
  </Popup>
{/if}

{#if showConn}
  <Connection onclose={() => (showConn = false)} onchange={handleRebroker} />
{/if}

{#if showPlayers}
  <Popup title="Players" onclose={() => (showPlayers = false)}>
    <p>{copy?.playersBody ?? 'A removed player leaves the game and can’t rejoin this room.'}</p>
    <div class="pop-acts">
      {#each removable as p (p.pid)}
        <Button
          size="sm"
          variant="secondary"
          onclick={() => {
            showPlayers = false;
            askKick(p.pid);
          }}
          tip="Removes {p.name} from this room after asking"
        >
          Remove {p.name}
        </Button>
      {:else}
        <p class="muted">No other players to remove.</p>
      {/each}
    </div>
  </Popup>
{/if}

{#if kicking}
  {@const k = kicking}
  <Popup title="Remove {k.name}?" onclose={() => (kickingPid = null)}>
    <p>{copy?.kickBody ?? 'Their phone leaves the game and can’t rejoin this room.'}</p>
    <div class="pop-acts">
      <Button
        variant="danger"
        onclick={() => {
          session.kick(k.pid);
          kickingPid = null;
        }}
        tip="Removes {k.name} now"
      >
        Remove {k.name}
      </Button>
      <Button variant="secondary" onclick={() => (kickingPid = null)} tip="Keep {k.name} in the room">
        Keep them
      </Button>
    </div>
  </Popup>
{/if}

{#if leavingSeat}
  <Popup title="Leave your seat?" onclose={() => (leavingSeat = false)}>
    <p>
      {copy?.leaveSeatBody ??
        'You’ll step out of playing while this device keeps the room open in watch-only mode. You can join again in the next lobby.'}
    </p>
    <div class="pop-acts">
      <Button
        variant="danger"
        onclick={handleLeaveSeat}
        tip="Gives up your seat and switches this device to watch only"
      >
        Leave seat
      </Button>
      <Button variant="secondary" onclick={() => (leavingSeat = false)} tip="Stay in your seat">
        {copy?.keepLabel ?? 'Keep playing'}
      </Button>
    </div>
  </Popup>
{/if}

{#if !demo}
  <SeatAsk link={session.link} />
{/if}

<style>
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); }
  .host {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    gap: var(--s-3);
    padding: calc(var(--safe-top) + var(--s-2)) calc(var(--safe-right) + clamp(12px, 2.5vw, 36px)) calc(var(--safe-bottom) + var(--s-3)) calc(var(--safe-left) + clamp(12px, 2.5vw, 36px));
  }
  .bar {
    position: relative;
    z-index: calc(var(--z-overlay) + 1);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s-2);
    min-height: var(--tap-md);
  }
  .where {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--s-2);
  }
  .where b { font-family: var(--font-display); font-size: 1.15rem; }
  .chip {
    padding: 4px 10px;
    border-radius: var(--r-pill);
    background: var(--overlay);
    color: var(--text-dim);
    font-size: 0.88rem;
  }
  .chip b { color: var(--accent); letter-spacing: 0.1em; font-size: 0.95rem; }
  .help { display: contents; }
  .connection, .save-warn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    flex-wrap: wrap;
    margin: 0;
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
  }
  .connection {
    background: color-mix(in srgb, var(--c-pass) 16%, var(--surface));
  }
  .save-warn {
    background: color-mix(in srgb, var(--c-bad) 16%, var(--surface));
    color: var(--bad-ink);
    font-weight: 600;
  }
  .warn-line { margin: 0; }
  .stage { flex: 1; display: flex; flex-direction: column; min-height: 0; }
  .pop-acts { display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-3); }
</style>
