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
    type VoicePersona,
    type VoicePrefs,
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
  let recordedSlots = $state<ClipSlot[]>([]);
  let recordingSlot = $state<ClipSlot | null>(null);
  let busySlot = $state<ClipSlot | null>(null);
  let statusMsg = $state<string>('');
  let statusError = $state<boolean>(false);
  let uploadTarget = $state<ClipSlot | null>(null);
  let fileInput: HTMLInputElement | null = null;
  let playGen = 0;

  const canRecord = isRecordingSupported();
  const hiddenCount = $derived(
    Math.max(0, catalog.totalRawCount - (catalog.en.length + catalog.yue.length)),
  );

  function refreshVoices(includeAll = showAllVoices) {
    catalog = listVoices(undefined, { includeAll });
  }

  $effect(() => {
    const onVoiceList = () => refreshVoices();
    const refreshClips = () => {
      void listClips().then((slots) => {
        recordedSlots = slots;
      });
    };
    refreshVoices();
    refreshClips();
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
      stopVoices();
      stopPrefs();
      stopBgm();
      stopClips();
      stopActiveRecording();
      stopActiveClip();
      mahjongBgm.unduck();
    };
  });

  const MODE_OPTIONS: { value: VoiceMode; label: string; tip: string }[] = [
    { value: 'off', label: 'Off', tip: 'Silence spoken callouts on this device' },
    { value: 'en', label: 'EN', tip: 'Calls actions and tiles in English' },
    { value: 'yue', label: '廣東話', tip: 'Calls 上, 碰, 槓, 叫糊, 食糊 and tiles in Cantonese' },
    { value: 'both', label: 'Both', tip: 'Calls actions in Cantonese then English; tiles in Cantonese' },
  ];

  const PERSONA_OPTIONS: { value: VoicePersona; label: string; tip: string }[] = [
    { value: 'vocaloid', label: 'Vocaloid', tip: 'Bright synthesized anime-style voice pack' },
    { value: 'arcade', label: 'Arcade', tip: 'Crisp retro mahjong arcade announcer' },
    { value: 'pa', label: 'Parlour PA', tip: 'Warm Hong Kong parlour intercom voice' },
    { value: 'os', label: 'Device', tip: 'Use your device built-in text-to-speech voices' },
  ];

  const TRACK_OPTIONS: { id: BgmTrack; label: string; sub: string; tip: string }[] = [
    { id: 'kowloon', label: 'Neon Kowloon', sub: 'City synth groove', tip: 'Play the Neon Kowloon ambient groove' },
    { id: 'dragon', label: 'Dragon Drum', sub: 'Percussive pulse', tip: 'Play the rhythmic Dragon Drum loop' },
    { id: 'teahouse', label: 'Teahouse Chill', sub: 'Pentatonic pluck', tip: 'Play the calm Teahouse pentatonic loop' },
    { id: 'parlour', label: 'Crowded Parlour', sub: 'Ambient room hum', tip: 'Play pure Hong Kong parlour ambiance' },
  ];

  const PREVIEW_PILLS: { kind: CalloutKind | 'tile'; label: string; tip: string }[] = [
    { kind: 'pong', label: '碰 Pong', tip: 'Preview the Pong voice callout' },
    { kind: 'tsumo', label: '自摸 Zi Mo', tip: 'Preview the Self-draw voice callout' },
    { kind: 'tile', label: '五索 5 Bamboo', tip: 'Preview the 5 Bamboo tile callout' },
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

  function update(patch: Partial<VoicePrefs>) {
    prefs = saveVoice(patch);
  }

  function selectPersona(next: VoicePersona) {
    update({ persona: next });
    unlockAudio();
    unlockMahjongSpeech();
    if (settings.sound) {
      void playCallout('pong', { persona: next });
    } else {
      setStatus('Sound is muted in app Settings — unmute to preview callouts.', true);
    }
  }

  function hasRecorded(slot: ClipSlot): boolean {
    return recordedSlots.includes(slot);
  }

  function preview(target: CalloutKind | 'tile') {
    if (!settings.sound) {
      setStatus('Sound is muted in app Settings — unmute to preview callouts.', true);
      return;
    }
    unlockAudio();
    unlockMahjongSpeech();
    if (target === 'tile') {
      void playTileCallout(22, { announceTiles: true });
    } else {
      void playCallout(target);
    }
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
      <div class="field">
        <span class="lbl">Voice Style</span>
        <Segmented
          label="Voice style persona"
          options={PERSONA_OPTIONS}
          bind:value={() => prefs.persona, (next) => selectPersona(next)}
        />
      </div>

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

      <div class="field">
        <span class="lbl">Quick test</span>
        <div class="tests">
          {#each PREVIEW_PILLS as t (t.kind)}
            <button
              type="button"
              class="pill-btn"
              data-no-hold=""
              data-tip={t.tip}
              onclick={() => preview(t.kind)}
            >
              {t.label}
            </button>
          {/each}
        </div>
      </div>

      {#if recordedSlots.length > 0}
        <div class="clip-toggle-row">
          <span class="clip-badge">{recordedSlots.length}/8 recorded</span>
          <button
            type="button"
            class="toggle-btn"
            class:on={prefs.useCustomClips}
            aria-pressed={prefs.useCustomClips}
            data-no-hold=""
            data-tip="Use your recorded or uploaded voice clips before built-in or device voices"
            onclick={() => update({ useCustomClips: !prefs.useCustomClips })}
          >
            Use my recordings ({recordedSlots.length}/8)
          </button>
        </div>
      {/if}

      {#if prefs.persona === 'os'}
        {#if (prefs.mode === 'en' || prefs.mode === 'both') && catalog.en.length > 0}
          <label class="field">
            <span class="lbl">English device voice</span>
            <select
              class="sel"
              value={prefs.enVoice}
              onchange={(e) => update({ enVoice: (e.currentTarget as HTMLSelectElement).value })}
            >
              <option value="">Auto (best English voice)</option>
              {#each catalog.enGroups as group (group.label)}
                <optgroup label={group.label}>
                  {#each group.voices as v (v.voiceURI)}
                    <option value={v.voiceURI}>{v.name} ({v.lang})</option>
                  {/each}
                </optgroup>
              {/each}
            </select>
          </label>
        {/if}

        {#if prefs.mode === 'yue' || prefs.mode === 'both'}
          {#if catalog.yue.length > 0}
            <label class="field">
              <span class="lbl">Cantonese device voice (廣東話)</span>
              <select
                class="sel"
                value={prefs.yueVoice}
                onchange={(e) => update({ yueVoice: (e.currentTarget as HTMLSelectElement).value })}
              >
                <option value="">Auto ({catalog.hasCantonese ? 'best Cantonese voice' : 'best Chinese voice'})</option>
                {#each catalog.yueGroups as group (group.label)}
                  <optgroup label={group.label}>
                    {#each group.voices as v (v.voiceURI)}
                      <option value={v.voiceURI}>{v.name} ({v.lang})</option>
                    {/each}
                  </optgroup>
                {/each}
              </select>
            </label>
          {/if}
          {#if !catalog.hasCantonese}
            <p class="note">
              No Cantonese OS voice detected on this device — {catalog.yue.length > 0
                ? 'using the closest Chinese voice available.'
                : 'try a built-in voice style or record your own clips below.'}
            </p>
          {/if}
        {/if}

        <details class="drawer">
          <summary class="drawer-sum">Fine-tune OS voice</summary>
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
                  oninput={(e) => update({ pitch: Number((e.currentTarget as HTMLInputElement).value) })}
                />
              </label>
            </div>

            {#if hiddenCount > 0 || showAllVoices}
              <label class="check-row">
                <input
                  type="checkbox"
                  checked={showAllVoices}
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
  </section>

  <!-- Section 2: Record / Upload Your Own Voice -->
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
    </div>
  </details>

  <!-- Section 3: Background Music & Ambiance -->
  <section class="sec bgm-sec" aria-label="Background Music and Ambiance">
    <div class="inline-row">
      <div class="field grow">
        <span class="lbl">Background Music &amp; Ambiance</span>
        <span class="sub">Ducks automatically under callouts and tile drops</span>
      </div>
      <button
        type="button"
        class="toggle-btn"
        class:on={bgmPrefs.enabled}
        aria-pressed={bgmPrefs.enabled}
        data-no-hold=""
        data-tip="Toggle background music and parlour ambiance on this device"
        onclick={toggleBgm}
      >
        {bgmPrefs.enabled ? 'Music On' : 'Music Off'}
      </button>
    </div>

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
      <span class="row-lbl"><span>Volume</span><b>{Math.round(bgmPrefs.volume * 100)}%</b></span>
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        value={bgmPrefs.volume}
        oninput={(e) => setBgmVol(Number((e.currentTarget as HTMLInputElement).value))}
      />
    </label>

    {#if bgmPrefs.track !== 'parlour'}
      <div class="chatter-box">
        <div class="inline-row">
          <div class="field grow">
            <span class="lbl">Mix parlour chatter</span>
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

        {#if bgmPrefs.chatter}
          <label class="field">
            <span class="row-lbl"><span>Chatter level</span><b>{Math.round(bgmPrefs.chatterVolume * 100)}%</b></span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={bgmPrefs.chatterVolume}
              oninput={(e) => setChatterVol(Number((e.currentTarget as HTMLInputElement).value))}
            />
          </label>
        {/if}
      </div>
    {/if}
  </section>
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
  .clip-toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    flex-wrap: wrap;
  }
  .clip-badge, .sum-badge {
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
