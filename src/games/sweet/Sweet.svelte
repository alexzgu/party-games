<script lang="ts">
  // One sweet: a colour and a shape per kind, so they can be told apart without the colours.
  import type { Special } from './logic';
  let { kind, special = null }: { kind: number; special?: Special | null } = $props();

  const SHAPES = [
    'M50 88C18 64 10 48 10 34a21 21 0 0 1 40-10 21 21 0 0 1 40 10c0 14-8 30-40 54z',
    'M50 11a39 39 0 1 0 .01 0z',
    'M50 8l12.5 27 29.5 3.5-22 20 6 29.5-26-14.7-26 14.7 6-29.5-22-20L37.5 35z',
    'M28 13h44a15 15 0 0 1 15 15v44a15 15 0 0 1-15 15H28a15 15 0 0 1-15-15V28a15 15 0 0 1 15-15z',
    'M50 6 91 50 50 94 9 50z',
    'M50 12 93 84H7z',
  ];
</script>

<svg viewBox="0 0 100 100" aria-hidden="true">
  {#if special === 'rainbow'}
    <circle cx="50" cy="50" r="40" fill="var(--pad-ink)" stroke="var(--sweet-shine)" stroke-width="5" />
    {#each [0, 1, 2, 3, 4, 5] as k (k)}<circle cx={50 + 23 * Math.cos((k * Math.PI) / 3)} cy={50 + 23 * Math.sin((k * Math.PI) / 3)} r="10" fill="var(--sweet-{k + 1})" />{/each}
  {:else}
    <path d={SHAPES[kind]} fill="var(--sweet-{kind + 1})" stroke="rgb(0 0 0 / 0.35)" stroke-width="4" stroke-linejoin="round" />
    {#if !special}<ellipse cx="36" cy={kind === 5 ? 56 : 34} rx="9" ry="5.5" transform="rotate(-35 36 {kind === 5 ? 56 : 34})" fill="var(--sweet-shine)" opacity="0.65" />
    {:else}
      <g transform="translate(50 {kind === 5 ? 62 : 50}) {special === 'col' ? 'rotate(90)' : ''}" fill="none" stroke-linecap="round" stroke-linejoin="round">
        {#each [{ stroke: 'var(--pad-ink)', width: 15 }, { stroke: 'var(--sweet-shine)', width: 8 }] as { stroke, width } (stroke)}
          <path d={special === 'burst' ? 'M0-20V20M-20 0H20M-13-13 13 13M13-13-13 13' : 'M-24 0H24M-13-11-24 0-13 11M13-11 24 0 13 11'} {stroke} stroke-width={width} />
        {/each}
      </g>
    {/if}
  {/if}
</svg>

<style>
  svg { display: block; width: 100%; height: 100%; }
</style>
