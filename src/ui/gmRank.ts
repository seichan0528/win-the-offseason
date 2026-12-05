/**
 * GMランク（結果画面・シェア画像・X投稿用の表示用判定）。
 * 名前・色・説明は GM_RANKS の表1か所にまとめてある（後から変えやすいように）。
 */
import type { GameStatus, SeasonReach } from '../sim/types';

export type GmGrade = 'SSS' | 'SS' | 'S' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
export type GmRankKey =
  | 'win1' | 'win2' | 'win3' | 'win4' | 'win5'
  | 'jsLost' | 'aClassCs' | 'flash' | 'backToStart' | 'neverA' | 'fired';

export interface GmRankDef { grade: GmGrade; title: string; desc: string; color: string }

/** 判定条件ごとのランク・称号・説明・色（ここだけ直せば表示が変わる） */
export const GM_RANKS: Record<GmRankKey, GmRankDef> = {
  win1: { grade: 'SSS', title: '奇跡の再建請負人', desc: '1年目で日本一', color: '#ffd54a' },
  win2: { grade: 'SS', title: '電撃再建の立役者', desc: '2年目で日本一', color: '#ffc233' },
  win3: { grade: 'S', title: '再建の名手', desc: '3年目で日本一', color: '#f5a623' },
  win4: { grade: 'A', title: '堅実なる再建者', desc: '4年目で日本一', color: '#ff8a50' },
  win5: { grade: 'B', title: '土壇場の再建屋', desc: '5年目で日本一', color: '#4fc3f7' },
  jsLost: { grade: 'C', title: '頂まであと一歩', desc: '5年目に日本シリーズ進出も敗退', color: '#81c784' },
  aClassCs: { grade: 'D', title: '再建途上の挑戦者', desc: '5年目にAクラス入りもCSで敗退', color: '#90a4ae' },
  flash: { grade: 'E', title: '一瞬の輝き', desc: '途中でAクラス入りもあったが5年目はBクラス', color: '#9e9e9e' },
  backToStart: { grade: 'F', title: '振り出しに戻った再建', desc: '途中でAクラス入りもあったが5年目は最下位', color: '#8d6e63' },
  neverA: { grade: 'F', title: '再建の夢半ば', desc: '5年間一度もAクラスに入れなかった', color: '#8d6e63' },
  fired: { grade: 'G', title: '志半ばの解任', desc: '途中で解任', color: '#e57373' },
};

/** Aクラス＝リーグ内3位以内。最下位＝リーグの球団数（6）位 */
export const A_CLASS_MAX_RANK = 3;
export const LEAGUE_TEAMS = 6;

export interface GmInput {
  status: GameStatus;
  history: readonly { year: number; rank: number; reached: SeasonReach }[];
}

export function gmRankKey(owner: GmInput): GmRankKey {
  const h = owner.history;
  const last = h[h.length - 1];
  if (owner.status === 'fired') return 'fired';
  if (!last) return 'neverA';
  if (owner.status === 'cleared' || last.reached === 'champion') {
    const y = Math.min(5, Math.max(1, last.year));
    return (`win${y}`) as GmRankKey;
  }
  if (last.reached === 'japanSeries') return 'jsLost';
  if (last.rank <= A_CLASS_MAX_RANK) return 'aClassCs';
  const earlierA = h.slice(0, -1).some((e) => e.rank <= A_CLASS_MAX_RANK);
  if (!earlierA) return 'neverA';
  return last.rank >= LEAGUE_TEAMS ? 'backToStart' : 'flash';
}

export function gmRank(owner: GmInput): GmRankDef {
  return GM_RANKS[gmRankKey(owner)];
}
