<script lang="ts">
  import Screen from '../components/Screen.svelte';
  import Toggle from '../components/Toggle.svelte';
  import Segmented from '../components/Segmented.svelte';
  import { gameName } from '../app.config';
  import Button from '../components/Button.svelte';
  import TiltCheck from '../components/TiltCheck.svelte';
  import { calibration } from '../games/forehead/calibration.svelte';
  import { go } from '../lib/router.svelte';
  import { settings, saveSettings, applyTheme, choose } from '../lib/settings.svelte';
  import MagicWords from '../components/MagicWords.svelte';
  import { hasKey, viaPass } from '../lib/wizardRoute';
  import { PROVIDERS, type KeyedProvider } from '../lib/providers';
  import { sfx, unlockAudio } from '../lib/sound';
  import { haptic } from '../lib/haptics';
  import UsernameField from '../components/UsernameField.svelte';
  import { device, soundHint, vibrationHint } from '../lib/device';
  import { canRefreshApp, refreshApp } from '../lib/update';
  import { clearLearnedPrefs, hasLearnedPrefs } from '../lib/prefLearn';

  let cleared = $state(false);
  let learnedCleared = $state(false);
  let hasLearned = $state(hasLearnedPrefs());
  let refreshing = $state(false);
  let refreshNote = $state('');

  async function refreshCache() {
    refreshing = true;
    refreshNote = '';
    try {
      await refreshApp();
    } catch {
      refreshing = false;
      refreshNote = 'Could not refresh the app cache. Check your connection and try again.';
    }
  }

  // Switching Sound or Vibration on plays a sample, so anyone can tell at once whether this phone does it.
  function soundChanged() {
    saveSettings();
    if (!settings.sound) return;
    unlockAudio();
    sfx.correct();
  }

  function hapticsChanged() {
    saveSettings();
    if (settings.haptics) haptic.pass();
  }

  const hasWizard = $derived(hasKey());
  const onPass = $derived(viaPass());

  /** Sends Fizzwick away from this phone, however he came. */
  let sureForget = $state(false);
  function forgetWords() {
    if (!sureForget) { sureForget = true; return; } // he only comes back with the magic words
    sureForget = false;
    settings.wizardPass = '';
    settings.apiKey = '';
    settings.openaiApiKey = '';
    saveSettings();
  }

  /** Own API keys (Settings > The wizard > Own API key): where each provider's key is kept on this phone. */
  const KEY_FIELD = { anthropic: 'apiKey', openai: 'openaiApiKey' } as const satisfies Record<KeyedProvider, 'apiKey' | 'openaiApiKey'>;
  const keyed = Object.keys(PROVIDERS) as KeyedProvider[];
  let drafts = $state<Record<KeyedProvider, string>>({ anthropic: '', openai: '' });
  /** In 'auto' both key boxes show; with one provider picked, only its own. */
  const shownKeys = $derived(settings.provider === 'auto' ? keyed : keyed.filter((p) => p === settings.provider));
  function saveKey(p: KeyedProvider) {
    const key = drafts[p].trim();
    if (!key) return;
    settings[KEY_FIELD[p]] = key;
    drafts[p] = '';
    saveSettings();
  }
  function clearKey(p: KeyedProvider) {
    settings[KEY_FIELD[p]] = '';
    saveSettings();
  }

  function clearSeen() {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('hr:seen:')) localStorage.removeItem(k);
    } catch { /* ignore */ }
    cleared = true;
  }

  function forgetLearned() {
    clearLearnedPrefs();
    hasLearned = false;
    learnedCleared = true;
  }
</script>

