// Voice callout lookup table for all 34 Hong Kong Mahjong tile kinds (0..33).
import { validTileKind, type TileKind } from './tiles';

export interface TileVoiceEntry {
  readonly yue: string;
  readonly en: string;
  readonly jyutping: string;
  readonly key: string;
}

const RANK_HANZI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;
const RANK_EN = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'] as const;
const RANK_JYUTPING = ['jat1', 'ji6', 'saam1', 'sei3', 'ng5', 'luk6', 'cat1', 'baat3', 'gau2'] as const;

function buildEntries(): Record<TileKind, TileVoiceEntry> {
  const out: Record<TileKind, TileVoiceEntry> = {};

  for (let i = 0; i < 9; i++) {
    out[i] = {
      yue: `${RANK_HANZI[i]}萬`,
      en: `${RANK_EN[i]} Wan`,
      jyutping: `${RANK_JYUTPING[i]} maan6`,
      key: `t${i}`,
    };
    out[9 + i] = {
      yue: `${RANK_HANZI[i]}筒`,
      en: `${RANK_EN[i]} Dot`,
      jyutping: `${RANK_JYUTPING[i]} tung2`,
      key: `t${9 + i}`,
    };
    out[18 + i] = {
      yue: `${RANK_HANZI[i]}索`,
      en: `${RANK_EN[i]} Bamboo`,
      jyutping: `${RANK_JYUTPING[i]} sok3`,
      key: `t${18 + i}`,
    };
  }

  out[27] = { yue: '東風', en: 'East Wind', jyutping: 'dung1 fung1', key: 't27' };
  out[28] = { yue: '南風', en: 'South Wind', jyutping: 'naam4 fung1', key: 't28' };
  out[29] = { yue: '西風', en: 'West Wind', jyutping: 'sai1 fung1', key: 't29' };
  out[30] = { yue: '北風', en: 'North Wind', jyutping: 'bak1 fung1', key: 't30' };

  out[31] = { yue: '紅中', en: 'Red Dragon', jyutping: 'hung4 zung1', key: 't31' };
  out[32] = { yue: '發財', en: 'Green Dragon', jyutping: 'faat3 coi4', key: 't32' };
  out[33] = { yue: '白板', en: 'White Dragon', jyutping: 'baak6 baan2', key: 't33' };

  return out;
}

/** Voice strings, Jyutping readings, and audio sprite keys for tile kinds `0..33`. */
export const TILE_VOICE: Readonly<Record<TileKind, TileVoiceEntry>> = buildEntries();

/** Spoken label for `kind` in Cantonese (`yue`) or English (`en`), or `''` if out of range. */
export function tileCalloutText(kind: TileKind, lang: 'yue' | 'en'): string {
  if (!validTileKind(kind)) return '';
  return TILE_VOICE[kind][lang];
}

/** Audio sprite cue key (`'t0'..'t33'`) for `kind`, or `''` if out of range. */
export function tileSpriteKey(kind: TileKind): string {
  if (!validTileKind(kind)) return '';
  return TILE_VOICE[kind].key;
}
