import { useEffect, useState } from 'react';
import { useScrollTop } from './useScrollTop';
import { StageBar } from './StageBar';
import { CountUp } from './CountUp';
import { SceneBackground, preloadImage } from './SceneBackground';
import { TeamLogo } from './TeamLogo';

preloadImage('./bg/office.webp');
preloadImage('./bg/stadium.webp');
import { LEAGUE_NAMES } from '../data/names';
import type { YearResult } from '../sim/year';
import type { GameState, LeagueId, StandingRow } from '../sim/types';
import { SummaryScreen } from './SummaryScreen';
import { useFitZoom } from './useFitZoom';
import { FitBox } from './FitBox';
import { OWNER } from '../data/balance';
import { prepareResultImages } from './shareCache';
import { preloadShareFinal } from './shareImage';
import { fmtPct, formatMoney, teamName } from './format';

const LEAGUES: LeagueId[] = ['east', 'west'];
type Stage = 'season' | 'summary' | 'owner';

interface Props {
  before: GameState;
  result: YearResult;
  onDone: () => void;
}

export function YearFlow({ before, result, onDone }: Props) {
  const ended = result.state.owner.status !== 'playing';
  const stages: Stage[] = ['season', 'summary', 'owner'];
  // 最終年・ゲーム終了が決まるときは、結果画像の素材の先読みと生成を、結果画面を開く前から裏で始める
  useEffect(() => {
    if (ended || before.year >= OWNER.maxYears) preloadShareFinal();
    if (ended) prepareResultImages(before, result);
  }, [ended, before, result]);
  const [idx, setIdx] = useState(0);
  useScrollTop(idx);
  const stage = stages[idx] as Stage;
  const bar = <StageBar label={`${before.year}年目`} current={idx} />;
  const next = () => (idx + 1 >= stages.length ? onDone() : setIdx(idx + 1));
  const lastLabel = ended ? '結果を見る' : 'ドラフトへ';

  if (stage === 'season') return <>{bar}<SeasonStage before={before} result={result} onNext={next} /></>;
  if (stage === 'summary') return <>{bar}<SummaryScreen game={result.state} season={result.season} post={{ before, result }} onNext={next} /></>;
  return <>{bar}<OwnerStage before={before} result={result} onNext={next} label={lastLabel} /></>;
}

