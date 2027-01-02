<script lang="ts">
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
        ? 'Natural studio pack (not installed — falls back to device)'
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
    refreshVoices();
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
      mahjongBgm.setPreview(false);
      previewing = false;
      cancelActiveSpeech();
      stopActiveRecording();
      stopActiveClip();
      mahjongBgm.unduck();
    };
  });

  const MODE_OPTIONS: { value: VoiceMode; label: string; tip: string }[] = [
    { value: 'off', label: 'Off', tip: 'Silence spoken callouts on this device' },
    { value: 'en', label: 'English', tip: 'Calls actions and tiles in English' },
    { value: 'yue', label: '廣東話', tip: 'Calls 上, 碰, 槓, 叫糊, 食糊 and tiles in Cantonese or Mandarin' },
  ];

  const TRACK_OPTIONS: { id: BgmTrack; label: string; sub: string; tip: string }[] = [
    { id: 'kowloon', label: 'Neon Kowloon', sub: 'City synth groove', tip: 'Switch to the Neon Kowloon groove' },
    { id: 'dragon', label: 'Dragon Drum', sub: 'Percussive pulse', tip: 'Switch to the Dragon Drum loop' },
    { id: 'teahouse', label: 'Teahouse Chill', sub: 'Pentatonic pluck', tip: 'Switch to the calm Teahouse pentatonic loop' },
    { id: 'parlour', label: 'Crowded Parlour', sub: 'Ambient room hum', tip: 'Switch to pure Hong Kong parlour ambiance' },
  ];

  const AUDITION_PILLS: { kind: CalloutKind | 'tile'; label: string; tip: string }[] = [
    { kind: 'pong', label: '碰 Pong', tip: 'Audition the Pong callout over the current mix' },
    { kind: 'chow', label: '上 Seong', tip: 'Audition the Chow callout over the current mix' },
    { kind: 'kong', label: '槓 Gong', tip: 'Audition the Kong callout over the current mix' },
    { kind: 'tsumo', label: '自摸 Zi Mo', tip: 'Audition the Self-draw callout over the current mix' },
    { kind: 'tile', label: '五索 5 Bamboo', tip: 'Audition the 5 Bamboo tile callout over the current mix' },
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
    if (patch.mode && patch.mode !== 'off' && mixStatusMsg.includes('Turn Voice Callouts on')) {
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
      setMixStatus('Sound is muted in app Settings — unmute to preview callouts.', true);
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
      setMixStatus('Turn Voice Callouts on above to audition callouts over the mix.', true);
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
  <!-- Section 1: Voice Callouts -->
  <section class="sec" aria-label="Voice Callouts">
    <div class="field">
      <span class="lbl">Voice Callouts (this device)</span>
      <Segmented
        label="Voice callout language"
        options={MODE_OPTIONS}
        bind:value={() => prefs.mode, (m) => update({ mode: m })}
      />
    </div>

    {#if !settings.sound}
      <p class="note warn">Sound is muted in app Settings — unmute to hear callouts and music.</p>
    {/if}

    {#if prefs.mode !== 'off'}
      <label class="field">
        <span class="lbl">Voice style</span>
        <select
          class="sel"
          value={prefs.style}
          data-tip="Choose whether callouts use your device voice, your recordings, or an installed natural studio pack"
          onchange={(e) => selectStyle((e.currentTarget as HTMLSelectElement).value as VoiceStyle)}
        >
          <option value="device">Device voice</option>
          <option value="custom">{customStyleLabel}</option>
          <option value="studio">{studioStyleLabel}</option>
        </select>
      </label>

      {#if prefs.style === 'studio' && studioAvailable === false}
        <p class="note">
          Natural studio pack is not installed yet — falling back to your device voice. Hosts can generate a drop-in pack with <code>scripts/gen-natural-voices.py</code>.
        </p>
      {/if}

      {#if prefs.style === 'custom' && recordedSlots.length === 0}
        <p class="note">
          No custom recordings saved yet — record or upload clips below, or callouts will fall back to your device voice.
        </p>
      {/if}

      {#if prefs.style === 'device'}
        {#if prefs.mode === 'yue'}
          <label class="field">
            <span class="lbl">Chinese accent (廣東話 / 普通話)</span>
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
                No HK Cantonese voice detected on this device — falling back to ZH Mandarin.
              {:else}
                No Chinese voice detected on this device — record your own clips below or install a natural studio pack.
              {/if}
            </p>
          {:else if prefs.yueAccent === 'zh' && !catalog.hasMandarin}
            <p class="note">
              {#if catalog.hasCantonese}
                No ZH Mandarin voice detected on this device — falling back to HK Cantonese.
              {:else}
                No Chinese voice detected on this device — record your own clips below or install a natural studio pack.
              {/if}
            </p>
          {/if}
        {:else if prefs.mode === 'en'}
          <label class="field">
            <span class="lbl">English device voice</span>
            <select
              class="sel"
              value={prefs.enVoice}
              data-tip="Pick a specific English voice installed on your device, or leave on Auto"
              onchange={(e) => update({ enVoice: (e.currentTarget as HTMLSelectElement).value })}
            >
              <option value="">Auto (Best)</option>
              {#each catalog.en as v (v.voiceURI)}
                <option value={v.voiceURI}>{v.name} ({v.lang})</option>
              {/each}
            </select>
          </label>
        {/if}

        <details class="drawer">
          <summary class="drawer-sum">Fine-tune device voice</summary>
          <div class="drawer-body">
            <div class="sliders">
              <label class="field">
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

              <label class="field">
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
              <label class="check-row">
                <input
                  type="checkbox"
                  checked={showAllVoices}
                  data-tip="Show every voice exposed by your operating system instead of just the best matches"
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

      <div class="inline-row">
        <div class="field grow">
          <span class="lbl">Call out played tiles</span>
          <span class="sub">Announce each discarded tile as it hits the pond</span>
        </div>
        <button
          type="button"
          class="toggle-btn"
          class:on={prefs.announceTiles}
          aria-pressed={prefs.announceTiles}
          data-no-hold=""
          data-tip="Toggle spoken announcements for discarded tiles"
          onclick={() => update({ announceTiles: !prefs.announceTiles })}
        >
          {prefs.announceTiles ? 'On' : 'Off'}
        </button>
      </div>
    {/if}
  </section>

  <!-- Section 2: Live Audio Mixer & Preview Studio -->
  <section class="sec bgm-sec" aria-label="Background Music and Parlour Ambiance">
    <div class="inline-row">
      <div class="field grow">
        <span class="lbl">Background Music &amp; Parlour Ambiance</span>
        <span class="sub">Ducks automatically under callouts and tile drops</span>
      </div>
      <button
        type="button"
        class="toggle-btn"
        class:on={bgmPrefs.enabled}
        aria-pressed={bgmPrefs.enabled}
        data-no-hold=""
        data-tip="Turn background music and parlour ambiance on or off during matches"
        onclick={toggleBgm}
      >
        {bgmPrefs.enabled ? 'Music On' : 'Music Off'}
      </button>
    </div>

    <button
      type="button"
      class="preview-btn"
      class:live={previewing}
      aria-pressed={previewing}
      data-no-hold=""
      data-tip="Preview your music, parlour chatter, and callouts together right here"
      onclick={togglePreview}
    >
      {previewing ? '⏹ Stop preview' : '▶ Preview mix'}
    </button>

    <div class="track-grid" role="group" aria-label="Music track">
      {#each TRACK_OPTIONS as t (t.id)}
        <button
          type="button"
          class="track-btn"
          class:on={bgmPrefs.track === t.id}
          aria-pressed={bgmPrefs.track === t.id}
          data-no-hold=""
          data-tip={t.tip}
          onclick={() => selectTrack(t.id)}
        >
          <span class="track-name">{t.label}</span>
          <span class="track-sub">{t.sub}</span>
        </button>
      {/each}
    </div>

    <label class="field">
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
        <div class="inline-row">
          <div class="field grow">
            <span class="lbl">Mix crowded parlour chatter</span>
            <span class="sub">Layer subtle Hong Kong room murmur beneath the track</span>
          </div>
          <button
            type="button"
            class="toggle-btn"
            class:on={bgmPrefs.chatter}
            aria-pressed={bgmPrefs.chatter}
            data-no-hold=""
            data-tip="Layer ambient mahjong parlour chatter underneath the music"
            onclick={toggleChatter}
          >
            {bgmPrefs.chatter ? 'On' : 'Off'}
          </button>
        </div>

        <label class="field">
          <span class="row-lbl"><span>Chatter volume</span><b>{Math.round(bgmPrefs.chatterVolume * 100)}%</b></span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={bgmPrefs.chatterVolume}
            data-tip="Adjust parlour chatter level in real time"
            oninput={(e) => setChatterVol(Number((e.currentTarget as HTMLInputElement).value))}
          />
        </label>
      </div>
    {/if}

    <div class="field">
      <span class="lbl">Audition callouts over the mix</span>
      {#if prefs.mode === 'off'}
        <span class="sub">Turn Voice Callouts on above to audition callouts over the mix.</span>
      {/if}
      <div class="tests">
        {#each AUDITION_PILLS as t (t.kind)}
          <button
            type="button"
            class="pill-btn"
            data-no-hold=""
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
  </section>

  <!-- Section 3: Record / Upload Your Own Voice -->
  <details class="drawer">
    <summary class="drawer-sum">
      Record / Upload Your Own Voice
      {#if recordedSlots.length > 0}
        <span class="sum-badge">{recordedSlots.length}/8</span>
      {/if}
    </summary>
    <div class="drawer-body">
      <p class="hint">
        Record your own callouts (up to 2.5s, auto-trimmed) or upload audio files from your device.
      </p>

      {#if !canRecord}
        <p class="note">Microphone recording is unavailable in this browser — you can still upload audio files.</p>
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
                  data-no-hold=""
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
                data-no-hold=""
                data-tip={`Play your saved clip for ${row.label}`}
                onclick={() => playSlot(row.slot)}
              >
                Play
              </button>
              <button
                type="button"
                class="act-btn"
                disabled={busySlot === row.slot || isRec}
                data-no-hold=""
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
                  data-no-hold=""
                  data-tip={`Download your saved clip for ${row.label}`}
                  onclick={() => handleDownload(row.slot)}
                >
                  Download
                </button>
                <button
                  type="button"
                  class="act-btn danger"
                  disabled={busySlot === row.slot || isRec}
                  data-no-hold=""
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
          data-no-hold=""
          data-tip="Delete all custom voice recordings stored on this device"
          onclick={handleClearAll}
        >
          Clear all recordings
        </button>
      {/if}

      <p class="hint">
        Host tip: generate a drop-in natural neural studio pack with <code>scripts/gen-natural-voices.py</code>.
      </p>
    </div>
  </details>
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
  .voice-panel { display: grid; gap: var(--s-3); }
  .voice-panel :global(.seg button) {
    font-size: clamp(0.8rem, 2.6vw, 0.94rem);
    line-height: 1.15;
    padding: var(--s-1) var(--s-2);
  }
  .sec { display: grid; gap: var(--s-3); }
  .bgm-sec {
    padding-top: var(--s-3);
    border-top: 1px solid var(--line);
  }
  .inline-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--s-3);
  }
  .grow { flex: 1 1 auto; min-width: 0; }
  .field { display: grid; gap: var(--s-1); }
  .lbl, .row-lbl {
    font-size: 0.88rem;
    font-weight: 700;
    color: var(--text-dim);
  }
  .sub, .hint {
    margin: 0;
    font-size: 0.8rem;
    color: var(--text-faint);
    line-height: 1.35;
  }
  .hint code, .note code {
    font-size: 0.8rem;
    padding: 0 4px;
    border-radius: var(--r-sm);
    background: var(--surface);
    color: var(--text);
  }
  .row-lbl { display: flex; justify-content: space-between; align-items: baseline; }
  .row-lbl b { color: var(--accent); font-family: var(--font-display); }
  .sel {
    width: 100%;
    min-height: var(--tap-sm);
    padding: 0 var(--s-3);
    border-radius: var(--r-md);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    font: 600 0.95rem var(--font-body);
  }
  .sum-badge {
    display: inline-flex;
    align-items: center;
    padding: 2px var(--s-2);
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-mahjong) 20%, var(--surface));
    color: var(--c-mahjong);
    font-size: 0.8rem;
    font-weight: 700;
  }
  .toggle-btn {
    flex: none;
    min-height: var(--tap-min);
    padding: 0 var(--s-3);
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text-dim);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.86rem;
    cursor: pointer;
    touch-action: manipulation;
    white-space: nowrap;
  }
  .toggle-btn.on {
    border-color: var(--c-mahjong);
    background: color-mix(in srgb, var(--c-mahjong) 18%, var(--surface));
    color: var(--text);
  }
  .toggle-btn:active { transform: scale(0.97); }
  .preview-btn {
    width: 100%;
    min-height: var(--tap-md);
    padding: 0 var(--s-4);
    border-radius: var(--r-pill);
    border: 1.5px solid var(--c-mahjong);
    background: color-mix(in srgb, var(--c-mahjong) 20%, var(--surface));
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.95rem;
    cursor: pointer;
    touch-action: manipulation;
    transition: background var(--dur-fast) ease, border-color var(--dur-fast) ease, transform var(--dur-fast) var(--ease-out);
  }
  .preview-btn.live {
    border-color: var(--c-bad);
    background: color-mix(in srgb, var(--c-bad) 20%, var(--surface));
  }
  .preview-btn:active { transform: scale(0.98); }
  .track-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s-2);
  }
  .track-btn {
    display: grid;
    gap: 2px;
    text-align: left;
    min-height: var(--tap-md);
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text-dim);
    cursor: pointer;
    touch-action: manipulation;
    transition: border-color var(--dur-fast) ease, background var(--dur-fast) ease, transform var(--dur-fast) var(--ease-out);
  }
  .track-btn.on {
    border-color: var(--c-mahjong);
    background: color-mix(in srgb, var(--c-mahjong) 18%, var(--surface));
    color: var(--text);
  }
  .track-btn:active { transform: scale(0.98); }
  .track-name {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.9rem;
    line-height: 1.2;
  }
  .track-sub {
    font-size: 0.8rem;
    color: var(--text-faint);
    line-height: 1.2;
  }
  .track-btn.on .track-sub {
    color: var(--text-dim);
  }
  .chatter-box {
    display: grid;
    gap: var(--s-2);
    padding: var(--s-3);
    border-radius: var(--r-md);
    border: 1px solid var(--line);
    background: var(--bg-raised);
  }
  .check-row {
    display: flex;
    align-items: center;
    gap: var(--s-2);
    min-height: var(--tap-min);
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--text-dim);
    cursor: pointer;
  }
  .check-row input[type='checkbox'] {
    width: 18px;
    height: 18px;
    accent-color: var(--accent);
    flex: none;
  }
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
    padding: var(--s-2) var(--s-3);
    font-size: 0.9rem;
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
    gap: var(--s-3);
    padding: 0 var(--s-3) var(--s-3);
  }
  .sliders {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s-3);
  }
  input[type='range'] {
    width: 100%;
    accent-color: var(--accent);
    min-height: 36px;
  }
  .tests {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s-2);
  }
  .pill-btn {
    flex: 1 1 auto;
    min-height: var(--tap-min);
    padding: 0 var(--s-3);
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.88rem;
    cursor: pointer;
    touch-action: manipulation;
  }
  .pill-btn:active { transform: scale(0.96); }
  .clip-list { display: grid; gap: var(--s-2); }
  .clip-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    flex-wrap: wrap;
    padding: var(--s-2);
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
    min-width: 112px;
  }
  .dot {
    width: 9px;
    height: 9px;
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
    font-size: 0.88rem;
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
    font-size: 0.85rem;
    line-height: 1.35;
  }
  .note.warn {
    background: color-mix(in srgb, var(--c-pass) 16%, var(--surface));
    color: var(--text);
  }
  @media (max-width: 420px) {
    .sliders { grid-template-columns: 1fr; }
    .inline-row { align-items: flex-start; flex-wrap: wrap; }
  }
</style>
