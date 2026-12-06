import { useEffect, useState } from 'react';
import { loadImage } from './TeamLogo';
import type { GmGrade } from './gmRank';

/** GMランクの紋章画像（ユーザー作成。public/rank/{SSS,SS,S,A,B,C,D,E,F,G}.webp。紋章の中にランク文字が描き込まれている） */
export const GRADES: GmGrade[] = ['SSS', 'SS', 'S', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];
export const rankImageUrl = (g: GmGrade): string => `./rank/${g}.webp`;

const cache = new Map<GmGrade, Promise<HTMLImageElement | null>>();
/** 紋章画像を読み込む（結果は記憶する）。失敗したら null */
export function loadRankImage(g: GmGrade): Promise<HTMLImageElement | null> {
  let p = cache.get(g);
  if (!p) { p = loadImage(rankImageUrl(g)); cache.set(g, p); }
  return p;
}
/** 10枚とも軽いので、先読みしておく（結果画面でのちらつき防止） */
export function preloadRankImages(): void {
  if (typeof Image === 'undefined') return;
  for (const g of GRADES) void loadRankImage(g);
}

/**
 * 結果画面の紋章。画像が読み込めるまで同じ大きさの場所を空けておく（ちらつき防止）。
 * 失敗したときだけ、ランク文字だけの簡易表示にする。
 */
export function RankEmblem({ grade, size = 220, color }: { grade: GmGrade; size?: number; color?: string }) {
  const [state, setState] = useState<'loading' | 'ok' | 'fail'>('loading');
  useEffect(() => {
    let on = true;
    setState('loading');
    loadRankImage(grade).then((img) => { if (on) setState(img ? 'ok' : 'fail'); });
    return () => { on = false; };
  }, [grade]);
  return (
    <div className="rank-emblem" style={{ width: size, height: size }}>
      {state === 'ok' && <img className="rank-emblem-img" src={rankImageUrl(grade)} width={size} height={size} alt={`GMランク ${grade}`} />}
      {state === 'fail' && <div className="rank-emblem-text" style={{ color, fontSize: size * 0.4 }} role="img" aria-label={`GMランク ${grade}`}>{grade}</div>}
    </div>
  );
}
