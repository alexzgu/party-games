<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import Segmented from '../../components/Segmented.svelte';
  import { settings } from '../../lib/settings.svelte';
  import { unlockAudio } from '../../lib/sound';
  import {
    loadBgmPrefs,
    mahjongBgm,
    subscribeBgm,
    type BgmPrefs,
    type BgmTrack,
  } from './bgm';
  import {
    MAX_PITCH,
    MAX_RATE,
    MIN_PITCH,
    MIN_RATE,
    cancelActiveSpeech,
    checkStudioPackAvailable,
    listVoices,
    loadVoice,
    onVoicesChanged,
    playCallout,
    playTileCallout,
    saveVoice,
    subscribeVoice,
    unlockMahjongSpeech,
    type CalloutKind,
    type VoiceCatalog,
    type VoiceMode,
    type VoicePrefs,
    type VoiceStyle,
    type YueAccent,
  } from './voice';
  import {
    clearAllClips,
    deleteClip,
    downloadClip,
    importClipFile,
    isRecordingSupported,
    listClips,
    playClip,
    recordClip,
    stopActiveClip,
    stopActiveRecording,
    subscribeClips,
    type ClipSlot,
  } from './voiceClips';

  type TabId = 'table' | 'voice' | 'music' | 'record';

  let {
    showTableTab = false,
    tableView = 'immersive',
    ontableview,
    advisorOn = false,
    onadvisor,
    onopenhands,
  }: {
    showTableTab?: boolean;
    tableView?: 'immersive' | 'compact';
    ontableview?: (mode: 'immersive' | 'compact') => void;
    advisorOn?: boolean;
    onadvisor?: (on: boolean) => void;
    onopenhands?: () => void;
  } = $props();

  let selectedTab = $state<TabId | null>(null);
  const currentTab = $derived<TabId>(
    selectedTab && (selectedTab !== 'table' || showTableTab)
      ? selectedTab
      : showTableTab
        ? 'table'
        : 'voice',
  );

  const tabs = $derived.by<{ id: TabId; label: string; tip: string }[]>(() => {
    const list: { id: TabId; label: string; tip: string }[] = [];
    if (showTableTab) {
      list.push({
        id: 'table',
        label: 'Table',
        tip: 'Board layout, best-play hints, and winning hands guide',
      });
    }
    list.push(
      { id: 'voice', label: 'Voice', tip: 'Callout language, voice style, and speech settings' },
      { id: 'music', label: 'Music', tip: 'Background music, parlour chatter, and mix preview' },
      { id: 'record', label: 'Record', tip: 'Record or upload your own callout clips' },
    );
    return list;
  });

  let prefs = $state<VoicePrefs>(loadVoice());
  let bgmPrefs = $state<BgmPrefs>(loadBgmPrefs());
  let showAllVoices = $state(false);
  let catalog = $state<VoiceCatalog>(listVoices());
  let studioAvailable = $state<boolean | null>(null);
  let previewing = $state(mahjongBgm.isPreviewing());
  let recordedSlots = $state<ClipSlot[]>([]);
  let recordingSlot = $state<ClipSlot | null>(null);
  let busySlot = $state<ClipSlot | null>(null);
  let statusMsg = $state<string>('');
  let statusError = $state<boolean>(false);
  let mixStatusMsg = $state<string>('');
  let mixStatusError = $state<boolean>(false);
  let uploadTarget = $state<ClipSlot | null>(null);
  let fileInput: HTMLInputElement | null = null;
  let playGen = 0;

  const canRecord = isRecordingSupported();
  const hiddenCount = $derived(
    Math.max(0, catalog.totalRawCount - (catalog.en.length + catalog.yue.length)),
  );
  const customStyleLabel = $derived(
    recordedSlots.length > 0 ? `My recordings (${recordedSlots.length}/8)` : 'My recordings',
  );
  const studioStyleLabel = $derived(
    studioAvailable === true
      ? 'Natural studio pack (installed)'
      : studioAvailable === false
        ? 'Natural studio pack (not installed)'
        : 'Natural studio pack',
  );
  const hkAccentLabel = $derived(
    catalog.bestHkVoice ? `HK Cantonese — ${catalog.bestHkVoice.name}` : 'HK Cantonese',
  );
  const zhAccentLabel = $derived(
    catalog.bestZhVoice ? `ZH Mandarin — ${catalog.bestZhVoice.name}` : 'ZH Mandarin',
  );

  function refreshVoices(includeAll = showAllVoices) {
    catalog = listVoices(undefined, { includeAll });
  }

  $effect(() => {
    let alive = true;
    const onVoiceList = () => refreshVoices();
    const refreshClips = () => {
      void listClips().then((slots) => {
        if (alive) recordedSlots = slots;
      });
    };
    untrack(() => refreshVoices());
    refreshClips();
    void (async () => {
      try {
        const available = Boolean(await checkStudioPackAvailable());
        if (alive) studioAvailable = available;
      } catch {
        if (alive) studioAvailable = false;
      }
    })();
    const stopVoices = onVoicesChanged(onVoiceList);
    const stopPrefs = subscribeVoice((next) => {
      prefs = next;
      refreshVoices();
    });
    const stopBgm = subscribeBgm((next) => {
      bgmPrefs = next;
    });
    const stopClips = subscribeClips(refreshClips);
    return () => {
      alive = false;
      stopVoices();
      stopPrefs();
      stopBgm();
      stopClips();
    };
  });

  onDestroy(() => {
    stopPreview();
    playGen++;
    cancelActiveSpeech();
    stopActiveRecording();
    stopActiveClip();
    mahjongBgm.unduck();
  });

  const VIEW_OPTIONS: { value: 'immersive' | 'compact'; label: string; tip: string }[] = [
    { value: 'immersive', label: '3D Board', tip: 'Perspective Mahjong table with angled walls and seat zones' },
    { value: 'compact', label: 'Compact', tip: 'Flat top-down board layout optimised for smaller screens' },
  ];

  const MODE_OPTIONS: { value: VoiceMode; label: string; tip: string }[] = [
    { value: 'off', label: 'Off', tip: 'Silence spoken callouts on this device' },
    { value: 'en', label: 'English', tip: 'Calls actions and tiles in English' },
    { value: 'yue', label: '廣東話', tip: 'Calls 上, 碰, 槓, 叫糊, 食糊 and tiles in Cantonese or Mandarin' },
  ];

  const TRACK_OPTIONS: { id: BgmTrack; label: string; tip: string }[] = [
    { id: 'kowloon', label: 'Neon Kowloon', tip: 'City synth groove — switch to the Neon Kowloon loop' },
    { id: 'dragon', label: 'Dragon Drum', tip: 'Percussive pulse — switch to the Dragon Drum loop' },
    { id: 'teahouse', label: 'Teahouse Chill', tip: 'Pentatonic pluck — switch to the calm Teahouse loop' },
    { id: 'parlour', label: 'Crowded Parlour', tip: 'Ambient room hum — switch to Hong Kong parlour ambiance' },
  ];

  const AUDITION_PILLS: { kind: CalloutKind | 'tile'; label: string; tip: string }[] = [
    { kind: 'pong', label: '碰 Pong', tip: 'Test the Pong callout' },
    { kind: 'chow', label: '上 Seong', tip: 'Test the Chow callout' },
    { kind: 'kong', label: '槓 Gong', tip: 'Test the Kong callout' },
    { kind: 'tsumo', label: '自摸 Zi Mo', tip: 'Test the Self-draw callout' },
    { kind: 'tile', label: '五索 5 Bamboo', tip: 'Test the 5 Bamboo tile callout' },
  ];

  const CLIP_ROWS: { slot: ClipSlot; label: string; tip: string }[] = [
    { slot: 'chow', label: '上 Seong', tip: 'Custom voice clip for Chow' },
    { slot: 'pong', label: '碰 Pong', tip: 'Custom voice clip for Pong' },
    { slot: 'kong', label: '槓 Gong', tip: 'Custom voice clip for Kong' },
    { slot: 'tenpai', label: '叫糊 Giu Wu', tip: 'Custom voice clip for Ready (Tenpai)' },
    { slot: 'win', label: '食糊 Sik Wu', tip: 'Custom voice clip for Mahjong win' },
    { slot: 'tsumo', label: '自摸 Zi Mo', tip: 'Custom voice clip for Self-draw' },
    { slot: 'robKong', label: '搶槓 Rob Kong', tip: 'Custom voice clip for Robbing the Kong' },
    { slot: 'draw', label: '流局 Draw', tip: 'Custom voice clip for Draw game' },
  ];

  function stopPreview(): void {
    mahjongBgm.setPreview(false);
    previewing = false;
  }

  function selectTab(id: TabId): void {
    if (id !== 'music') {
      stopPreview();
    }
    selectedTab = id;
  }

  function onTabKey(e: KeyboardEvent, index: number) {
    const last = tabs.length - 1;
    let next = -1;
    if (e.key === 'ArrowRight') next = index === last ? 0 : index + 1;
    else if (e.key === 'ArrowLeft') next = index === 0 ? last : index - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    if (next < 0) return;
    e.preventDefault();
    const target = tabs[next];
    selectTab(target.id);
    document.getElementById(`mj-tab-${target.id}`)?.focus();
  }

  function setStatus(msg: string, isError = false) {
    statusMsg = msg;
    statusError = isError;
  }

  function setMixStatus(msg: string, isError = false) {
    mixStatusMsg = msg;
    mixStatusError = isError;
  }

  function update(patch: Partial<VoicePrefs>) {
    prefs = saveVoice(patch);
    if (patch.mode && patch.mode !== 'off' && mixStatusMsg.includes('Voice tab')) {
      setMixStatus('', false);
    }
  }

  function selectStyle(next: VoiceStyle) {
    update({ style: next });
    unlockAudio();
    unlockMahjongSpeech();
    if (settings.sound && prefs.mode !== 'off') {
      void playCallout('pong');
    } else if (!settings.sound) {
      setMixStatus('Sound is muted in app Settings — unmute to hear audio.', true);
    }
  }

  function selectYueAccent(next: YueAccent) {
    update({ yueAccent: next });
    unlockAudio();
    unlockMahjongSpeech();
    if (settings.sound) {
      void playCallout('pong');
    }
  }

  function hasRecorded(slot: ClipSlot): boolean {
    return recordedSlots.includes(slot);
  }

  function audition(target: CalloutKind | 'tile') {
    if (!settings.sound) {
      setMixStatus('Sound is muted in app Settings — unmute to hear callouts.', true);
      return;
    }
    if (prefs.mode === 'off') {
      setMixStatus('Turn Callout language on in the Voice tab to test callouts.', true);
      return;
    }
    setMixStatus('', false);
    unlockAudio();
    unlockMahjongSpeech();
    if (target === 'tile') {
      void playTileCallout(22, { announceTiles: true });
    } else {
      void playCallout(target);
    }
  }

  function togglePreview() {
    if (!settings.sound) {
      previewing = false;
      mahjongBgm.setPreview(false);
      setMixStatus('Sound is muted in app Settings — unmute to preview the mix.', true);
      return;
    }
    setMixStatus('', false);
    const next = !previewing;
    mahjongBgm.setPreview(next);
    previewing = mahjongBgm.isPreviewing();
  }

  function toggleShowAllVoices(checked: boolean) {
    showAllVoices = checked;
    refreshVoices(checked);
  }

  async function toggleRecord(slot: ClipSlot) {
    stopPreview();
    unlockAudio();
    if (recordingSlot === slot) {
      stopActiveRecording();
      return;
    }
    if (recordingSlot) {
      stopActiveRecording();
    }
    setStatus(`Recording ${slot}… speak now`, false);
    recordingSlot = slot;
    const res = await recordClip(slot, { maxMs: 2500 });
    if (recordingSlot === slot) recordingSlot = null;
    if (res.ok) {
      setStatus(`Saved custom clip for ${slot}.`, false);
    } else if (res.error) {
      setStatus(res.error, true);
    }
  }

  async function playSlot(slot: ClipSlot) {
    if (!settings.sound) {
      setStatus('Sound is muted in app Settings — unmute to play clips.', true);
      return;
    }
    unlockAudio();
    const myGen = ++playGen;
    busySlot = slot;
    mahjongBgm.duck();
    try {
      const ok = await playClip(slot);
      if (!ok && myGen === playGen && settings.sound) {
        setStatus('Could not play that recording.', true);
      }
    } finally {
      if (myGen === playGen) mahjongBgm.unduck();
      if (busySlot === slot) busySlot = null;
    }
  }

  function triggerUpload(slot: ClipSlot) {
    uploadTarget = slot;
    if (fileInput) {
      fileInput.value = '';
      fileInput.click();
    }
  }

  async function handleFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    const slot = uploadTarget;
    uploadTarget = null;
    input.value = '';
    if (!file || !slot) return;

    unlockAudio();
    busySlot = slot;
    try {
      const res = await importClipFile(slot, file);
      if (res.ok) setStatus(`Uploaded audio for ${slot}.`, false);
      else setStatus(res.error ?? 'Could not import audio file.', true);
    } finally {
      if (busySlot === slot) busySlot = null;
    }
  }

  async function handleDownload(slot: ClipSlot) {
    const ok = await downloadClip(slot);
    if (!ok) setStatus('Could not download that recording.', true);
  }

  async function handleDelete(slot: ClipSlot) {
    await deleteClip(slot);
    setStatus(`Cleared recording for ${slot}.`, false);
  }

  async function handleClearAll() {
    await clearAllClips();
    setStatus('Cleared all custom recordings.', false);
  }

  function toggleBgm() {
    unlockAudio();
    bgmPrefs = mahjongBgm.setEnabled(!bgmPrefs.enabled);
  }

  function selectTrack(track: BgmTrack) {
    unlockAudio();
    bgmPrefs = mahjongBgm.setTrack(track);
  }

  function setBgmVol(v: number) {
    bgmPrefs = mahjongBgm.setVolume(v);
  }

  function toggleChatter() {
    unlockAudio();
    bgmPrefs = mahjongBgm.setChatter(!bgmPrefs.chatter);
  }

  function setChatterVol(v: number) {
    bgmPrefs = mahjongBgm.setChatterVolume(v);
  }
