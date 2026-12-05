import { useMemo } from 'react';
import { analyzeSeason } from '../sim/analysis';
import type { GameState, SeasonResult } from '../sim/types';
import { formatMoney } from './format';

const DEPT_SHORT: Record<string, string> = { batting: '打撃', power: '長打', rotation: '先発', bullpen: '救援', defense: '守備', strength: '総合戦力' };

/** シーズンのまとめ（負けた原因の分析）。開始時は球団の物語を見せる導入画面 */
export function SummaryScreen({ game, season, onNext, onFront }: { game: GameState; season?: SeasonResult; onNext: () => void; onFront?: () => void }) {
  const a = useMemo(() => analyzeSeason(game, { season }), [game, season]);
  const me = game.teams.find((t) => t.id === game.playerTeamId)!;
  const intro = game.lastSeasonStats.year === 0;

  return (
    <section className="screen">
      <header>
        <div className="muted small">{intro ? 'ゲーム開始' : 'シーズンのまとめ'}</div>
        <h2>{me.name}</h2>
      </header>

      {intro && a.story && <div className="banner lose story">{a.story}</div>}

      {intro && <div className="notice"><strong>最初のオフで戦力を一気に作り変えよう</strong><br />FA・自由契約・ドラフトで即戦力を狙えます。予算にも補強の余地があります。</div>}

      <div className="card">
        <div className="row between"><span>{intro ? '前年の成績' : '今季の成績'}</span><strong>{a.rank}位 ／ {a.wins}勝{a.losses}敗</strong></div>
        {intro && (
          <div className="muted small">予算 {formatMoney(me.budget)} ／ ここから日本一を目指します。まずは戦力を整えましょう。</div>
        )}
      </div>

      <div className="card">
        <strong>部門別の成績（リーグ内順位）</strong>
        <div className="dept-grid">
          {a.departments.map((d) => {
            const tier = d.rank <= Math.ceil(d.teams / 3) ? "top" : d.rank > d.teams - Math.ceil(d.teams / 3) ? "low" : "mid";
            const fmt = (v: number) => (d.key === "batting" ? v.toFixed(3).replace(/^0/, "") : d.key === "power" ? String(Math.round(v)) : d.key === "rotation" || d.key === "bullpen" ? v.toFixed(2) : v.toFixed(1));
            const diff = d.diff === 0 ? "±0" : (d.diff > 0 ? "+" : "") + fmt(Math.abs(d.diff) < 1e-9 ? 0 : d.diff).replace(/^(-?)0./, "$1.");
            return (
              <div key={d.key} className={`dept dept-${tier}`}>
                <div className="dept-name">{DEPT_SHORT[d.key] ?? d.label}</div>
                <div className="dept-rank">{d.rank}位</div>
                <div className="dept-tier">{tier === "top" ? "上位" : tier === "low" ? "下位" : "中位"}</div>
                <div className="dept-detail">{fmt(d.value)}（平均{fmt(d.leagueAvg)}／差{diff}）</div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="sticky-bar">
        {onFront && <button type="button" className="btn" onClick={onFront}>フロントへ</button>}
        <button type="button" className="btn primary" onClick={onNext}>ドラフトへ</button>
      </div>
    </section>
  );
}
