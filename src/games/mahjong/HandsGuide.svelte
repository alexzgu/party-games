<script lang="ts">
  // Visual Hong Kong Old Style Mahjong hand & scoring reference using miniature Tile art.
  import Tile from './Tile.svelte';

  type GuideTab = 'basics' | 'scoring' | 'limit';

  interface TileGroup {
    tiles: readonly number[];
  }

  interface HandEntry {
    id: string;
    fan: number;
    badge: string;
    name: string;
    hanzi: string;
    tagline: string;
    groups: readonly TileGroup[];
    freshIndex?: { group: number; tile: number };
    tight?: boolean;
  }

  let { minFan = 0 }: { minFan?: number } = $props();

  let activeTab = $state<GuideTab>('basics');
  let tabEls: Array<HTMLButtonElement | null> = [];

  function onTabKeydown(e: KeyboardEvent, index: number) {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (index + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    activeTab = TABS[nextIdx].id;
    tabEls[nextIdx]?.focus();
  }

  const minFanStatus = $derived.by(() => {
    if (minFan === 0) return '0+ Fan · Any valid hand wins';
    if (minFan === 1) return '1+ Fan · Needs 1+ bonus';
    if (minFan === 3) return '3+ Fan · HK Old Style';
    return `${minFan}+ Fan · Needs ${minFan}+ Fan`;
  });

  const TABS: readonly { id: GuideTab; label: string; tip: string }[] = [
    { id: 'basics', label: 'Basics', tip: 'How to form a winning hand and payout scale' },
    { id: 'scoring', label: '1–7 Fan', tip: 'Standard scoring hands worth 1 to 7 Fan' },
    { id: 'limit', label: 'Limit (13)', tip: 'Rare jackpot Limit hands worth 13 Fan' },
  ];

  const FORMULA_GROUPS: readonly { label: string; tiles: readonly number[] }[] = [
    { label: 'Chow', tiles: [0, 1, 2] },
    { label: 'Pong', tiles: [15, 15, 15] },
    { label: 'Chow', tiles: [19, 20, 21] },
    { label: 'Pong', tiles: [31, 31, 31] },
    { label: 'Pair', tiles: [22, 22] },
  ];

  const BUILDING_BLOCKS: readonly { name: string; hanzi: string; tagline: string; tiles: readonly number[] }[] = [
    { name: 'Chow', hanzi: '上', tagline: '3 consecutive, same suit', tiles: [0, 1, 2] },
    { name: 'Pong', hanzi: '碰', tagline: '3 identical tiles', tiles: [15, 15, 15] },
    { name: 'Kong', hanzi: '槓', tagline: '4 identical + bonus draw', tiles: [31, 31, 31, 31] },
    { name: 'Pair', hanzi: '眼', tagline: '2 identical tiles', tiles: [22, 22] },
  ];

  const WIN_RULES: readonly { name: string; hanzi: string; text: string }[] = [
    { name: 'Self-Draw', hanzi: '自摸', text: 'Win on your own draw (+1 Fan, all 3 opponents pay).' },
    { name: 'Discard Win', hanzi: '食糊', text: 'Claim another player’s discard (only discarder pays).' },
    { name: 'Ready Hand', hanzi: '叫糊', text: 'One tile away from a valid winning hand (Tenpai).' },
  ];

  const PAYOUT_SCALE: readonly { fan: string; pts: string }[] = [
    { fan: '0', pts: '8' },
    { fan: '1', pts: '16' },
    { fan: '2', pts: '32' },
    { fan: '3', pts: '64' },
    { fan: '4', pts: '128' },
    { fan: '7', pts: '256' },
    { fan: '10+', pts: '384' },
  ];

  const SCORING_HANDS: readonly HandEntry[] = [
    {
      id: 'dragons',
      fan: 1,
      badge: '+1',
      name: 'Dragon Pong',
      hanzi: '紅中 / 發財 / 白板',
      tagline: 'Pong of Red, Green, or White',
      groups: [{ tiles: [31, 31, 31] }, { tiles: [32, 32, 32] }, { tiles: [33, 33, 33] }],
    },
    {
      id: 'winds',
      fan: 1,
      badge: '+1',
      name: 'Seat / Round Wind',
      hanzi: '門風 / 圈風',
      tagline: 'Pong of your or round wind',
      groups: [{ tiles: [27, 27, 27] }, { tiles: [28, 28, 28] }],
    },
    {
      id: 'all-chows',
      fan: 1,
      badge: '+1',
      name: 'All Chows',
      hanzi: '平糊',
      tagline: '4 sequences, plain pair',
      groups: [{ tiles: [0, 1, 2] }, { tiles: [11, 12, 13] }, { tiles: [21, 22, 23] }, { tiles: [5, 6, 7] }, { tiles: [15, 15] }],
      tight: true,
    },
    {
      id: 'all-simples',
      fan: 1,
      badge: '+1',
      name: 'All Simples',
      hanzi: '斷么九',
      tagline: 'Only numbered 2–8 tiles',
      groups: [{ tiles: [1, 2, 3] }, { tiles: [11, 12, 13] }, { tiles: [20, 21, 22] }, { tiles: [14, 14, 14] }, { tiles: [4, 4] }],
      tight: true,
    },
    {
      id: 'concealed',
      fan: 1,
      badge: '+1',
      name: 'Concealed Hand',
      hanzi: '門前清',
      tagline: 'No open melds claimed',
      groups: [{ tiles: [0, 1, 2] }, { tiles: [12, 13, 14] }, { tiles: [22, 23, 24] }, { tiles: [31, 31, 31] }, { tiles: [10, 10] }],
      tight: true,
    },
    {
      id: 'self-draw',
      fan: 1,
      badge: '+1',
      name: 'Self-Draw',
      hanzi: '自摸',
      tagline: 'Draw your own winning tile',
      groups: [{ tiles: [1, 2, 3] }, { tiles: [12, 13, 14] }, { tiles: [22, 23, 24] }, { tiles: [15, 15, 15] }, { tiles: [4, 4] }],
      freshIndex: { group: 4, tile: 1 },
      tight: true,
    },
    {
      id: 'situational',
      fan: 1,
      badge: '+1',
      name: 'Last Tile / Kong / Rob',
      hanzi: '海底 / 槓上 / 搶槓',
      tagline: 'Wall end, kong draw, or rob',
      groups: [{ tiles: [31, 31, 31, 31] }, { tiles: [4, 4] }],
      freshIndex: { group: 1, tile: 1 },
    },
    {
      id: 'all-pongs',
      fan: 3,
      badge: '+3',
      name: 'All Pongs',
      hanzi: '對對糊',
      tagline: '4 triplets and 1 pair',
      groups: [{ tiles: [1, 1, 1] }, { tiles: [12, 12, 12] }, { tiles: [22, 22, 22] }, { tiles: [31, 31, 31] }, { tiles: [15, 15] }],
      tight: true,
    },
    {
      id: 'half-flush',
      fan: 3,
      badge: '+3',
      name: 'Half Flush',
      hanzi: '混一色',
      tagline: 'One suit plus honor tiles',
      groups: [{ tiles: [0, 1, 2] }, { tiles: [4, 4, 4] }, { tiles: [6, 7, 8] }, { tiles: [27, 27, 27] }, { tiles: [31, 31] }],
      tight: true,
    },
    {
      id: 'seven-pairs',
      fan: 4,
      badge: '+4',
      name: 'Seven Pairs',
      hanzi: '七對子',
      tagline: '7 concealed pairs',
      groups: [
        { tiles: [0, 0] },
        { tiles: [4, 4] },
        { tiles: [10, 10] },
        { tiles: [14, 14] },
        { tiles: [19, 19] },
        { tiles: [24, 24] },
        { tiles: [31, 31] },
      ],
      tight: true,
    },
    {
      id: 'mixed-term-honor',
      fan: 4,
      badge: '+4',
      name: 'Mixed Terminals & Honors',
      hanzi: '混么九',
      tagline: 'Only 1s, 9s, and honors',
      groups: [{ tiles: [0, 0, 0] }, { tiles: [8, 8, 8] }, { tiles: [17, 17, 17] }, { tiles: [27, 27, 27] }, { tiles: [31, 31] }],
      tight: true,
    },
    {
      id: 'small-three-dragons',
      fan: 5,
      badge: '+5',
      name: 'Small Three Dragons',
      hanzi: '小三元',
      tagline: '2 dragon pongs + 1 pair',
      groups: [{ tiles: [31, 31, 31] }, { tiles: [32, 32, 32] }, { tiles: [33, 33] }, { tiles: [1, 2, 3] }, { tiles: [12, 13, 14] }],
      tight: true,
    },
    {
      id: 'small-four-winds',
      fan: 6,
      badge: '+6',
      name: 'Small Four Winds',
      hanzi: '小四喜',
      tagline: '3 wind pongs + 1 pair',
      groups: [{ tiles: [27, 27, 27] }, { tiles: [28, 28, 28] }, { tiles: [29, 29, 29] }, { tiles: [30, 30] }, { tiles: [1, 2, 3] }],
      tight: true,
    },
    {
      id: 'pure-suit',
      fan: 7,
      badge: '+7',
      name: 'Pure Suit',
      hanzi: '清一色',
      tagline: 'One numbered suit only',
      groups: [{ tiles: [0, 1, 2] }, { tiles: [3, 4, 5] }, { tiles: [5, 6, 7] }, { tiles: [8, 8, 8] }, { tiles: [2, 2] }],
      tight: true,
    },
  ];

  const LIMIT_HANDS: readonly HandEntry[] = [
    {
      id: 'thirteen-orphans',
      fan: 13,
      badge: '13',
      name: 'Thirteen Orphans',
      hanzi: '十三么',
      tagline: 'All 13 terminals & honors + 1 pair',
      groups: [
        { tiles: [0, 8, 9, 17, 18, 26] },
        { tiles: [27, 28, 29, 30] },
        { tiles: [31, 32, 33] },
        { tiles: [31] },
      ],
      freshIndex: { group: 3, tile: 0 },
      tight: true,
    },
    {
      id: 'nine-gates',
      fan: 13,
      badge: '13',
      name: 'Nine Gates',
      hanzi: '九蓮寶燈',
      tagline: 'Concealed 111–2345678–999 + 1',
      groups: [{ tiles: [0, 0, 0] }, { tiles: [1, 2, 3, 4, 5, 6, 7] }, { tiles: [8, 8, 8] }, { tiles: [4] }],
      freshIndex: { group: 3, tile: 0 },
      tight: true,
    },
    {
      id: 'big-three-dragons',
      fan: 13,
      badge: '13',
      name: 'Big Three Dragons',
      hanzi: '大三元',
      tagline: 'Pongs of Red, Green & White Dragons',
      groups: [{ tiles: [31, 31, 31] }, { tiles: [32, 32, 32] }, { tiles: [33, 33, 33] }, { tiles: [0, 1, 2] }, { tiles: [13, 13] }],
      tight: true,
    },
    {
      id: 'big-four-winds',
      fan: 13,
      badge: '13',
      name: 'Big Four Winds',
      hanzi: '大四喜',
      tagline: 'Pongs of East, South, West & North',
      groups: [{ tiles: [27, 27, 27] }, { tiles: [28, 28, 28] }, { tiles: [29, 29, 29] }, { tiles: [30, 30, 30] }, { tiles: [4, 4] }],
      tight: true,
    },
    {
      id: 'all-honors',
      fan: 13,
      badge: '13',
      name: 'All Honors',
      hanzi: '字一色',
      tagline: 'Only Winds and Dragons',
      groups: [{ tiles: [27, 27, 27] }, { tiles: [28, 28, 28] }, { tiles: [31, 31, 31] }, { tiles: [32, 32, 32] }, { tiles: [33, 33] }],
      tight: true,
    },
    {
      id: 'all-terminals',
      fan: 13,
      badge: '13',
      name: 'All Terminals',
      hanzi: '清么九',
      tagline: 'Only 1s & 9s, no honors',
      groups: [{ tiles: [0, 0, 0] }, { tiles: [8, 8, 8] }, { tiles: [9, 9, 9] }, { tiles: [17, 17, 17] }, { tiles: [18, 18] }],
      tight: true,
    },
    {
      id: 'four-concealed-pongs',
      fan: 13,
      badge: '13',
      name: 'Four Concealed Pongs',
      hanzi: '坎坎糊',
      tagline: '4 concealed triplets + 1 pair',
      groups: [{ tiles: [1, 1, 1] }, { tiles: [12, 12, 12] }, { tiles: [22, 22, 22] }, { tiles: [31, 31, 31] }, { tiles: [15, 15] }],
      freshIndex: { group: 4, tile: 1 },
      tight: true,
    },
    {
      id: 'four-kongs',
      fan: 13,
      badge: '13',
      name: 'Four Kongs',
      hanzi: '十八羅漢',
      tagline: '4 Kongs + 1 pair (18 tiles)',
      groups: [{ tiles: [0, 0, 0, 0] }, { tiles: [12, 12, 12, 12] }, { tiles: [22, 22, 22, 22] }, { tiles: [31, 31, 31, 31] }, { tiles: [8, 8] }],
      tight: true,
    },
    {
      id: 'heavenly-earthly',
      fan: 13,
      badge: '13',
      name: 'Heavenly / Earthly Hand',
      hanzi: '天糊 / 地糊',
      tagline: 'Win on opening deal or first draw',
      groups: [{ tiles: [0, 1, 2] }, { tiles: [12, 13, 14] }, { tiles: [21, 22, 23] }, { tiles: [31, 31, 31] }, { tiles: [9, 9] }],
      freshIndex: { group: 4, tile: 1 },
      tight: true,
    },
  ];
</script>

<div class="guide">
  <header class="guide-top">
    <div class="min-pill" class:strict={minFan > 0}>
      <span class="dot" aria-hidden="true"></span>
      <span>{minFanStatus}</span>
    </div>

    <div class="tabs" role="tablist" aria-label="Mahjong hand guide sections">
      {#each TABS as tab, i (tab.id)}
        <button
          bind:this={tabEls[i]}
          id="mj-guide-tab-{tab.id}"
          type="button"
          role="tab"
          class="tab"
          class:active={activeTab === tab.id}
          aria-selected={activeTab === tab.id}
          aria-controls="mj-guide-panel-{tab.id}"
          tabindex={activeTab === tab.id ? 0 : -1}
          data-tip={tab.tip}
          onclick={() => (activeTab = tab.id)}
          onkeydown={(e) => onTabKeydown(e, i)}
        >
          {tab.label}
        </button>
      {/each}
    </div>
  </header>

  {#if activeTab === 'basics'}
    <div
      id="mj-guide-panel-basics"
      class="panel"
      role="tabpanel"
      aria-labelledby="mj-guide-tab-basics"
    >
      <div class="card formula-card">
        <div class="formula-head">
          <strong class="formula-title">4 Sets + 1 Pair = 14 tiles</strong>
          <span class="formula-sub">Standard winning hand</span>
        </div>
        <div class="formula-strip tight-tiles" aria-label="Example winning hand of four sets and one pair">
          {#each FORMULA_GROUPS as grp, gi (gi)}
            <div class="formula-group">
              <div class="set">
                {#each grp.tiles as kind, ti (`f-${gi}-${ti}`)}
                  <Tile tile={kind} byKind size="xs" pose="flat" />
                {/each}
              </div>
              <span class="group-label">{grp.label}</span>
            </div>
          {/each}
        </div>
      </div>

      <div class="blocks-grid">
        {#each BUILDING_BLOCKS as block (block.name)}
          <div class="card block-card">
            <div class="card-head">
              <div class="title-row">
                <strong class="name">{block.name}</strong>
                <span class="hanzi">{block.hanzi}</span>
              </div>
              <span class="tagline">{block.tagline}</span>
            </div>
            <div class="set">
              {#each block.tiles as kind, ti (`b-${block.name}-${ti}`)}
                <Tile tile={kind} byKind size="xs" pose="flat" />
              {/each}
            </div>
          </div>
        {/each}
      </div>

      <div class="rules-list">
        {#each WIN_RULES as rule (rule.name)}
          <div class="rule-row">
            <div class="rule-key">
              <strong class="name">{rule.name}</strong>
              <span class="hanzi">{rule.hanzi}</span>
            </div>
            <p class="rule-text">{rule.text}</p>
          </div>
        {/each}
      </div>

      <div class="card payout-card">
        <div class="payout-head">
          <strong class="name">Fan payout scale</strong>
          <span class="tagline">Base points (discard win; self-draw splits 3 ways)</span>
        </div>
        <div class="payout-chips">
          {#each PAYOUT_SCALE as step (step.fan)}
            <div class="payout-chip" class:active-min={minFan > 0 && Number.parseInt(step.fan, 10) >= minFan}>
              <span class="chip-fan">{step.fan}</span>
              <span class="chip-arrow" aria-hidden="true">→</span>
              <strong class="chip-pts">{step.pts}</strong>
            </div>
          {/each}
        </div>
      </div>
    </div>
  {:else if activeTab === 'scoring'}
    <div
      id="mj-guide-panel-scoring"
      class="panel"
      role="tabpanel"
      aria-labelledby="mj-guide-tab-scoring"
    >
      <div class="hands-grid">
        {#each SCORING_HANDS as hand (hand.id)}
          {@const meets = minFan > 0 && hand.fan >= minFan}
          <article class="card hand-card" class:meets>
            <div class="hand-top">
              <span class="fan-badge" class:high={hand.fan >= 5} class:mid={hand.fan >= 3 && hand.fan < 5}>
                {hand.badge}
              </span>
              <div class="hand-meta">
                <div class="title-row">
                  <strong class="name">{hand.name}</strong>
                  <span class="hanzi">{hand.hanzi}</span>
                </div>
                <div class="sub-row">
                  <span class="tagline">{hand.tagline}</span>
                  {#if meets}
                    <span class="meets-pill">Meets {minFan} Fan</span>
                  {/if}
                </div>
              </div>
            </div>
            <div class="tile-strip" class:tight-tiles={hand.tight}>
              {#each hand.groups as grp, gi (gi)}
                <div class="set">
                  {#each grp.tiles as kind, ti (`${hand.id}-${gi}-${ti}`)}
                    <Tile
                      tile={kind}
                      byKind
                      size="xs"
                      pose="flat"
                      fresh={hand.freshIndex?.group === gi && hand.freshIndex?.tile === ti}
                    />
                  {/each}
                </div>
              {/each}
            </div>
          </article>
        {/each}
      </div>
    </div>
  {:else}
    <div
      id="mj-guide-panel-limit"
      class="panel"
      role="tabpanel"
      aria-labelledby="mj-guide-tab-limit"
    >
      <div class="hands-grid limit-grid">
        {#each LIMIT_HANDS as hand (hand.id)}
          <article class="card hand-card limit-card">
            <div class="hand-top">
              <span class="fan-badge limit">{hand.badge}</span>
              <div class="hand-meta">
                <div class="title-row">
                  <strong class="name">{hand.name}</strong>
                  <span class="hanzi">{hand.hanzi}</span>
                </div>
                <span class="tagline">{hand.tagline}</span>
              </div>
            </div>
            <div class="tile-strip tight-tiles">
              {#each hand.groups as grp, gi (gi)}
                <div class="set">
                  {#each grp.tiles as kind, ti (`${hand.id}-${gi}-${ti}`)}
                    <Tile
                      tile={kind}
                      byKind
                      size="xs"
                      pose="flat"
                      fresh={hand.freshIndex?.group === gi && hand.freshIndex?.tile === ti}
                    />
                  {/each}
                </div>
              {/each}
            </div>
          </article>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .guide {
    display: flex;
    flex-direction: column;
    gap: var(--s-3);
    min-width: 0;
    width: 100%;
    color: var(--text);
    font-family: var(--font-body);
  }

  .guide-top {
    display: flex;
    flex-direction: column;
    gap: var(--s-2);
  }

  .min-pill {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    gap: var(--s-2);
    padding: var(--s-1) var(--s-3);
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1px solid var(--line);
    color: var(--text-dim);
    font-size: 0.82rem;
    font-weight: 600;
    line-height: 1.25;
  }

  .min-pill.strict {
    border-color: color-mix(in srgb, var(--c-mahjong) 45%, var(--line));
    background: color-mix(in srgb, var(--c-mahjong) 12%, var(--bg-sunk));
    color: var(--text);
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: var(--r-pill);
    background: var(--c-mahjong);
    flex: none;
  }

  .tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--s-1);
    padding: var(--s-1);
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    border: 1px solid var(--line);
  }

  .tab {
    min-height: var(--tap-min);
    padding: 0 var(--s-2);
    border: 1px solid transparent;
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--text-dim);
    font-family: var(--font-display);
    font-size: 0.88rem;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out);
  }

  .tab:hover {
    color: var(--text);
    background: var(--overlay);
  }

  .tab.active {
    background: var(--surface);
    border-color: color-mix(in srgb, var(--c-mahjong) 52%, var(--line-strong));
    color: var(--text);
    box-shadow: 0 2px 8px color-mix(in srgb, var(--shade) 24%, transparent);
  }

  .tab:focus-visible {
    outline: 2px solid var(--c-mahjong);
    outline-offset: 2px;
  }

  .panel {
    display: flex;
    flex-direction: column;
    gap: var(--s-3);
    min-width: 0;
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: var(--s-2);
    padding: var(--s-3);
    min-width: 0;
    border-radius: var(--r-md);
    background: var(--surface);
    border: 1px solid var(--line);
  }

  .formula-card {
    background: linear-gradient(
      165deg,
      color-mix(in srgb, var(--c-mahjong) 14%, var(--bg-raised)) 0%,
      var(--surface) 100%
    );
    border-color: color-mix(in srgb, var(--c-mahjong) 36%, var(--line));
  }

  .formula-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--s-1) var(--s-2);
  }

  .formula-title {
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: -0.01em;
    color: var(--text);
  }

  .formula-sub {
    font-size: 0.82rem;
    color: var(--text-dim);
  }

  .formula-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--s-2) var(--s-3);
  }

  .formula-group {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--s-1);
  }

  .group-label {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--text-dim);
    line-height: 1.1;
  }

  .blocks-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
    gap: var(--s-2);
  }

  .block-card {
    justify-content: space-between;
    background: var(--bg-raised);
  }

  .card-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--s-1) var(--s-2);
    min-width: 0;
  }

  .name {
    font-family: var(--font-display);
    font-size: 0.92rem;
    font-weight: 800;
    line-height: 1.25;
    color: var(--text);
  }

  .hanzi {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-dim);
    line-height: 1.2;
  }

  .sub-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s-1) var(--s-2);
  }

  .tagline {
    font-size: 0.82rem;
    color: var(--text-dim);
    line-height: 1.3;
  }

  .rules-list {
    display: flex;
    flex-direction: column;
    border-radius: var(--r-md);
    background: var(--bg-raised);
    border: 1px solid var(--line);
    overflow: hidden;
  }

  .rule-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: var(--s-2) var(--s-3);
    border-bottom: 1px solid var(--line);
  }

  .rule-row:last-child {
    border-bottom: none;
  }

  .rule-key {
    display: flex;
    align-items: baseline;
    gap: var(--s-2);
  }

  .rule-text {
    margin: 0;
    font-size: 0.84rem;
    color: var(--text-dim);
    line-height: 1.35;
  }

  .payout-card {
    background: var(--bg-raised);
  }

  .payout-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .payout-chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s-2);
  }

  .payout-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: var(--s-1) var(--s-2);
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
    border: 1px solid var(--line);
    font-size: 0.82rem;
    font-variant-numeric: tabular-nums;
  }

  .payout-chip.active-min {
    border-color: color-mix(in srgb, var(--c-mahjong) 45%, var(--line));
    background: color-mix(in srgb, var(--c-mahjong) 12%, var(--bg-sunk));
  }

  .chip-fan {
    color: var(--text-dim);
    font-weight: 700;
  }

  .chip-arrow {
    color: var(--text-faint);
  }

  .chip-pts {
    color: var(--text);
    font-weight: 800;
  }

  .hands-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s-2);
  }

  .hand-card {
    justify-content: space-between;
    background: var(--bg-raised);
  }

  .hand-card.meets {
    background: color-mix(in srgb, var(--c-mahjong) 10%, var(--bg-raised));
    border-color: color-mix(in srgb, var(--c-mahjong) 48%, var(--line));
  }

  .limit-card {
    background: linear-gradient(
      165deg,
      color-mix(in srgb, var(--c-gold) 12%, var(--bg-raised)) 0%,
      var(--bg-raised) 70%
    );
    border-color: color-mix(in srgb, var(--c-gold) 36%, var(--line));
  }

  .hand-top {
    display: flex;
    align-items: flex-start;
    gap: var(--s-2);
    min-width: 0;
  }

  .hand-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }

  .fan-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    min-width: 38px;
    height: 28px;
    padding: 0 var(--s-2);
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1px solid var(--line-strong);
    color: var(--text);
    font-family: var(--font-display);
    font-size: 0.84rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .fan-badge.mid {
    background: color-mix(in srgb, var(--c-mahjong) 20%, var(--bg-sunk));
    border-color: color-mix(in srgb, var(--c-mahjong) 55%, var(--line));
    color: var(--text);
  }

  .fan-badge.high {
    background: color-mix(in srgb, var(--c-mahjong) 32%, var(--bg-sunk));
    border-color: var(--c-mahjong);
    color: var(--text);
  }

  .fan-badge.limit {
    background: color-mix(in srgb, var(--c-gold) 24%, var(--bg-sunk));
    border-color: color-mix(in srgb, var(--c-gold) 68%, var(--line));
    color: var(--text);
  }

  .meets-pill {
    display: inline-flex;
    align-items: center;
    padding: 1px var(--s-2);
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-mahjong) 16%, var(--bg-sunk));
    border: 1px solid color-mix(in srgb, var(--c-mahjong) 48%, transparent);
    color: color-mix(in srgb, var(--c-mahjong) 28%, var(--text));
    font-size: 0.8rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .tile-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s-2) 10px;
    padding-top: 2px;
  }

  .set {
    display: inline-flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 2px;
    flex: none;
  }

  .tight-tiles {
    --tile-w: 22px;
  }

  @media (max-width: 380px) {
    .block-card .set {
      --tile-w: 20px;
    }
  }

  @media (min-width: 560px) {
    .hands-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .rule-row {
      flex-direction: row;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--s-3);
    }

    .rule-key {
      flex: none;
    }

    .rule-text {
      text-align: right;
    }
  }
</style>
