<script lang="ts">
  import Popup from './Popup.svelte';
  import { FACE_CHOICES, isFace } from '../lib/faces';
  import { nextIcon } from '../lib/icon';
  import { sfx } from '../lib/sound';

  // Picks a player's emoji: one tap on a choice, any emoji from the keyboard, or Automatic.
  let { name, face, auto, onpick, onclose }: {
    name: string; /** The emoji now. */ face: string; /** The one the name has by itself. */ auto: string;
    /** '' for Automatic. */ onpick: (face: string) => void; onclose: () => void;
  } = $props();
  let typed = $state('');
  let why = $state('');

  function choose(x: string) {
    sfx.tap();
    onpick(x);
    onclose();
  }
  function type(e: Event & { currentTarget: HTMLInputElement }) {
    typed = nextIcon('', e.currentTarget.value);
    e.currentTarget.value = typed;
    if (!typed) return void (why = '');
    if (isFace(typed)) choose(typed);
    else why = typed === '🤖' ? '🤖 marks bots. Pick another.' : typed === '👀' ? '👀 is for spectators. Pick another.' : 'That is not an emoji.';
  }
</script>

<Popup title="Emoji for {name}" {onclose}>
  <div class="grid" role="group" aria-label="Emojis">
    {#each FACE_CHOICES as f (f)}
      <button type="button" class:on={f === face} aria-pressed={f === face} onclick={() => choose(f)}>{f}</button>
    {/each}
  </div>
  <label class="any">
    <span>Any other</span>
    <input type="text" value={typed} oninput={type} onkeydown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
      placeholder="From your keyboard" autocomplete="off" />
  </label>
  {#if why}<p class="why" role="alert">{why}</p>{/if}
  <button type="button" class="auto" onclick={() => choose('')}>Automatic: {auto}</button>
</Popup>

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(46px, 1fr)); gap: var(--s-1); }
  .grid button { min-height: 46px; border: 2px solid transparent; border-radius: var(--r-md); background: var(--surface); font-size: 1.55rem; line-height: 1; }
  .grid button.on { border-color: var(--accent); }
  .grid button:active { background: var(--surface-hi); }
  .any { display: flex; align-items: center; gap: var(--s-3); margin-top: var(--s-3); font-weight: 700; }
  .any span { flex: none; }
  .any input { flex: 1; min-width: 0; min-height: 44px; }
  .why { color: var(--c-pass); font-size: 0.95rem; }
  .auto { width: 100%; min-height: var(--tap-md); margin-top: var(--s-3); border: 1.5px solid var(--line); border-radius: var(--r-md); background: var(--surface); color: inherit; font-weight: 700; }
</style>
