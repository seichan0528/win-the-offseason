import { ROSTER_LIMIT } from '../data/balance';
import { summarizeRoster, teamBudget } from '../sim/constraints';
import { offseasonPenalties } from '../sim/contracts';
import type { GameState } from '../sim/types';
import { formatMoney, playerLabel } from './format';

/** 年俸総額・使える予算（予算 − 違約金）・支配下人数と、違約金の内訳 */
export function BudgetInfo({ game, extra }: { game: GameState; extra?: React.ReactNode }) {
  const team = game.teams.find((t) => t.id === game.playerTeamId)!;
  const sum = summarizeRoster(team.players);
  const budget = teamBudget(team);
  const pen = offseasonPenalties(game);
  return (
    <div className="card">
      <div className="row between small">
        <span>年俸総額 / 使える予算</span>
        <strong className={sum.payroll > budget ? 'over' : ''}>{formatMoney(sum.payroll)} / {formatMoney(budget)}</strong>
      </div>
      {budget !== team.budget && (
        <div className="muted small">予算 {formatMoney(team.budget)} − 違約金 {formatMoney(team.budget - budget)}（控除中）</div>
      )}
      <div className="row between small"><span>支配下</span><strong>{sum.regularCount}/{ROSTER_LIMIT}人 ／ 育成 {sum.developmentCount}人</strong></div>
      {pen.newTotal > 0 && (
        <div className="small">
          <div className="row between"><span>今オフの違約金（翌シーズンの予算から一括控除）</span><strong className="over">{formatMoney(pen.newTotal)}</strong></div>
          {pen.items.map((d) => (
            <div key={d.playerId} className="muted row between"><span>{playerLabel({ name: d.name } as never)}</span><span>{formatMoney(d.annual * d.yearsLeft)}</span></div>
          ))}
        </div>
      )}
      {pen.currentAnnual > 0 && <div className="small muted">現在控除中の違約金 {formatMoney(pen.currentAnnual)}</div>}
      {extra}
    </div>
  );
}
