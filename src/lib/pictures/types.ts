import type { Drawing } from '../ink';

export type PictureRef =
  | { kind: 'builtin'; id: string }
  | { kind: 'photo'; albumId: string; itemId: string }
  | { kind: 'ink'; drawing: Drawing };

export type RevealStyle = 'blur' | 'tiles' | 'zoom';

export interface PictureItem {
  id: string;
  answer: string;
  also?: string[];
  hint?: string;
  ref: PictureRef;
  /** The player who drew this picture cannot guess it. */
  authorPid?: string;
}

export const REVEAL_STAGES = 5;
export const PICTURE_WIDTH = 512;
export const PICTURE_HEIGHT = 384;
