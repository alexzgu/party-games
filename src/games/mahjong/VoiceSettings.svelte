<script lang="ts">
  import Segmented from '../../components/Segmented.svelte';
  import { settings } from '../../lib/settings.svelte';
  import { unlockAudio } from '../../lib/sound';
  import {
    MAX_PITCH,
    MAX_RATE,
    MIN_PITCH,
    MIN_RATE,
    listVoices,
    loadVoice,
    onVoicesChanged,
    playMahjongCue,
    saveVoice,
    subscribeVoice,
    type CalloutKind,
    type VoiceCatalog,
    type VoiceMode,
    type VoicePrefs,
  } from './voice';

  let prefs = $state<VoicePrefs>(loadVoice());
  let catalog = $state<VoiceCatalog>(listVoices());

  $effect(() => {
    const refresh = () => {
      catalog = listVoices();
    };
    refresh();
    const stopVoices = onVoicesChanged(refresh);
    const stopPrefs = subscribeVoice((next) => {
      prefs = next;
    });
    return () => {
      stopVoices();
      stopPrefs();
    };
  });

  const MODE_OPTIONS: { value: VoiceMode; label: string; tip: string }[] = [
    { value: 'off', label: 'Off', tip: 'Chimes only, no spoken callouts on this device' },
    { value: 'en', label: 'English', tip: 'Calls Chow, Pong, Kong and Mahjong in English' },
    { value: 'yue', label: '廣東話', tip: 'Calls 上, 碰, 槓, 食糊 and 自摸 in Cantonese' },
    { value: 'both', label: 'Both', tip: 'Calls each action in Cantonese followed by English' },
  ];

  const TEST_BUTTONS: { kind: CalloutKind; label: string; tip: string }[] = [
    { kind: 'pong', label: '碰！ Pong', tip: 'Preview the Pong voice callout' },
    { kind: 'win', label: '食糊！ Mahjong', tip: 'Preview the Mahjong win voice callout' },
    { kind: 'tsumo', label: '自摸！ Self-draw', tip: 'Preview the Self-draw voice callout' },
  ];

  function update(patch: Partial<VoicePrefs>) {
    prefs = saveVoice(patch);
  }

  function preview(kind: CalloutKind) {
    unlockAudio();
    playMahjongCue(kind);
  }
</script>

<div class="voice-panel">
  <div class="field">
    <span class="lbl">Callout language (this device)</span>
    <Segmented
      label="Voice callout language"
      options={MODE_OPTIONS}
      bind:value={() => prefs.mode, (m) => update({ mode: m })}
    />
  </div>

  {#if !settings.sound}
    <p class="note warn">Sound is muted in app Settings — unmute to hear chimes and voices.</p>
  {/if}

  {#if prefs.mode !== 'off'}
    {#if (prefs.mode === 'en' || prefs.mode === 'both') && catalog.en.length > 0}
      <label class="field">
        <span class="lbl">English voice</span>
        <select
          class="sel"
          value={prefs.enVoice}
          onchange={(e) => update({ enVoice: (e.currentTarget as HTMLSelectElement).value })}
        >
          <option value="">Auto (best English voice)</option>
          {#each catalog.en as v (v.voiceURI)}
            <option value={v.voiceURI}>{v.name} ({v.lang})</option>
          {/each}
        </select>
      </label>
    {/if}

    {#if prefs.mode === 'yue' || prefs.mode === 'both'}
      {#if catalog.yue.length > 0}
        <label class="field">
          <span class="lbl">Cantonese voice (廣東話)</span>
          <select
            class="sel"
            value={prefs.yueVoice}
            onchange={(e) => update({ yueVoice: (e.currentTarget as HTMLSelectElement).value })}
          >
            <option value="">Auto ({catalog.hasCantonese ? 'best Cantonese voice' : 'best Chinese voice'})</option>
            {#each catalog.yue as v (v.voiceURI)}
              <option value={v.voiceURI}>{v.name} ({v.lang})</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if !catalog.hasCantonese}
        <p class="note">
          No Cantonese OS voice detected on this device — {catalog.yue.length > 0
            ? 'using the closest Chinese voice available, plus chimes.'
            : 'chimes will play instead until a Cantonese voice is installed.'}
        </p>
      {/if}
    {/if}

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

    <div class="field">
      <span class="lbl">Test callout</span>
      <div class="tests">
        {#each TEST_BUTTONS as t (t.kind)}
          <button
            type="button"
            class="tbtn"
            data-no-hold=""
            data-tip={t.tip}
            onclick={() => preview(t.kind)}
          >
            🔊 {t.label}
          </button>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .voice-panel { display: grid; gap: var(--s-3); }
  .field { display: grid; gap: var(--s-1); }
  .lbl, .row-lbl {
    font-size: 0.88rem;
    font-weight: 700;
    color: var(--text-dim);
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
  .tbtn {
    flex: 1 1 auto;
    min-height: var(--tap-min);
    padding: 0 var(--s-3);
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.9rem;
    cursor: pointer;
    touch-action: manipulation;
  }
  .tbtn:active { transform: scale(0.96); }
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
  }
</style>