function Table({ rows, myId, teams }: { rows: StandingRow[]; myId: string; teams: GameState['teams'] }) {
  // sim が引き分け（ties）を出すようになったら「分」列を表示する
  const hasTies = rows.some((r) => (r as { ties?: number }).ties !== undefined);
  return (
    <table className="standings">
      <thead><tr><th>順</th><th className="l">球団</th><th>勝</th><th>敗</th>{hasTies && <th>分</th>}<th>勝率</th><th>差</th></tr></thead>
      <tbody>
        {[...rows].sort((a, b) => a.rank - b.rank).map((r) => (
          <tr key={r.teamId} className={r.teamId === myId ? 'me' : ''}>
            <td>{r.rank}</td>
            <td className="l"><TeamLogo teamId={r.teamId} size={16} /> {teamName(teams, r.teamId)}{r.teamId === myId ? ' ★' : ''}</td>
            <td>{r.wins}</td><td>{r.losses}</td>{hasTies && <td>{(r as { ties?: number }).ties ?? 0}</td>}<td>{fmtPct(r.pct)}</td>
            <td>{r.gamesBehind === 0 ? '-' : r.gamesBehind.toFixed(1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SeasonStage({ before, result, onNext }: { before: GameState; result: YearResult; onNext: () => void }) {
  const months = result.season.monthly;
  const [m, setM] = useState(0);
  const done = m >= months.length - 1;
  useEffect(() => {
    if (done) return;
    const t = setTimeout(() => setM((v) => v + 1), 1000);
    return () => clearTimeout(t);
  }, [m, done]);
  const rows = months[m] ?? result.season.final;
  // 12球団の順位表が、スクロールなしで1画面に収まるよう縮める（上のステータスバー・下の固定ボタンぶんを除く）
  const fitRef = useFitZoom<HTMLDivElement>(84);
  const content = (
    <div ref={fitRef} className="fit-box">
      <div className="row between">
        <h2>{before.year}年目 ペナントレース</h2>
        <span className="muted">{done ? '最終順位' : `${m + 4}月時点`}</span>
      </div>
      {LEAGUES.map((lg) => (
        <div key={lg}>
          <h3 className="league">{LEAGUE_NAMES[lg]}</h3>
          <Table rows={rows.filter((r) => r.league === lg)} myId={before.playerTeamId} teams={before.teams} />
        </div>
      ))}
    </div>
  );
  const action = done ? onNext : () => setM(months.length - 1);
  const label = done ? 'シーズンのまとめへ' : 'スキップ';
  // 背景は球場の絵（画面に固定。先読み済み）。順位表は半透明の濃紺パネルに載せる
  return (
    <SceneBackground
      src="./bg/stadium.webp"
      imgW={1672}
      imgH={941}
      fallback={
        <section className="screen">
          {content}
          <div className="sticky-bar"><button className="btn primary" onClick={action}>{label}</button></div>
        </section>
      }
    >
      <div className="scene-scroll"><div className="scene-col">{content}</div></div>
      <div className="fa-btn-cover fa-btn-fixed" />
      <button type="button" className="fa-btn fa-btn-fixed" onClick={action}>{label}</button>
    </SceneBackground>
  );
}

function OwnerStage({ result, onNext, label }: { before: GameState; result: YearResult; onNext: () => void; label: string }) {
  const ev = result.evaluation;
  const f = result.finance;
  const body = (
    <>
        <h2>オーナー評価</h2>
        <div className={`banner${ev.achieved ? ' win' : ' lose'}`}>
          <div className="small banner-goal">目標：{ev.goal.text}</div>
          {ev.achieved ? '目標達成' : '目標未達'}
          {!ev.achieved && ev.warning && <div className="small">⚠ 警告：連続未達 {ev.consecutiveMisses}回（解任制度は現在停止中）</div>}
        </div>
        {ev.retainedByImprovement && (
          <div className="card" role="status">
            <strong>目標未達だが大幅改善のため続投</strong>
            <div className="small">勝利数 {ev.winsDelta >= 0 ? "+" : ""}{ev.winsDelta} ／ 順位 {ev.rankDelta >= 0 ? "+" : ""}{ev.rankDelta}（前年比。+は向上）</div>
          </div>
        )}
        {ev.statusAfter === 'fired' && <div className="card danger over" role="alert">連続未達のため解任されました</div>}
        <div className="card">
          <strong>収入</strong>
          <div className="row between small"><span>入場料</span><span>{formatMoney(f.gate)}</span></div>
          <div className="row between small"><span>グッズ</span><span>{formatMoney(f.goods)}</span></div>
          <div className="row between small"><span>放映権</span><span>{formatMoney(f.broadcast)}</span></div>
          <div className="row between small"><span>スポンサー</span><span>{formatMoney(f.sponsor)}</span></div>
          <div className="row between small"><span>球場内売上</span><span>{formatMoney(f.concessions)}</span></div>
          <div className="row between small"><span>ファンクラブ</span><span>{formatMoney(f.fanClub)}</span></div>
          <div className="row between small"><span>ポストシーズン</span><span>{formatMoney(f.postseason)}</span></div>
          <div className="row between"><span>合計</span><strong><CountUp value={f.total} format={formatMoney} /></strong></div>
        </div>
        <div className="card">
          <div className="row between"><span>予算</span><span>{formatMoney(f.budgetBefore)} → <strong><CountUp value={f.budgetAfter} format={formatMoney} /></strong></span></div>
          <div className="row between"><span>人気</span><span>{f.popularityBefore} → <strong>{f.popularityAfter}</strong></span></div>
        </div>

    </>
  );
  // 背景は FA 交渉の結果と同じ事務所の絵（先読み済みの画像を使い回す）。文字が読めるよう半透明パネルで重ねる
  return (
    <SceneBackground
      src="./bg/office.webp"
      imgW={852}
      imgH={1846}
      fallback={
        <section className="screen">
          {body}
          <div className="sticky-bar"><button className="btn primary" onClick={onNext}>{label}</button></div>
        </section>
      }
    >
      <div className="scene-scroll"><div className="scene-col"><FitBox bottom={84}>{body}</FitBox></div></div>
      <div className="fa-btn-cover fa-btn-fixed" />
      <button type="button" className="fa-btn fa-btn-fixed" onClick={onNext}>{label}</button>
    </SceneBackground>
  );
}