</script>

<input
  bind:this={fileInput}
  type="file"
  accept="audio/*"
  class="sr-only"
  tabindex="-1"
  onchange={handleFileChange}
/>

<div class="voice-panel">
  <div class="tab-bar" role="tablist" aria-label="Audio and table settings">
    {#each tabs as tab, i (tab.id)}
      <button
        type="button"
        role="tab"
        id="mj-tab-{tab.id}"
        aria-selected={currentTab === tab.id}
        aria-controls="mj-panel-{tab.id}"
        tabindex={currentTab === tab.id ? 0 : -1}
        class="tab-btn"
        class:active={currentTab === tab.id}
        data-tip={tab.tip}
        onclick={() => selectTab(tab.id)}
        onkeydown={(e) => onTabKey(e, i)}
      >
        <span class="tab-label">{tab.label}</span>
        {#if tab.id === 'record' && recordedSlots.length > 0}
          <span class="tab-badge" aria-hidden="true">{recordedSlots.length}</span>
        {/if}
      </button>
    {/each}
  </div>

  <div
    class="tab-panel"
    role="tabpanel"
    id="mj-panel-{currentTab}"
    aria-labelledby="mj-tab-{currentTab}"
  >
    {#if showTableTab && currentTab === 'table'}
      <div class="field">
        <span class="lbl">Board layout</span>
        <Segmented
          label="Board layout"
          options={VIEW_OPTIONS}
          bind:value={() => tableView, (v) => ontableview?.(v)}
        />
      </div>

      <label
        class="sw-row"
        data-tip="Highlights the best tile to play using only visible table tiles"
      >
        <span class="sw-label">Best-play hints</span>
        <input
          type="checkbox"
          role="switch"
          checked={advisorOn}
          data-tip="Highlights the best tile to play using only visible table tiles"
          onchange={(e) => onadvisor?.(e.currentTarget.checked)}
        />
        <span class="sw-track" aria-hidden="true"><span class="sw-thumb"></span></span>
      </label>

      {#if onopenhands}
        <button
          type="button"
          class="guide-btn"
          data-tip="View all Mahjong winning combinations and Fan values"
          onclick={onopenhands}
        >
          🀄 Win Hands &amp; Fan Guide
        </button>
      {/if}
    {:else if currentTab === 'voice'}
      {#if !settings.sound}
        <p class="note warn">Sound is muted in app Settings — unmute to hear audio.</p>
      {/if}

      <div class="field">
        <span class="lbl">Callout language</span>
        <Segmented
          label="Voice callout language"
          options={MODE_OPTIONS}
          bind:value={() => prefs.mode, (m) => update({ mode: m })}
        />
      </div>

      {#if prefs.mode !== 'off'}
        <label class="field">
          <span class="lbl">Voice style</span>
          <select
            class="sel"
            value={prefs.style}
            data-tip="Choose device voice, your recordings, or an installed natural studio pack"
            onchange={(e) => selectStyle((e.currentTarget as HTMLSelectElement).value as VoiceStyle)}
          >
            <option value="device">Device voice</option>
            <option value="custom">{customStyleLabel}</option>
            <option value="studio">{studioStyleLabel}</option>
          </select>
        </label>

        {#if prefs.style === 'studio' && studioAvailable === false}
          <p class="note">Studio pack not installed — falling back to device voice.</p>
        {/if}

        {#if prefs.style === 'custom' && recordedSlots.length === 0}
          <p class="note">No recordings saved yet — falling back to device voice.</p>
        {/if}

        {#if prefs.style === 'device'}
          {#if prefs.mode === 'yue'}
            <label class="field">
              <span class="lbl">Chinese accent</span>
              <select
                class="sel"
                value={prefs.yueAccent}
                data-tip="Choose Hong Kong Cantonese or Mandarin Chinese for spoken callouts"
                onchange={(e) => selectYueAccent((e.currentTarget as HTMLSelectElement).value as YueAccent)}
              >
                <option value="hk">{hkAccentLabel}</option>
                <option value="zh">{zhAccentLabel}</option>
              </select>
            </label>

            {#if prefs.yueAccent === 'hk' && !catalog.hasCantonese}
              <p class="note">
                {#if catalog.hasMandarin}
                  No HK Cantonese voice detected — falling back to ZH Mandarin.
                {:else}
                  No Chinese voice detected on this device.
                {/if}
              </p>
            {:else if prefs.yueAccent === 'zh' && !catalog.hasMandarin}
              <p class="note">
                {#if catalog.hasCantonese}
                  No ZH Mandarin voice detected — falling back to HK Cantonese.
                {:else}
                  No Chinese voice detected on this device.
                {/if}
              </p>
            {/if}
          {:else if prefs.mode === 'en'}
            <label class="field">
              <span class="lbl">English voice</span>
              <select
                class="sel"
                value={prefs.enVoice}
                data-tip="Pick an English voice installed on your device, or leave on Auto"
                onchange={(e) => update({ enVoice: (e.currentTarget as HTMLSelectElement).value })}
              >
                <option value="">Auto (Best)</option>
                {#each catalog.en as v (v.voiceURI)}
                  <option value={v.voiceURI}>{v.name} ({v.lang})</option>
                {/each}
              </select>
            </label>
          {/if}
        {/if}

        <label
          class="sw-row"
          data-tip="Speak each discarded tile aloud as it hits the pond"
        >
          <span class="sw-label">Announce played tiles</span>
          <input
            type="checkbox"
            role="switch"
            checked={prefs.announceTiles}
            data-tip="Speak each discarded tile aloud as it hits the pond"
            onchange={(e) => update({ announceTiles: e.currentTarget.checked })}
          />
          <span class="sw-track" aria-hidden="true"><span class="sw-thumb"></span></span>
        </label>

        <div class="field">
          <span class="lbl">Test callouts</span>
          <div class="tests">
            {#each AUDITION_PILLS as t (t.kind)}
              <button
                type="button"
                class="pill-btn"
                data-tip={t.tip}
                onclick={() => audition(t.kind)}
              >
                {t.label}
              </button>
            {/each}
          </div>
        </div>

        {#if prefs.style === 'device'}
          <details class="drawer">
            <summary
              class="drawer-sum"
              data-tip="Adjust device voice speed, pitch, and full OS voice list"
            >
              Fine-tune speed &amp; pitch
            </summary>
            <div class="drawer-body">
              <div class="sliders">
                <label class="field" data-tip="Adjust how fast the device voice speaks callouts">
                  <span class="row-lbl"><span>Speed</span><b>{prefs.rate.toFixed(2)}×</b></span>
                  <input
                    type="range"
                    min={MIN_RATE}
                    max={MAX_RATE}
                    step="0.05"
                    value={prefs.rate}
                    data-tip="Adjust how fast the device voice speaks callouts"
                    oninput={(e) => update({ rate: Number((e.currentTarget as HTMLInputElement).value) })}
                  />
                </label>

                <label class="field" data-tip="Adjust the pitch of the device voice">
                  <span class="row-lbl"><span>Pitch</span><b>{prefs.pitch.toFixed(2)}</b></span>
                  <input
                    type="range"
                    min={MIN_PITCH}
                    max={MAX_PITCH}
                    step="0.05"
                    value={prefs.pitch}
                    data-tip="Adjust the pitch of the device voice"
                    oninput={(e) => update({ pitch: Number((e.currentTarget as HTMLInputElement).value) })}
                  />
                </label>
              </div>

              {#if prefs.mode === 'en' && (hiddenCount > 0 || showAllVoices)}
                <label
                  class="check-row"
                  data-tip="Show every voice exposed by your operating system instead of only the best matches"
                >
                  <input
                    type="checkbox"
                    checked={showAllVoices}
                    data-tip="Show every voice exposed by your operating system instead of only the best matches"
                    onchange={(e) => toggleShowAllVoices((e.currentTarget as HTMLInputElement).checked)}
                  />
                  <span>
                    {#if showAllVoices}
                      Show all OS voices ({catalog.totalRawCount} shown)
                    {:else}
                      Show all OS voices ({hiddenCount} hidden)
                    {/if}
                  </span>
                </label>
              {/if}
            </div>
          </details>
        {/if}
      {/if}

      {#if mixStatusMsg}
        <p class="note" class:warn={mixStatusError} role="status">{mixStatusMsg}</p>
      {/if}
    {:else if currentTab === 'music'}
      {#if !settings.sound}
        <p class="note warn">Sound is muted in app Settings — unmute to hear audio.</p>
      {/if}

      <div class="top-pair">
        <button
          type="button"
          class="top-btn"
          class:on={bgmPrefs.enabled}
          aria-pressed={bgmPrefs.enabled}
          data-tip="Turn background music and parlour ambiance on or off during matches"
          onclick={toggleBgm}
        >
          {bgmPrefs.enabled ? 'Music On' : 'Music Off'}
        </button>

        <button
          type="button"
          class="top-btn preview-btn"
          class:live={previewing}
          aria-pressed={previewing}
          data-tip="Preview music, parlour chatter, and callouts together right here"
          onclick={togglePreview}
        >
          {previewing ? '⏹ Stop preview' : '▶ Preview mix'}
        </button>
      </div>

      <div class="track-grid" role="group" aria-label="Music track">
        {#each TRACK_OPTIONS as t (t.id)}
          <button
            type="button"
            class="track-btn"
            class:on={bgmPrefs.track === t.id}
            aria-pressed={bgmPrefs.track === t.id}
            data-tip={t.tip}
            onclick={() => selectTrack(t.id)}
          >
            {t.label}
          </button>
        {/each}
      </div>

      <label class="field" data-tip="Adjust background music volume in real time">
        <span class="row-lbl"><span>Music volume</span><b>{Math.round(bgmPrefs.volume * 100)}%</b></span>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={bgmPrefs.volume}
          data-tip="Adjust background music volume in real time"
          oninput={(e) => setBgmVol(Number((e.currentTarget as HTMLInputElement).value))}
        />
      </label>

      {#if bgmPrefs.track !== 'parlour'}
        <div class="chatter-box">
          <label
            class="sw-row compact-sw"
            data-tip="Layer ambient Hong Kong mahjong parlour chatter beneath the music"
          >
            <span class="sw-label">Parlour chatter</span>
            <input
              type="checkbox"
              role="switch"
              checked={bgmPrefs.chatter}
              data-tip="Layer ambient Hong Kong mahjong parlour chatter beneath the music"
              onchange={toggleChatter}
            />
            <span class="sw-track" aria-hidden="true"><span class="sw-thumb"></span></span>
          </label>

          <label
            class="field"
            class:is-disabled={!bgmPrefs.chatter}
            data-tip="Adjust parlour chatter level in real time"
          >
            <span class="row-lbl"><span>Chatter volume</span><b>{Math.round(bgmPrefs.chatterVolume * 100)}%</b></span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={bgmPrefs.chatterVolume}
              disabled={!bgmPrefs.chatter}
              data-tip="Adjust parlour chatter level in real time"
              oninput={(e) => setChatterVol(Number((e.currentTarget as HTMLInputElement).value))}
            />
          </label>
        </div>
      {/if}

      <div class="field">
        <span class="lbl">Test callouts over mix</span>
        <div class="tests">
          {#each AUDITION_PILLS as t (t.kind)}
            <button
              type="button"
              class="pill-btn"
              data-tip={t.tip}
              onclick={() => audition(t.kind)}
            >
              {t.label}
            </button>
          {/each}
        </div>
      </div>

      {#if mixStatusMsg}
        <p class="note" class:warn={mixStatusError} role="status">{mixStatusMsg}</p>
      {/if}
    {:else}
      <p class="hint">Record up to 2.5s per callout or upload audio files.</p>

      {#if !canRecord}
        <p class="note">Microphone recording unavailable — upload audio files instead.</p>
      {/if}

      <div class="clip-list">
        {#each CLIP_ROWS as row (row.slot)}
          {@const exists = hasRecorded(row.slot)}
          {@const isRec = recordingSlot === row.slot}
          <div class="clip-row" class:has-clip={exists} class:is-rec={isRec}>
            <div class="clip-meta">
              <span class="dot" class:live={exists} class:rec={isRec} aria-hidden="true"></span>
              <span class="clip-label">{row.label}</span>
            </div>
            <div class="clip-actions">
              {#if canRecord}
                <button
                  type="button"
                  class="act-btn"
                  class:rec-btn={isRec}
                  disabled={busySlot === row.slot}
                  data-tip={isRec ? `Stop recording ${row.label}` : `Record up to 2.5 seconds for ${row.label}`}
                  onclick={() => toggleRecord(row.slot)}
                >
                  {isRec ? 'Stop' : 'Record'}
                </button>
              {/if}
              <button
                type="button"
                class="act-btn"
                disabled={!exists || busySlot === row.slot || isRec}
                data-tip={`Play your saved clip for ${row.label}`}
                onclick={() => playSlot(row.slot)}
              >
                Play
              </button>
              <button
                type="button"
                class="act-btn"
                disabled={busySlot === row.slot || isRec}
                data-tip={`Upload an audio file (.mp3, .wav, .m4a, .ogg, .webm) for ${row.label}`}
                onclick={() => triggerUpload(row.slot)}
              >
                Upload
              </button>
              {#if exists}
                <button
                  type="button"
                  class="act-btn"
                  disabled={busySlot === row.slot || isRec}
                  data-tip={`Download your saved clip for ${row.label}`}
                  onclick={() => handleDownload(row.slot)}
                >
                  Download
                </button>
                <button
                  type="button"
                  class="act-btn danger"
                  disabled={busySlot === row.slot || isRec}
                  data-tip={`Delete your saved clip for ${row.label}`}
                  onclick={() => handleDelete(row.slot)}
                >
                  Clear
                </button>
              {/if}
            </div>
          </div>
        {/each}
      </div>

      {#if statusMsg}
        <p class="note" class:warn={statusError} role="status">{statusMsg}</p>
      {/if}

      {#if recordedSlots.length > 0}
        <button
          type="button"
          class="clear-all"
          data-tip="Delete all custom voice recordings stored on this device"
          onclick={handleClearAll}
        >
          Clear all recordings
        </button>
      {/if}
    {/if}
  </div>
</div>

<style>
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .voice-panel {
    display: grid;
    gap: var(--s-3);
  }

  .voice-panel :global(.seg button) {
    font-size: clamp(0.8rem, 2.5vw, 0.92rem);
    line-height: 1.15;
    padding: var(--s-1) var(--s-2);
  }

  .tab-bar {
    display: flex;
    gap: 3px;
    padding: 3px;
    background: var(--bg-sunk);
    border: 1.5px solid var(--line);
    border-radius: var(--r-pill);
  }

  .tab-btn {
    flex: 1 1 0;
    min-width: 0;
    min-height: var(--tap-min);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 3px;
    padding: 0 4px;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--text-dim);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.82rem;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
    touch-action: manipulation;
    white-space: nowrap;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) ease, transform var(--dur-fast) var(--ease-out);
  }

  .tab-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tab-btn:active { transform: scale(0.96); }

  .tab-btn.active {
    background: var(--c-mahjong);
    color: var(--on-accent);
  }

  .tab-btn:focus-visible {
    outline: 3px solid var(--c-mahjong);
    outline-offset: 2px;
  }

  .tab-badge {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-mahjong) 22%, var(--surface));
    color: var(--c-mahjong);
    font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
    line-height: 1;
    font-weight: 800;
  }

  .tab-btn.active .tab-badge {
    background: color-mix(in srgb, var(--on-accent) 18%, transparent);
    color: var(--on-accent);
  }

  .tab-panel {
    display: grid;
    gap: var(--s-3);
  }

  .field {
    display: grid;
    gap: var(--s-1);
  }

  .field.is-disabled {
    opacity: 0.45;
  }

  .field.is-disabled input[type='range'] {
    cursor: not-allowed;
  }

  .lbl, .row-lbl {
    font-size: 0.84rem;
    font-weight: 700;
    color: var(--text-dim);
  }

  .row-lbl {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }

  .row-lbl b {
    color: var(--c-mahjong);
    font-family: var(--font-display);
  }

  .hint {
    margin: 0;
    font-size: 0.8rem;
    color: var(--text-faint);
    line-height: 1.3;
  }

  /* Compact accessible switch row (checkbox kept relative inside label). */
  .sw-row {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-3);
    min-height: var(--tap-min);
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: var(--surface);
    border: 1px solid var(--line);
    cursor: pointer;
    touch-action: manipulation;
  }

  .sw-row.compact-sw {
    background: transparent;
    border: 0;
    padding: 0;
  }

  .sw-label {
    flex: 1;
    font-size: 0.9rem;
    font-weight: 600;
    color: var(--text);
  }

  .sw-row input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }

  .sw-track {
    width: 48px;
    height: 28px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    position: relative;
    flex: none;
    border: 1.5px solid var(--line-strong);
    transition: background var(--dur) ease, border-color var(--dur) ease;
  }

  .sw-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 21px;
    height: 21px;
    border-radius: 50%;
    background: var(--text-dim);
    transition: transform var(--dur) var(--ease-spring), background var(--dur) ease;
  }

  .sw-row input:checked + .sw-track {
    background: var(--c-mahjong);
    border-color: var(--c-mahjong);
  }

  .sw-row input:checked + .sw-track .sw-thumb {
    transform: translateX(20px);
    background: var(--on-accent);
  }

  .sw-row input:focus-visible + .sw-track {
    outline: 3px solid var(--c-mahjong);
    outline-offset: 2px;
  }

  .guide-btn {
    width: 100%;
    min-height: var(--tap-min);
    padding: 0 var(--s-3);
    border-radius: var(--r-md);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.92rem;
    cursor: pointer;
    touch-action: manipulation;
    transition: border-color var(--dur-fast) ease, background var(--dur-fast) ease, transform var(--dur-fast) var(--ease-out);
  }

  .guide-btn:active { transform: scale(0.98); }

  .sel {
    width: 100%;
    min-height: var(--tap-min);
    padding: 0 var(--s-3);
    border-radius: var(--r-md);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    font: 600 0.9rem var(--font-body);
  }

  .top-pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s-2);
  }

  .top-btn {
    min-height: var(--tap-min);
    padding: 0 var(--s-2);
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text-dim);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.88rem;
    cursor: pointer;
    touch-action: manipulation;
    white-space: nowrap;
    transition: background var(--dur-fast) ease, border-color var(--dur-fast) ease, transform var(--dur-fast) var(--ease-out);
  }

  .top-btn.on {
    border-color: var(--c-mahjong);
    background: color-mix(in srgb, var(--c-mahjong) 20%, var(--surface));
    color: var(--text);
  }

  .preview-btn {
    border-color: var(--c-mahjong);
    background: color-mix(in srgb, var(--c-mahjong) 14%, var(--surface));
    color: var(--text);
  }

  .preview-btn.live {
    border-color: var(--c-bad);
    background: color-mix(in srgb, var(--c-bad) 22%, var(--surface));
  }

  .top-btn:active { transform: scale(0.97); }

  .track-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s-2);
  }

  .track-btn {
    min-height: var(--tap-min);
    padding: var(--s-2);
    border-radius: var(--r-md);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text-dim);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.86rem;
    text-align: center;
    cursor: pointer;
    touch-action: manipulation;
    transition: border-color var(--dur-fast) ease, background var(--dur-fast) ease, transform var(--dur-fast) var(--ease-out);
  }

  .track-btn.on {
    border-color: var(--c-mahjong);
    background: color-mix(in srgb, var(--c-mahjong) 20%, var(--surface));
    color: var(--text);
  }

  .track-btn:active { transform: scale(0.97); }

  .chatter-box {
    display: grid;
    gap: var(--s-2);
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    border: 1px solid var(--line);
    background: var(--bg-raised);
  }

  .tests {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s-1);
  }

  .pill-btn {
    flex: 1 1 auto;
    min-height: var(--tap-min);
    padding: 0 var(--s-2);
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.82rem;
    cursor: pointer;
    touch-action: manipulation;
    white-space: nowrap;
  }

  .pill-btn:active { transform: scale(0.96); }

  .drawer {
    border: 1px solid var(--line);
    border-radius: var(--r-md);
    background: var(--bg-raised);
    overflow: hidden;
  }

  .drawer-sum {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    min-height: var(--tap-min);
    padding: 0 var(--s-3);
    font-size: 0.86rem;
    font-weight: 700;
    color: var(--text);
    cursor: pointer;
    list-style: none;
  }

  .drawer-sum::-webkit-details-marker { display: none; }

  .drawer-sum::after {
    content: '▾';
    margin-left: auto;
    color: var(--text-faint);
    font-size: 0.85rem;
  }

  .drawer[open] .drawer-sum::after { content: '▴'; }

  .drawer-body {
    display: grid;
    gap: var(--s-2);
    padding: 0 var(--s-3) var(--s-3);
  }

  .sliders {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s-3);
  }

  input[type='range'] {
    width: 100%;
    accent-color: var(--c-mahjong);
    min-height: 32px;
    margin: 0;
  }

  .check-row {
    display: flex;
    align-items: center;
    gap: var(--s-2);
    min-height: var(--tap-min);
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--text-dim);
    cursor: pointer;
  }

  .check-row input[type='checkbox'] {
    width: 18px;
    height: 18px;
    accent-color: var(--c-mahjong);
    flex: none;
  }

  .clip-list {
    display: grid;
    gap: var(--s-1);
  }

  .clip-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    flex-wrap: wrap;
    padding: var(--s-1) var(--s-2);
    border-radius: var(--r-sm);
    border: 1px solid var(--line);
    background: var(--surface);
  }

  .clip-row.has-clip {
    border-color: color-mix(in srgb, var(--c-mahjong) 45%, var(--line));
  }

  .clip-row.is-rec {
    border-color: var(--c-bad);
  }

  .clip-meta {
    display: inline-flex;
    align-items: center;
    gap: var(--s-2);
    min-width: 104px;
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--line-strong);
    flex: none;
  }

  .dot.live { background: var(--c-good); }

  .dot.rec {
    background: var(--c-bad);
    animation: pulse-rec 0.9s ease-in-out infinite alternate;
  }

  @keyframes pulse-rec {
    from { opacity: 0.4; transform: scale(0.85); }
    to { opacity: 1; transform: scale(1.15); }
  }

  .clip-label {
    font-weight: 700;
    font-size: 0.85rem;
    color: var(--text);
  }

  .clip-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s-1);
    justify-content: flex-end;
  }

  .act-btn {
    min-height: 36px;
    padding: 0 var(--s-2);
    border-radius: var(--r-sm);
    border: 1px solid var(--line-strong);
    background: var(--bg-raised);
    color: var(--text);
    font-size: 0.8rem;
    font-weight: 700;
    cursor: pointer;
    touch-action: manipulation;
  }

  .act-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .act-btn.rec-btn {
    border-color: var(--c-bad);
    background: color-mix(in srgb, var(--c-bad) 22%, var(--bg-raised));
    color: var(--text);
  }

  .act-btn.danger {
    color: var(--c-bad);
  }

  .clear-all {
    justify-self: end;
    min-height: var(--tap-min);
    padding: 0 var(--s-3);
    border-radius: var(--r-pill);
    border: 1px solid color-mix(in srgb, var(--c-bad) 55%, var(--line));
    background: transparent;
    color: var(--c-bad);
    font-weight: 700;
    font-size: 0.84rem;
    cursor: pointer;
  }

  .note {
    margin: 0;
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    color: var(--text-dim);
    font-size: 0.8rem;
    line-height: 1.3;
  }

  .note.warn {
    background: color-mix(in srgb, var(--c-pass) 16%, var(--surface));
    color: var(--text);
  }

  @media (max-width: 420px) {
    .sliders { grid-template-columns: 1fr; }
  }

  @media (max-width: 360px) {
    .tab-badge {
      width: 6px;
      height: 6px;
      min-width: 6px;
      padding: 0;
      font-size: 0;
      border-radius: 999px;
    }
  }
</style>
