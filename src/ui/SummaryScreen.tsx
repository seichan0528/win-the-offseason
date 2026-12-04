import { useMemo } from 'react';
import { analyzeSeason } from '../sim/analysis';
import type { GameState, SeasonResult } from '../sim/types';
import { formatMoney, teamName } from './format';

/** シーズンのまとめ（負けた原因の分析）。開始時は球団の物語を見せる導入画面 */
export function SummaryScreen({ game, season, onNext }: { game: GameState; season?: SeasonResult; onNext: () => void }) {
  const a = useMemo(() => analyzeSeason(game, { season }), [game, season]);
  const me = game.teams.find((t) => t.id === game.playerTeamId)!;
  const intro = a.story !== null;

  return (
    <section className="screen">
      <header>
        <div className="muted small">{intro ? 'ゲーム開始' : 'シーズンのまとめ'}</div>
        <h2>{me.name}</h2>
      </header>

      {intro && <div className="banner lose story">{a.story}</div>}

      <div className="card">
        <div className="row between"><span>{intro ? '前年の成績' : '今季の成績'}</span><strong>{a.rank}位 ／ {a.wins}勝{a.losses}敗</strong></div>
        {intro && (
          <div className="muted small">予算 {formatMoney(me.budget)} ／ ここから日本一を目指します。まずは戦力を整えましょう。</div>
        )}
      </div>

      <div className="card">
        <strong>部門別の成績（リーグ内順位）</strong>
        {a.departments.map((d) => (
          <div key={d.key} className="small summary-row">
            <span>{d.text}</span>
            <strong className={d.rank >= d.teams - 1 ? 'over' : ''}>{d.rank}位/{d.teams}</strong>
          </div>
        ))}
      </div>

      {a.causes.length > 0 && (
        <div className="card">
          <strong>{intro ? 'ここに至る原因' : '負けた原因'}</strong>
          <ul className="bullets">
            {a.causes.filter((c) => c !== a.story).map((c, i) => <li key={i} className="small">{c}</li>)}
          </ul>
        </div>
      )}

      {a.formerStars.length > 0 && (
        <div className="card">
          <strong>流出した元主力の活躍</strong>
          {a.formerStars.map((f) => (
            <div key={f.star.player.id} className="small">
              <span className="tag">元{me.nickname}</span>{f.star.player.name.family} {f.star.player.name.given}（{teamName(game.teams, f.star.currentTeamId)}）
              <div className="muted">{f.line}{f.active ? '　主力として活躍中' : ''}</div>
            </div>
          ))}
        </div>
      )}

      <div className="sticky-bar">
        <button type="button" className="btn primary" onClick={onNext}>{intro ? '戦力を確認する（戦力外の選択へ）' : '戦力外の選択へ'}</button>
      </div>
    </section>
  );
}
