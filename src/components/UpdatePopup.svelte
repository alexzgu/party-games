<script lang="ts">
  // "Update ready": which version this is, which one is waiting, and the choice (update.ts).
  import Button from './Button.svelte';
  import Popup from './Popup.svelte';
  import Toggle from './Toggle.svelte';
  import { saveSettings, settings } from '../lib/settings.svelte';
  import { skipUpdate, updateNow } from '../lib/update';
  import { updates } from '../lib/updates.svelte';
  import { thisVersion, versionDate, versionName } from '../lib/version';

  const mine = thisVersion();
  let busy = $state(false);
</script>

{#if updates.next}
  {@const next = updates.next}
  <Popup title="Update ready" onclose={skipUpdate}>
    <div class="body">
      <dl>
        {#if mine}<div><dt>You have</dt><dd>{versionName(mine)}<small>{versionDate(mine)}</small></dd></div>{/if}
        <span class="to" aria-hidden="true">→</span>
        <div class="new"><dt>New</dt><dd>{versionName(next)}<small>{versionDate(next)}</small></dd></div>
      </dl>
      <p>{next.news === mine?.news ? 'New packs and small fixes.' : next.teaser}</p>
      <div class="buttons">
        <Button size="lg" disabled={busy} onclick={() => { busy = true; updateNow(); }}>{busy ? 'Updating…' : 'Update now'}</Button>
        <Button variant="secondary" onclick={skipUpdate} tip="Stays on this version. Asks again when there is another one">Not now</Button>
      </div>
      <Toggle label="Tell me about updates" hint="Also in Settings, Device" bind:checked={settings.updatePrompt} onchange={saveSettings} />
    </div>
  </Popup>
{/if}

<style>
  .body { display: grid; gap: var(--s-3); text-align: center; }
  dl { display: flex; align-items: center; justify-content: center; gap: var(--s-3); margin: 0; }
  dl div { flex: 1; min-width: 0; padding: var(--s-3) var(--s-2); border: 1.5px solid var(--line-strong); border-radius: var(--r-md); background: var(--surface); }
  .new { border-color: var(--accent); }
  dt { font-size: 0.85rem; font-weight: 700; color: var(--text-dim); }
  dd { margin: 0; font: 800 1.1rem/1.3 var(--font-display); }
  .new dd { color: var(--accent); }
  small { display: block; font: 500 0.8rem/1.4 var(--font-body, inherit); color: var(--text-dim); }
  .to { font-size: 1.3rem; color: var(--text-dim); }
  p { margin: 0; font-weight: 600; }
  .buttons { display: grid; gap: var(--s-2); }
  .body :global(.toggle) { text-align: left; }
</style>
