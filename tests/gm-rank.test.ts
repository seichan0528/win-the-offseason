import { describe, expect, it } from 'vitest';
import { gmRank, gmRankKey } from '../src/ui/gmRank';
import type { SeasonReach } from '../src/sim/types';

const y = (year: number, rank: number, reached: SeasonReach = 'missedPostseason') => ({ year, rank, reached });
const playing = (h: ReturnType<typeof y>[]) => ({ status: 'timeUp' as const, history: h });

describe('GMランク', () => {
  it('日本一の年で SSS〜B', () => {
    const grades = [1, 2, 3, 4, 5].map((n) => {
      const h = Array.from({ length: n - 1 }, (_, i) => y(i + 1, 6)).concat(y(n, 1, 'champion'));
      return gmRank({ status: 'cleared', history: h }).grade;
    });
    expect(grades).toEqual(['SSS', 'SS', 'S', 'A', 'B']);
    expect(gmRank({ status: 'cleared', history: [y(1, 1, 'champion')] }).title).toBe('奇跡の再建請負人');
  });
  it('5年目に日本シリーズ進出も敗退 → C（Aクラス履歴より優先）', () => {
    expect(gmRank(playing([y(1, 2), y(2, 6), y(3, 6), y(4, 6), y(5, 1, 'japanSeries')])).grade).toBe('C');
  });
  it('5年目にAクラス入りもCSで敗退 → D（それ以前のAクラス有無に関わらず）', () => {
    expect(gmRank(playing([y(1, 6), y(2, 6), y(3, 6), y(4, 6), y(5, 3, 'csFinal')])).grade).toBe('D');
    expect(gmRank(playing([y(1, 2), y(2, 2), y(3, 6), y(4, 6), y(5, 3, 'csFirst')])).grade).toBe('D');
  });
  it('途中でAクラス入りもあったが5年目はBクラス（最下位含む） → E（振り出しに戻った再建）', () => {
    expect(gmRank(playing([y(1, 6), y(2, 3), y(3, 5), y(4, 5), y(5, 4)])).grade).toBe('E');
    const back = gmRank(playing([y(1, 6), y(2, 3), y(3, 5), y(4, 5), y(5, 6)]));
    expect(back.grade).toBe('E');
    expect(back.title).toBe('振り出しに戻った再建');
  });
  it('5年間一度もAクラスに入れなかった → F（再建の夢半ば）', () => {
    const r = gmRank(playing([y(1, 6), y(2, 5), y(3, 5), y(4, 4), y(5, 4)]));
    expect(r.grade).toBe('F');
    expect(r.title).toBe('再建の夢半ば');
  });
  it('途中で解任 → G', () => {
    expect(gmRank({ status: 'fired', history: [y(1, 6), y(2, 6)] }).grade).toBe('G');
  });
  it('履歴が空でも例外にならない', () => {
    expect(gmRankKey({ status: 'timeUp', history: [] })).toBe('neverA');
  });
});
