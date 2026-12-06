import { ROSTER_LIMIT } from '../data/balance';
import { summarizeRoster, teamBudget } from '../sim/constraints';
import { offseasonPenalties } from '../sim/contracts';
import type { GameState } from '../sim/types';
import { formatMoney } from './format';

/** 残り予算がこの額（万円）を下回ったら赤で警告する */
const LOW_BUDGET = 5000;

/**
 * 予算の共通表示（FA・契約更改・戦力外・ドラフトなど）：
 *   年俸総額 ／ 使える予算（予算 − 違約金）→ 残り（一番大きく。マイナスや少ないときは赤）
 *   pending を渡すと「提示後の残り」（その提示が通った場合）も出す。
 */
export function BudgetInfo({ game, extra, pending, pendingLabel = '提示後の残り' }: { game: GameState; extra?: React.ReactNode; pending?: number; pendingLabel?: string }) {
  const team = game.teams.find((t) => t.id === game.playerTeamId)!;
  const sum = summarizeRoster(team.players);
  const budget = teamBudget(team);
  const pen = offseasonPenalties(game);
  const remain = budget - sum.payroll;
  const after = pending === undefined ? null : remain - pending;
  const bad = (v: number) => v < 0 || v < LOW_BUDGET;
  return (
    <div className="card budget-card">
      <div className="small budget-line">
        年俸総額 <strong>{formatMoney(sum.payroll)}</strong> ／ 使える予算 <strong>{formatMoney(budget)}</strong> →
      </div>
      <div className="row between budget-remain">
        <span>残り</span>
        <strong className={bad(remain) ? 'over' : ''}>{formatMoney(remain)}</strong>
      </div>
      {after !== null && (
        <div className="row between budget-after">
          <span>{pendingLabel}</span>
          <strong className={bad(after) ? 'over' : ''}>{formatMoney(after)}</strong>
        </div>
      )}
      {budget !== team.budget && (
        <div className="muted small">予算 {formatMoney(team.budget)} − 違約金 {formatMoney(team.budget - budget)}（控除中）</div>
      )}
      <div className="row between small"><span>支配下</span><strong>{sum.regularCount}/{ROSTER_LIMIT}人 ／ 育成 {sum.developmentCount}人</strong></div>
      {pen.newTotal > 0 && <div className="row between small"><span>今オフの違約金（合計）</span><strong className="over">{formatMoney(pen.newTotal)}</strong></div>}
      {extra}
    </div>
  );
}
