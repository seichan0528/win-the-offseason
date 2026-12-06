import { useMemo } from 'react';
import { analyzeSeason } from '../sim/analysis';
import type { GameState, SeasonResult } from '../sim/types';
import type { YearResult } from '../sim/year';
import { OwnTitles, PostseasonSummary } from './PostseasonSummary';

const DEPT_SHORT: Record<string, string> = { batting: '打撃', power: '長打', rotation: '先発', bullpen: '救援', defense: '守備', strength: '総合戦力' };

/** シーズンのまとめ（負けた原因の分析）。開始時は球団の物語を見せる導入画面 */
export function SummaryScreen({ game, season, post, onNext, onFront }: { game: GameState; season?: SeasonResult; post?: { before: GameState; result: YearResult }; onNext: () => void; onFront?: () => void }) {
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

      <div className="card">
        <div className="row between"><span>{intro ? '前年の成績' : '今季の成績'}</span><strong>{a.rank}位 ／ {a.wins}勝{a.losses}敗</strong></div>
      </div>

      {post && <OwnTitles result={post.result} />}

      <div className="card">
        <strong>部門別の成績（リーグ内順位）</strong>
        <div className="dept-grid">
          {a.departments.map((d) => {
            const tier = d.rank <= Math.ceil(d.teams / 3) ? "top" : d.rank > d.teams - Math.ceil(d.teams / 3) ? "low" : "mid";
            const fmt = (v: number) => (d.key === "batting" ? v.toFixed(3).replace(/^0/, "") : d.key === "power" ? String(Math.round(v)) : d.key === "rotation" || d.key === "bullpen" ? v.toFixed(2) : v.toFixed(1));
            return (
              <div key={d.key} className={`dept dept-${tier}`}>
                <div className="dept-name">{DEPT_SHORT[d.key] ?? d.label}</div>
                <div className="dept-rank">{d.rank}位</div>
                <div className="dept-detail">{fmt(d.value)}／平均{fmt(d.leagueAvg)}</div>
              </div>
            );
          })}
        </div>
      </div>

      {post && (
        <div className="card post-card">
          <strong className="sec-title">ポストシーズン</strong>
          <PostseasonSummary before={post.before} result={post.result} />
        </div>
      )}

      <div className="sticky-bar">
        {onFront && <button type="button" className="btn" onClick={onFront}>フロントへ</button>}
        <button type="button" className="btn primary" onClick={onNext}>{post ? 'オーナー評価へ' : 'ドラフトへ'}</button>
      </div>
    </section>
  );
}
