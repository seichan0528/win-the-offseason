import { describe, expect, it } from 'vitest';
import { gmRank } from '../src/ui/gmRank';
import { PREVIEW_KEYS, applyRankKey, simulatePreview } from '../src/ui/previewData';

describe('結果プレビューのデータ', () => {
  it('全自動で数年回せる。どのランク指定でも狙ったランクの判定になる', () => {
    const sim = simulatePreview('preview-seed', 'team-8');
    expect(sim.result.state.owner.history.length).toBeGreaterThan(0);
    for (const k of PREVIEW_KEYS) {
      const r = applyRankKey(sim.result, k);
      expect(gmRank(r.state.owner).title).toBe(gmRank({ status: r.state.owner.status, history: r.state.owner.history }).title);
    }
    const grades = PREVIEW_KEYS.map((k) => gmRank(applyRankKey(sim.result, k).state.owner).grade);
    expect(grades).toEqual(['SSS', 'SS', 'S', 'A', 'B', 'C', 'D', 'E', 'F', 'F', 'G']);
  });
});
