import type { Rank } from '../sim/types';
import { experienceLabel, postseasonExperienceEnabled } from '../sim/experience';

/** 色 + 文字でランクを示す */
export function RankBadge({ rank, small }: { rank: Rank; small?: boolean }) {
  return (
    <span className={`rank rank-${rank}${small ? ' rank-small' : ''}`} aria-label={`ランク${rank}`}>
      {rank}
    </span>
  );
}

/** 短期決戦（CS・日本シリーズ）の経験が豊富な選手に付ける小さなバッジ（experienceLabel の「豊富」基準） */
export function ExpBadge({ p }: { p: { postseasonExp?: number } }) {
  return postseasonExperienceEnabled() && experienceLabel(p.postseasonExp ?? 0) === '豊富' ? <span className="tag exp">短期決戦の経験あり</span> : null;
}
