import { ROSTER_LIMIT } from '../data/balance';
import { summarizeRoster, teamBudget } from '../sim/constraints';
import { offseasonPenalties } from '../sim/contracts';
import type { GameState } from '../sim/types';
import { formatMoney } from './format';

/**
 * 予算の共通表示（FA・契約更改・戦力外・ドラフトなど）：
 *   年俸総額 ／ 使える予算（予算 − 違約金）→ 残り（一番大きく。マイナスや少ないときは赤）
 *   pending を渡すと「提示後の残り」（その提示が通った場合）も出す。
 */
export function BudgetInfo({ game, extra, extraTop, pending, pendingLabel = '提示後の残り', focus = 'budget', hideRoster = false, hidePenalty = false }: { game: GameState; extra?: React.ReactNode; /** 「残り」のすぐ下に出す行 */ extraTop?: React.ReactNode; pending?: number; pendingLabel?: string; focus?: 'budget' | 'roster'; hideRoster?: boolean; hidePenalty?: boolean }) {
  const team = game.teams.find((t) => t.id === game.playerTeamId)!;
  const sum = summarizeRoster(team.players);
  const budget = teamBudget(team);
  const pen = offseasonPenalties(game);
  const remain = budget - sum.payroll;
  const after = pending === undefined ? null : remain - pending;
  const bad = (v: number) => v < 0;
  return (
    <div className="card budget-card">
      {focus === 'roster' ? (
        <div className="row between budget-remain budget-roster">
          <span>支配下</span>
          <strong><span className={sum.regularCount > ROSTER_LIMIT ? 'over' : ''}>{sum.regularCount}</span>/{ROSTER_LIMIT}人</strong>
        </div>
      ) : (
        <div className="row between budget-remain">
          <span>残り</span>
          <strong className={bad(remain) ? 'over' : ''}>{formatMoney(remain)}</strong>
        </div>
      )}
      {extraTop}
      {after !== null && (
        <div className="row between budget-after">
          <span>{pendingLabel}</span>
          <strong className={bad(after) ? 'over' : ''}>{formatMoney(after)}</strong>
        </div>
      )}
      {focus === 'roster' && <div className="row between small"><span>育成</span><strong>{sum.developmentCount}人</strong></div>}
      {focus !== 'roster' && !hideRoster && <div className="row between small"><span>支配下</span><strong><span className={sum.regularCount > ROSTER_LIMIT ? 'over' : ''}>{sum.regularCount}</span>/{ROSTER_LIMIT}人 ／ 育成 {sum.developmentCount}人</strong></div>}
      {!hidePenalty && pen.newTotal > 0 && <div className="row between small"><span>今オフの違約金（合計）</span><strong className="over">{formatMoney(pen.newTotal)}</strong></div>}
      {extra}
    </div>
  );
}
