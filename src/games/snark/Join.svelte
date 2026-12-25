<script lang="ts">
  import { gameName } from '../../app.config';
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import FaceField from '../../components/FaceField.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Rules from './Rules.svelte';
  import ConnectionLink from '../../components/room/ConnectionLink.svelte';
  import { back } from '../../lib/router.svelte';
  import { isSpectatorJoin, SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
  import { phone } from './player.svelte';
  import { CODE_LENGTH, cleanCode } from '../../lib/room/code';
  import { NAME_MAX, cleanName } from './logic';
  import { joinName } from '../../lib/username';
  import { unlockAudio } from '../../lib/sound';

  // Room code (filled in from the QR link) and a name, then Join. A reason from the host or
  // the broker (wrong code, name taken, removed) shows above the form.
  let { code: start = '', name: startName = '', stopped = '' }: { code?: string; name?: string; stopped?: string } = $props();
  // svelte-ignore state_referenced_locally
  let code = $state(cleanCode(start));
  // svelte-ignore state_referenced_locally
  // The phone's username, or after a refused join what was typed for it, so it can be fixed.
  let name = $state(joinName(NAME_MAX, stopped && startName !== SPECTATOR_JOIN_NAME ? startName : ''));
  let nameInput = $state<HTMLInputElement>();
  const reserved = $derived(isSpectatorJoin(name));
  const ready = $derived(!reserved && code.length === CODE_LENGTH && cleanName(name) !== '');

  $effect(() => { if (code.length === CODE_LENGTH && !name) nameInput?.focus(); });

  function join(e?: SubmitEvent) {
    e?.preventDefault();
    if (!ready) return;
    unlockAudio();
    phone.join(code, cleanName(name));
  }
</script>

<Screen title="Join {gameName('snark')}" onback={() => { phone.leave(); back('/snark'); }}>
  {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
  <form class="join" onsubmit={join}>
    {#if stopped}<p class="stopped pop-in" role="alert">{stopped}</p>{/if}
    <label class="field">
      <span>Room code</span>
      <input class="code" type="text" value={code} oninput={(e) => (code = cleanCode(e.currentTarget.value))} maxlength={CODE_LENGTH + 2}
        placeholder="ABCD" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text" enterkeyhint="next" aria-label="Room code" />
    </label>
    <FaceField {name}>
    <label class="field">
      <span>Your name</span>
      <input bind:this={nameInput} type="text" bind:value={name} maxlength={NAME_MAX} placeholder="Name on the big screen"
        autocomplete="nickname" autocapitalize="words" enterkeyhint="go" aria-label="Your name" />
    </label>
    </FaceField>
    {#if reserved}<p role="status">👀 is for spectators. Choose another name to play.</p>{/if}
    <p class="faint hint">The code is on the host screen. Scanning its QR code fills it in.</p>
  </form>
  <ConnectionLink />
  {#snippet actions()}
    <Button variant="secondary" disabled={code.length !== CODE_LENGTH}
      onclick={() => { unlockAudio(); phone.watch(code); }}>Watch as spectator</Button>
    <Button size="lg" disabled={!ready} onclick={() => join()}>Join</Button>
  {/snippet}
</Screen>


<style>
  .join { display: flex; flex-direction: column; gap: var(--s-4); }
  .field { display: flex; flex-direction: column; gap: var(--s-2); font-weight: 700; color: var(--text-dim); }
  .code { font-family: var(--font-display); font-weight: 800; font-size: 2.4rem; letter-spacing: 0.3em; text-transform: uppercase; text-align: center; padding: var(--s-3); }
  .code::placeholder { color: var(--text-faint); opacity: 0.5; }
  .stopped { padding: var(--s-3) var(--s-4); border-radius: var(--r-md); font-weight: 700; line-height: 1.4;
    background: color-mix(in srgb, var(--c-pass) 14%, var(--surface)); border: 1.5px solid color-mix(in srgb, var(--c-pass) 45%, transparent); }
  .hint { font-size: 0.9rem; }
</style>
