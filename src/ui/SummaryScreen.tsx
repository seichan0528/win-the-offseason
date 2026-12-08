import { useEffect, useMemo } from 'react';
import { playSe } from './sound';
import { analyzeSeason } from '../sim/analysis';
import type { GameState, SeasonResult } from '../sim/types';
import type { YearResult } from '../sim/year';
import { OwnTitles, PostseasonSummary, myPostseason } from './PostseasonSummary';
import { useFitZoom } from './useFitZoom';

const DEPT_SHORT: Record<string, string> = { batting: '打撃', power: '長打', rotation: '先発', bullpen: '救援', defense: '守備', strength: '総合戦力' };

/** シーズンのまとめ（負けた原因の分析）。開始時は球団の物語を見せる導入画面 */
export function SummaryScreen({ game, season, post, onNext, onFront }: { game: GameState; season?: SeasonResult; post?: { before: GameState; result: YearResult }; onNext: () => void; onFront?: () => void }) {
  const a = useMemo(() => analyzeSeason(game, { season }), [game, season]);
  const me = game.teams.find((t) => t.id === game.playerTeamId)!;
  const intro = game.lastSeasonStats.year === 0;
  // 自球団が CS 出場・日本一の年は、ポストシーズンを「今季の成績」より上に出す
  const mine = post ? myPostseason(post.before, post.result) : null;
  const postFirst = !!mine?.played;
  const postCard = post && (
    <div className={`card post-card${mine?.champion ? ' champion' : ''}`}>
      <strong className="sec-title">ポストシーズン</strong>
      <PostseasonSummary before={post.before} result={post.result} />
    </div>
  );
  // シーズンのまとめを開いたとき（開始時の導入画面では鳴らさない）
  useEffect(() => { if (post) playSe('summary'); }, [post]);
  // 画面の高さに収まるよう縮める（上のバー・下の固定ボタンぶんを除く。多すぎるときだけスクロール）
  const fitRef = useFitZoom<HTMLDivElement>(96, 0.62, post?.result);

  return (
    <section className="screen">
      <div ref={fitRef} className="fit-box">
      <header>
        <div className="muted small">{intro ? 'ゲーム開始' : 'シーズンのまとめ'}</div>
        <h2>{me.name}</h2>
      </header>

      {intro && <p className="notice"><strong className="goal-line">最下位の球団を、5年以内に日本一へ。</strong></p>}
      {intro && a.story && <div className="banner lose story">{a.story}</div>}

      {postFirst && postCard}
      <div className="card">
        <div className="row between"><span>{intro ? '前年の成績' : '今季の成績'}</span><strong>{a.rank}位 ／ {a.wins}勝{a.losses}敗</strong></div>
      </div>

      {post && <OwnTitles result={post.result} />}

      <div className="card">
        <strong>部門別の成績（リーグ内順位）</strong>
        <div className="dept-grid">
          {a.departments.map((d) => {
            const tier = d.rank === 1 ? "top" : d.rank === d.teams ? "low" : "mid";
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

      {!postFirst && postCard}

      </div>
      <div className="sticky-bar">
        {onFront && <button type="button" className="btn" onClick={onFront}>フロントへ</button>}
        <button type="button" className="btn primary" onClick={onNext}>{post ? 'オーナー評価へ' : 'ドラフトへ'}</button>
      </div>
    </section>
  );
}
