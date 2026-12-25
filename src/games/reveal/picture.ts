// The picture as the room may see it right now: painted here at its stage, then sent to each device
// as a small image. What is still hidden is not in it, nor any id or answer.
import { albums } from '../../lib/pictures/albums.svelte';
import { renderReveal } from '../../lib/pictures/render';
import { resolvePicture } from '../../lib/pictures/resolve';
import { PICTURE_HEIGHT, PICTURE_WIDTH, REVEAL_STAGES } from '../../lib/pictures/types';
import { pictureAt, type Game } from './state';

export interface Shown { round: number; stage: number; src: string }

/** Characters a picture may take on the wire: well over what 512×384 needs, well under a link's limit. */
const MAX_SRC = 400_000;
const IMAGE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

/** The stage to show now, or null when the room sees no picture. */
export const stageNow = (g: Game): number | null =>
  g.phase === 'reveal' ? g.stage : g.phase === 'roundEnd' ? REVEAL_STAGES - 1 : null;

/** Own photos leave the host's device only when the host says so. */
export const onlyHere = (g: Game): boolean => pictureAt(g)?.ref.kind === 'photo' && !g.settings.share;

/** A picture off the link, or null for anything else. */
export function readShown(m: object): Shown | null {
  const { t, round, stage, src } = m as Record<string, unknown>;
  return t === 'pic' && Number.isSafeInteger(round) && Number.isSafeInteger(stage) && typeof src === 'string'
    && src.length <= MAX_SRC && IMAGE.test(src) ? { round: round as number, stage: stage as number, src } : null;
}

/** Paints pictures one stage after another, keeping the round's own picture between stages. */
export class Painter {
  private of = '';
  private source: Promise<HTMLCanvasElement | null> | null = null;
  private canvas?: HTMLCanvasElement;
  private scratch?: HTMLCanvasElement;

  async paint(g: Game): Promise<Shown | null> {
    const item = pictureAt(g), stage = stageNow(g);
    if (!item || stage === null || typeof document === 'undefined') return null;
    const { round, roundSeed, settings } = g;
    const of = `${g.id}:${round}`;
    if (of !== this.of || !this.source) {
      this.of = of;
      this.source = resolvePicture(item.ref, (albumId, itemId) => albums.getPhoto(albumId, itemId)).catch(() => null);
    }
    const source = await this.source;
    if (!source) return null;
    this.canvas ??= Object.assign(document.createElement('canvas'), { width: PICTURE_WIDTH, height: PICTURE_HEIGHT });
    this.scratch ??= document.createElement('canvas');
    renderReveal(source, settings.style, stage, roundSeed, this.canvas, this.scratch);
    return { round, stage, src: this.canvas.toDataURL('image/jpeg', 0.8) };
  }
}
