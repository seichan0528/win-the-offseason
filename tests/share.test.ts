import { describe, expect, it } from 'vitest';
import { SHARE_LAYOUT, SHARE_LAYOUT_LANDSCAPE } from '../src/data/shareLayout';
import { GM_RANKS } from '../src/ui/gmRank';
import { PREVIEW_KEYS, applyRankKey, simulatePreview } from '../src/ui/previewData';
import { buildShareData, journeyBoxes, shareHeadline, themeOf } from '../src/ui/shareData';
import { drawShareCard } from '../src/ui/shareImage';

/** 何も描かない偽の 2D context（描画関数が全ランクで例外なく最後まで動くかの確認用） */
function fakeCtx(): CanvasRenderingContext2D {
  const grad = { addColorStop() {} };
  return new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => {
      if (k === 'measureText') return (s: string) => ({ width: s.length * 20 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => grad;
      if (k in t) return t[k];
      return () => undefined;
    },
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

import type { SeasonReach } from '../src/sim/types';
const y = (year: number, rank: number, reached: SeasonReach = 'missedPostseason') => ({ year, rank, reached });

describe('シェア画像', () => {
  it('ランク別のテーマ：SSS〜B 金、C・D 銀青、E〜G 暗', () => {
    expect(['SSS', 'SS', 'S', 'A', 'B'].map((g) => themeOf(g as never))).toEqual(Array(5).fill('gold'));
    expect(['C', 'D'].map((g) => themeOf(g as never))).toEqual(['silver', 'silver']);
    expect(['E', 'F', 'G'].map((g) => themeOf(g as never))).toEqual(['dark', 'dark', 'dark']);
  });
  it('大見出し：ランクごとの文言', () => {
    expect(shareHeadline({ status: 'cleared', history: [y(1, 1, 'champion')] }).text).toBe('1年目で日本一！');
    expect(shareHeadline({ status: 'cleared', history: [y(1, 6), y(2, 6), y(3, 1, 'champion')] }).text).toBe('3年目で日本一！');
    expect(shareHeadline({ status: 'timeUp', history: [y(1, 6), y(2, 5), y(3, 5), y(4, 4), y(5, 1, 'japanSeries')] }).text).toBe('あと一歩で日本一');
    expect(shareHeadline({ status: 'timeUp', history: [y(1, 6), y(2, 5), y(3, 5), y(4, 4), y(5, 3, 'csFinal')] }).text).toBe('5年目Aクラス入り');
    expect(shareHeadline({ status: 'timeUp', history: [y(1, 6), y(2, 3), y(3, 5), y(4, 5), y(5, 4)] }).text).toBe('束の間のAクラス');
    expect(shareHeadline({ status: 'timeUp', history: [y(1, 6), y(2, 6), y(3, 6), y(4, 6), y(5, 6)] }).text).toBe('万年最下位');
    expect(shareHeadline({ status: 'timeUp', history: [y(1, 6), y(2, 5), y(3, 5), y(4, 4), y(5, 4)] }).text).toBe('万年Bクラス');
    expect(shareHeadline({ status: 'fired', history: [y(1, 6), y(2, 6)] }).text).toBe('再建、打ち切り');
    expect(shareHeadline({ status: 'fired', history: [y(1, 5), y(2, 4)] }).text).toBe('再建、打ち切り');
  });
  it('歩みの箱：日本一の年は「日本一」、5年未満ならその年までの箱だけ', () => {
    const boxes = journeyBoxes([{ ...y(1, 6), wins: 40, losses: 100 }, { ...y(2, 1, 'champion'), wins: 91, losses: 51 }]);
    expect(boxes.map((b) => b.main)).toEqual(['6位', '日本一']);
    expect(boxes[1]!.champion && boxes[1]!.last).toBe(true);
    expect(boxes[1]!.sub).toBe('（91勝 51敗）');
  });
  it('全ランク × 縦横で、描画関数が例外なく最後まで動く', () => {
    const sim = simulatePreview('share-seed', 'team-8');
    for (const k of PREVIEW_KEYS) {
      const data = buildShareData(applyRankKey(sim.result, k));
      expect(data.gm.grade).toBe(GM_RANKS[k].grade);
      const fake = {} as unknown as CanvasImageSource;
      for (const L of [SHARE_LAYOUT, SHARE_LAYOUT_LANDSCAPE]) {
        expect(() => drawShareCard(fakeCtx(), L, data, { bg: fake, bgThemed: false, logo: fake, emblem: fake, serif: true })).not.toThrow();
        expect(() => drawShareCard(fakeCtx(), L, data, { bg: null, bgThemed: false, logo: null, emblem: null })).not.toThrow();
      }
    }
  });
});
