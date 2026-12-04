import type { Rank } from '../sim/types';

/** 色 + 文字でランクを示す */
export function RankBadge({ rank, small }: { rank: Rank; small?: boolean }) {
  return (
    <span className={`rank rank-${rank}${small ? ' rank-small' : ''}`} aria-label={`ランク${rank}`}>
      {rank}
    </span>
  );
}