<Screen title="Settings" accent="var(--c-gibberish)">
  <UsernameField />

  <section class="stack">
    <h3>Feel</h3>
    <Toggle label="Sound" bind:checked={settings.sound} onchange={soundChanged} hint={soundHint(device)} />
    <Toggle label="Vibration" bind:checked={settings.haptics} onchange={hapticsChanged} hint={vibrationHint(device)} />
  </section>

  <section class="stack">
    <h3>Look</h3>
    <Segmented
      label="Colours"
      options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'Match phone', tip: "Follows this device's own light or dark setting" }]}
      bind:value={settings.theme}
      onchange={() => { saveSettings(); applyTheme(); }}
    />
    <Segmented
      label="Pack lists"
      options={[{ value: 'tiles', label: 'Tiles' }, { value: 'rows', label: 'List' }]}
      bind:value={settings.packView}
      onchange={saveSettings}
    />
    <p class="faint">How every game shows its packs on setup. The switch beside a pack list's search changes it too.</p>
  </section>

  <section class="stack">
    <h3>Display</h3>
    <span class="lbl" aria-hidden="true">Text size</span>
    <Segmented
      label="Text size"
      options={[{ value: 'small', label: 'Small' }, { value: 'normal', label: 'Normal' }, { value: 'large', label: 'Large' }]}
      bind:value={settings.textSize}
      onchange={() => choose('textSize')}
    />
    <span class="lbl" aria-hidden="true">Spacing</span>
    <Segmented
      label="Spacing"
      options={[{ value: 'compact', label: 'Compact', tip: 'Less space around buttons, rows and cards' }, { value: 'normal', label: 'Normal' }]}
      bind:value={settings.spacing}
      onchange={() => choose('spacing')}
    />
    <p class="faint">For every screen on this phone. Screens the room reads from across it, like a host screen or the word on your forehead, keep the normal text size.</p>
  </section>

  <section class="stack">
    <h3>{gameName('forehead')}</h3>
    <Segmented
      label="When a word is scored"
      options={[{ value: 'edge', label: 'Edge' }, { value: 'screen', label: 'Screen' }]}
      bind:value={settings.headsDownFeedback}
      onchange={saveSettings}
    />
    <p class="faint"><b>Edge:</b> the edge on the side you tilted glows. <b>Screen:</b> the whole screen turns green or amber.</p>
    <Button variant="secondary" onclick={() => go('/forehead/calibrate')} tip="Teaches this phone how you tilt, for reliable scoring">Calibrate tilt</Button>
    <p class="faint">Tilt: {calibration.th ? `calibrated on this phone (got it at ${Math.round(calibration.th.down)}°, pass at ${Math.round(calibration.th.up)}°)` : 'not calibrated yet, standard settings'}. Calibrating takes half a minute and makes tilts count reliably for whoever did it.</p>
    <TiltCheck />
  </section>

  <section class="stack">
    <h3>The wizard</h3>
    {#if hasWizard}
      <p class="muted small">🧙 Fizzwick the Wizard lives on this phone: he can make packs from any theme. Removing him clears his pass and any saved keys; he only comes back with the magic words or a key.</p>
      <Segmented
        label="AI provider"
        options={[
          { value: 'auto', label: 'Auto', tip: onPass ? "Uses the host's default provider and fails over automatically if one is busy" : 'Uses whichever key is saved here (Claude first), else the magic words' },
          ...keyed.map((p) => ({ value: p, label: PROVIDERS[p].short, tip: `Prefer ${PROVIDERS[p].label}` })),
        ]}
        bind:value={settings.provider}
        onchange={saveSettings}
      />
      {#if onPass}
        <p class="faint">Using the host’s pass: <b>Auto</b> picks the default provider and switches automatically if one is busy; pick a specific provider to use it directly.</p>
      {/if}
      <button type="button" class="remove" onclick={forgetWords} data-tip="Removes the wizard from this device; he comes back only with the magic words">{sureForget ? 'Confirm removal' : 'Remove wizard'}</button>
    {/if}
    <MagicWords />
    <details class="own">
      <summary>Own API key (Claude or ChatGPT)</summary>
      <div class="stack">
        <p class="faint">For people with their own API account: Fizzwick runs on your key instead of the magic words. Keys stay on this phone only and are never put in invite links.</p>
        {#if !hasWizard}
          <Segmented
            label="AI provider"
            options={[{ value: 'auto', label: 'Auto', tip: 'Uses whichever key is saved here (Claude first), else the magic words' }, ...keyed.map((p) => ({ value: p, label: PROVIDERS[p].short }))]}
            bind:value={settings.provider}
            onchange={saveSettings}
          />
        {/if}
        {#each shownKeys as p (p)}
          {@const saved = settings[KEY_FIELD[p]].trim()}
          {#if saved}
            <p class="small keyrow">{PROVIDERS[p].label} key saved (ends …{saved.slice(-4)}). <button type="button" class="remove" onclick={() => clearKey(p)} data-tip="Removes this key from this device">Clear</button></p>
          {:else}
            <div class="keybox">
              <input type="password" placeholder={PROVIDERS[p].placeholder} aria-label={`${PROVIDERS[p].label} API key`} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"
                bind:value={drafts[p]} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveKey(p); } }} />
              <Button variant="secondary" onclick={() => saveKey(p)} disabled={!drafts[p].trim()} tip="Saves this key on this device only">Save</Button>
            </div>
          {/if}
        {/each}
        {#if settings.provider !== 'anthropic'}
          <p class="faint">ChatGPT: requests go from this phone straight to OpenAI on your account. If you turned on data sharing for your organization on OpenAI's dashboard, what you send (private packs too) may be shared with OpenAI; turn it off there to keep it private.</p>
        {/if}
      </div>
    </details>
  </section>

  <section class="stack">
    <h3>Smart defaults</h3>
    <Toggle
      label="Learn my usual settings"
      bind:checked={settings.learnPrefs}
      onchange={saveSettings}
      hint="Locally remembers the timers and options you play with most, and defaults to them (or the closest match in other games)."
    />
    {#if hasLearned}
      <Button variant="secondary" onclick={forgetLearned} tip="Clears locally learned setting habits on this device">Forget learned defaults</Button>
    {/if}
    {#if learnedCleared}<p class="status ok" role="status">Learned defaults cleared.</p>{/if}
  </section>

  <section class="stack">
    <h3>Cards</h3>
    <p class="muted small">Cards you have already seen are held back until a pack runs out, so rounds rarely repeat.</p>
    <Button variant="secondary" onclick={clearSeen} tip="Lets cards you have already seen come up again">Allow repeats</Button>
    {#if cleared}<p class="status ok" role="status">Card history cleared. Every card can come up again.</p>{/if}
  </section>
  {#if canRefreshApp}
    <section class="stack">
      <h3>App</h3>
      <Button variant="secondary" onclick={refreshCache} disabled={refreshing} tip="Downloads the newest version and reloads the app">
        {refreshing ? 'Refreshing…' : 'Refresh app'}
      </Button>
      <p class="faint">Checks for updates, downloads a fresh offline copy and reloads the app.</p>
      {#if refreshNote}<p class="status" role="status">{refreshNote}</p>{/if}
    </section>
  {/if}
</Screen>

<style>
  section { margin-bottom: var(--s-4); }
  /* Descriptions, here and in the switches and tilt check: brighter, bolder, a touch larger. */
  section :global(:is(.faint, .muted, .hint)) { color: var(--text-dim); font-weight: 600; font-size: 0.98rem; }
  h3 { color: var(--text-dim); font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.08em; font-family: var(--font-body); font-weight: 700; }
  .small { font-size: 0.92rem; }
  .lbl { font-weight: 600; color: var(--text-dim); font-size: 0.92rem; margin-bottom: calc(-1 * var(--s-2)); }
  .remove { align-self: flex-start; min-height: 44px; padding: 0; border: 0; background: none; color: var(--text-dim); font-size: 0.92rem; text-decoration: underline; text-underline-offset: 3px; }
  .own summary { cursor: pointer; color: var(--text-dim); font-weight: 600; font-size: 0.92rem; min-height: 44px; display: flex; align-items: center; }
  .own[open] summary { margin-bottom: var(--s-2); }
  .keybox { display: flex; gap: var(--s-2); }
  .keybox input { flex: 1; min-width: 0; }
  .keyrow { margin: 0; display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
  .keyrow .remove { min-height: 0; }
  .status { padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--surface); }
  .status.ok { color: var(--c-good); }
</style>
