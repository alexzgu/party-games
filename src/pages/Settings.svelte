<script lang="ts">
  import Screen from '../components/Screen.svelte';
  import Toggle from '../components/Toggle.svelte';
  import Segmented from '../components/Segmented.svelte';
  import { gameName } from '../app.config';
  import Button from '../components/Button.svelte';
  import TiltCheck from '../components/TiltCheck.svelte';
  import { calibration } from '../games/forehead/calibration.svelte';
  import { go, route, swap } from '../lib/router.svelte';
  import { settings, saveSettings, applyTheme, choose } from '../lib/settings.svelte';
  import MagicWords from '../components/MagicWords.svelte';
  import { hasKey, viaPass } from '../lib/wizardRoute';
  import { PROVIDERS, type KeyedProvider } from '../lib/providers';
  import { sfx, unlockAudio } from '../lib/sound';
  import { haptic } from '../lib/haptics';
  import UsernameField from '../components/UsernameField.svelte';
  import { device, soundHint, vibrationHint } from '../lib/device';
  import { canRefreshApp, refreshApp, updateNow } from '../lib/update';
  import { canOfflineDownload, downloadAllOffline, offlineStatus, type OfflineProgress, type OfflineStatus } from '../lib/offline';
  import { updates } from '../lib/updates.svelte';
  import { thisVersion, versionDate, versionName } from '../lib/version';
  import { clearLearnedPrefs, hasLearnedPrefs } from '../lib/prefLearn';

  const tabs = [
    { id: 'play', label: 'Play', icon: 'M7 6h10c3 0 4 5 5 11 0 3-3 4-5 1l-2-3H9l-2 3c-2 3-5 2-5-1C3 11 4 6 7 6ZM6 10.5h4M8 8.5v4M15 11.5h.1M17.5 9.5h.1' },
    { id: 'display', label: 'Display', icon: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5' },
    { id: 'wizard', label: 'Wizard', icon: 'm3 18 12-12 3 3L6 21zM12 9l3 3M6 2v5M3.5 4.5h5M18 14v6m-3-3h6M20 2v3m-1.5-1.5h3' },
    { id: 'device', label: 'Device', icon: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM11 18h2' },
  ] as const;
  type Tab = typeof tabs[number]['id'];
  const current = $derived(tabs.find(t => t.id === route.params.get('tab'))?.id ?? 'play');

  function selectTab(id: Tab) {
    if (current === id) return;
    sureForget = false;
    swap(id === 'play' ? '/settings' : '/settings?tab=' + id);
    window.scrollTo(0, 0);
    sfx.tick();
    haptic.light();
  }

  function tabKey(e: KeyboardEvent, i: number) {
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    let next: number;
    switch (e.key) {
      case 'ArrowLeft': next = (i + tabs.length - 1) % tabs.length; break;
      case 'ArrowRight': next = (i + 1) % tabs.length; break;
      case 'Home': next = 0; break;
      case 'End': next = tabs.length - 1; break;
      default: return;
    }
    e.preventDefault();
    const { id } = tabs[next];
    selectTab(id);
    document.getElementById('tab-' + id)?.focus({ preventScroll: true });
  }

  let cleared = $state(false);
  let learnedCleared = $state(false);
  let hasLearned = $state(hasLearnedPrefs());
  const mine = thisVersion();
  let refreshing = $state(false);
  let refreshNote = $state('');
  let offline = $state<OfflineStatus | null>(null);
  let downloadingOffline = $state(false);
  let offlineProgress = $state<OfflineProgress | null>(null);
  let offlineNote = $state('');
  const allOffline = $derived(!!offline && offline.total > 0 && offline.cached >= offline.total);

  $effect(() => {
    if (current !== 'device' || !canOfflineDownload) return;
    let active = true;
    void offlineStatus().then((status) => {
      if (active && status) offline = status;
    });
    return () => { active = false; };
  });

  async function downloadOffline() {
    downloadingOffline = true;
    offlineNote = '';
    offlineProgress = offline ? { done: offline.cached, total: offline.total } : null;
    try {
      offline = await downloadAllOffline((p) => { offlineProgress = p; });
    } catch {
      offlineNote = 'Could not download all games. Check your connection and try again.';
      const latest = await offlineStatus();
      if (latest) offline = latest;
    } finally {
      downloadingOffline = false;
      offlineProgress = null;
    }
  }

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
    settings.geminiApiKey = '';
    saveSettings();
  }

  /** Own API keys (Settings > The wizard > Own API key): where each provider's key is kept on this phone. */
  const KEY_FIELD = { anthropic: 'apiKey', openai: 'openaiApiKey', gemini: 'geminiApiKey' } as const satisfies Record<KeyedProvider, string>;
  const keyed = Object.keys(PROVIDERS) as KeyedProvider[];
  let drafts = $state<Record<KeyedProvider, string>>({ anthropic: '', openai: '', gemini: '' });
  /** In 'auto' every key box shows; with one provider picked, only its own. */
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
  <div class="tabs pinned-bg" role="tablist" aria-label="Settings">
    {#each tabs as tab, i (tab.id)}
      <button type="button" role="tab" id="tab-{tab.id}" aria-selected={current === tab.id}
        aria-controls="panel-{tab.id}" tabindex={current === tab.id ? 0 : -1}
        onclick={() => selectTab(tab.id)} onkeydown={(e) => tabKey(e, i)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d={tab.icon} />
        </svg>
        {tab.label}
      </button>
    {/each}
  </div>

  <div role="tabpanel" id="panel-play" aria-labelledby="tab-play" hidden={current !== 'play'}>
    <UsernameField />

    <section class="stack">
      <h3>Sound &amp; vibration</h3>
      <Toggle label="Sound" bind:checked={settings.sound} onchange={soundChanged} hint={soundHint(device)} />
      <Toggle label="Vibration" bind:checked={settings.haptics} onchange={hapticsChanged} hint={vibrationHint(device)} />
    </section>

    <section class="stack">
      <h3>Cards</h3>
      <p class="muted small">Used cards sit out until you finish the pack. Want them back now?</p>
      <Button variant="secondary" onclick={clearSeen} tip="Lets cards you have already seen come up again">Allow repeats</Button>
      {#if cleared}<p class="status ok" role="status">Card history cleared. Every card can come up again.</p>{/if}
    </section>

    <section class="stack">
      <h3>Smart defaults</h3>
      <Toggle
        label="Learn my usual settings"
        bind:checked={settings.learnPrefs}
        onchange={saveSettings}
        hint="Start each game with the timers and options I usually pick."
      />
      {#if hasLearned}
        <Button variant="secondary" onclick={forgetLearned} tip="Clears locally learned setting habits on this device">Forget learned defaults</Button>
      {/if}
      {#if learnedCleared}<p class="status ok" role="status">Learned defaults cleared.</p>{/if}
    </section>
  </div>

  <div role="tabpanel" id="panel-display" aria-labelledby="tab-display" hidden={current !== 'display'}>
    <section class="stack">
      <h3>Colors</h3>
      <Segmented
        label="Colors"
        options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'Match phone', tip: "Follows this device's own light or dark setting" }]}
        bind:value={settings.theme}
        onchange={() => { saveSettings(); applyTheme(); }}
      />
    </section>

    <section class="stack">
      <h3>Pack lists</h3>
      <Segmented
        label="Pack lists"
        options={[{ value: 'tiles', label: 'Tiles' }, { value: 'rows', label: 'List' }]}
        bind:value={settings.packView}
        onchange={saveSettings}
      />
      <p class="faint">For every game.</p>
    </section>

    <section class="stack">
      <h3>Text &amp; spacing</h3>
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
      <p class="faint">Words held to your forehead always stay big.</p>
    </section>

    <section class="stack">
      <h3>Holidays</h3>
      <Toggle label="Festive main menu" bind:checked={settings.festive} onchange={saveSettings} hint="Lights and snow for Christmas and New Year." />
    </section>
  </div>

  <div role="tabpanel" id="panel-wizard" aria-labelledby="tab-wizard" hidden={current !== 'wizard'}>
    <section class="stack">
      <h3>Where he waits</h3>
      <Segmented
        label="Where Fizzwick waits"
        options={[{ value: 'bubble', label: 'Bubble', tip: 'Floats over every page; drag him anywhere' }, { value: 'header', label: 'Top bar', tip: 'Beside the buttons at the top' }, { value: 'off', label: 'Off', tip: 'Only on the pages where you make packs' }]}
        bind:value={settings.fizzwick}
        onchange={saveSettings}
      />
      <p class="faint">{{ bubble: 'Tap him for help, drag him out of the way. He steps aside while an arcade game runs.', header: 'He sits at the top. A few game screens have no top bar, so he waits outside.', off: 'You’ll only meet him where packs are made.' }[settings.fizzwick]}</p>
    </section>

    <section class="stack">
      <h3>Fizzwick the Wizard</h3>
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
        <summary>Own API key (Claude, ChatGPT or Gemini)</summary>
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
          {#if shownKeys.includes('openai')}
            <p class="faint">ChatGPT: requests go from this phone straight to OpenAI on your account. If you turned on data sharing for your organization on OpenAI's dashboard, what you send (private packs too) may be shared with OpenAI; turn it off there to keep it private.</p>
          {/if}
          {#if shownKeys.includes('gemini')}
            <p class="faint">Gemini: requests go from this phone straight to Google on your account. On a free key, Google may use what you send (private packs too) to improve its products, and people there may read it. A key with billing on keeps it out of that, and Thorough needs one.</p>
          {/if}
        </div>
      </details>
    </section>
  </div>

  <div role="tabpanel" id="panel-device" aria-labelledby="tab-device" hidden={current !== 'device'}>
    {#snippet tilt()}
    <details class="own">
      <summary>{gameName('forehead')} tilting and colors</summary>
      <div class="stack">
      <span class="lbl" aria-hidden="true">Scoring feedback</span>
      <Segmented
        label="When a word is scored"
        options={[{ value: 'edge', label: 'Edge' }, { value: 'screen', label: 'Screen' }]}
        bind:value={settings.headsDownFeedback}
        onchange={saveSettings}
      />
      <p class="faint"><b>Edge:</b> the edge on the side you tilted glows. <b>Screen:</b> the whole screen turns green or amber.</p>
      <Button variant="secondary" onclick={() => go('/forehead/calibrate')} tip="Teaches this phone how you tilt, for reliable scoring">Calibrate tilt</Button>
      <p class="faint">Tilt: {calibration.th ? `calibrated on this phone (got it at ${Math.round(calibration.th.down)}°, pass at ${Math.round(calibration.th.up)}°)` : 'not calibrated yet, standard settings'}. Calibrating takes half a minute and makes tilts count reliably for whoever did it.</p>
      {#if current === 'device'}<TiltCheck />{/if}
      </div>
    </details>
    {/snippet}

    {#if canRefreshApp}
      <section class="stack">
        <h3>App</h3>
        {#if mine}<p>You have <b>{versionName(mine)}</b> <span class="faint">({versionDate(mine)})</span></p>{/if}
        {#if updates.next}
          <Button onclick={updateNow} tip="Reloads the app into the new version">Update to {versionName(updates.next)}</Button>
        {/if}
        <Toggle label="Tell me about updates" hint="Off: you update here yourself." bind:checked={settings.updatePrompt} onchange={saveSettings} />
        <Button variant="secondary" onclick={refreshCache} disabled={refreshing} tip="Downloads the newest version and reloads the app">
          {refreshing ? 'Refreshing…' : 'Refresh app'}
        </Button>
        <p class="faint">Something stuck? This fetches a fresh copy of the app. Your packs stay.</p>
        {#if refreshNote}<p class="status" role="status">{refreshNote}</p>{/if}
      </section>
    {/if}

    {#if canOfflineDownload}
      <section class="stack">
        <h3>Offline ready</h3>
        {#if allOffline}
          <p class="status ok" role="status">All games saved offline ({offline?.total} files).</p>
        {:else}
          <p class="faint">
            {#if offline && offline.total > 0}
              {offline.cached} / {offline.total} game files saved — games also save automatically as you play.
            {:else}
              Games save automatically as you play, or download them all now for no-signal parties.
            {/if}
          </p>
          {#if downloadingOffline && offlineProgress && offlineProgress.total > 0}
            <div class="progress-track" role="progressbar" aria-label="Offline download progress" aria-valuemin={0} aria-valuemax={offlineProgress.total} aria-valuenow={offlineProgress.done}>
              <div class="progress-fill" style:width={`${Math.min(100, Math.round((offlineProgress.done / offlineProgress.total) * 100))}%`}></div>
            </div>
          {/if}
          <Button
            variant="secondary"
            onclick={downloadOffline}
            disabled={downloadingOffline}
            tip="Saves every game and built-in pack on this device so everything works with no signal"
          >
            {#if downloadingOffline}
              {offlineProgress && offlineProgress.total > 0 ? `Downloading… (${offlineProgress.done} / ${offlineProgress.total})` : 'Downloading…'}
            {:else}
              Download all for offline
            {/if}
          </Button>
        {/if}
        {#if offlineNote}<p class="status" role="status">{offlineNote}</p>{/if}
      </section>
    {/if}

    <section class="stack">{@render tilt()}</section>
  </div>
</Screen>

<style>
  .tabs {
    position: sticky; top: var(--screen-head); z-index: var(--z-pinned); --pin-at: calc(-1 * var(--screen-head));
    display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--s-1);
    padding: var(--s-2) 0; margin-top: calc(-1 * var(--s-4)); border-bottom: 1px solid var(--line);
  }
  [role="tab"] {
    display: grid; place-items: center; gap: var(--s-1); padding: var(--s-2) 0; border: 0;
    background: transparent; color: var(--text-dim); border-radius: var(--r-md); min-height: var(--tap);
    font: 700 min(0.92rem, 4.2vw) var(--font-display);
  }
  [role="tab"][aria-selected="true"] { color: var(--on-accent); background: var(--accent); }
  [role="tabpanel"]:not([hidden]) { display: grid; gap: var(--s-5); min-width: 0; }
  [role="tabpanel"] :global(:focus) { scroll-margin-top: calc(var(--screen-head) + 5rem); }
  section + section { border-top: 1px solid var(--line); padding-top: var(--s-4); }
  /* Descriptions, here and in the switches and tilt check: brighter, bolder, a touch larger. */
  section :global(:is(.faint, .muted, .hint)) { color: var(--text-dim); font-weight: 600; font-size: 0.98rem; }
  h3 { color: var(--text-dim); font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.08em; font-family: var(--font-body); font-weight: 700; }
  .small { font-size: 0.92rem; }
  .lbl { font-weight: 600; color: var(--text-dim); font-size: 0.92rem; margin-bottom: calc(-1 * var(--s-2)); }
  .remove { align-self: flex-start; min-height: 44px; padding: 0; border: 0; background: none; color: var(--text-dim); font-size: 0.92rem; text-decoration: underline; text-underline-offset: 3px; }
  .own summary { cursor: pointer; color: var(--text-dim); font-weight: 600; font-size: 0.92rem; min-height: 44px; display: flex; align-items: center; gap: var(--s-2); }
  .own summary::before { content: '▸' / ''; }
  .own[open] summary::before { content: '▾' / ''; }
  .own[open] summary { margin-bottom: var(--s-2); }
  .keybox { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--s-2); }
  .keybox input { min-width: 0; }
  .keyrow { margin: 0; display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
  .status { padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--surface); }
  .status.ok { color: var(--c-good); }
  .progress-track { height: 8px; border-radius: var(--r-pill); background: var(--surface); overflow: hidden; }
  .progress-fill { height: 100%; border-radius: var(--r-pill); background: var(--accent); transition: width var(--dur-fast) var(--ease-out); }
</style>
