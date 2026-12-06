import { useEffect, useState } from 'react';
import { useScrollTop } from './useScrollTop';
import { CountUp } from './CountUp';
import { TeamLogo } from './TeamLogo';
import { LEAGUE_NAMES } from '../data/names';
import type { YearResult } from '../sim/year';
import type { GameState, LeagueAwards, LeagueId, SeriesResult, StandingRow } from '../sim/types';
import { experienceLabel, postseasonExperienceEnabled } from '../sim/experience';
import { findPlayer, fmtPct, formatMoney, playerLabel, teamName } from './format';

const LEAGUES: LeagueId[] = ['east', 'west'];
type Stage = 'season' | 'post' | 'owner';

interface Props {
  before: GameState;
  result: YearResult;
  onDone: () => void;
}

export function YearFlow({ before, result, onDone }: Props) {
  const ended = result.state.owner.status !== 'playing';
  const stages: Stage[] = ['season', 'post', 'owner'];
  const [idx, setIdx] = useState(0);
  useScrollTop(idx);
  const stage = stages[idx] as Stage;
  const next = () => (idx + 1 >= stages.length ? onDone() : setIdx(idx + 1));
  const lastLabel = ended ? '結果を見る' : 'シーズンのまとめへ';

  if (stage === 'season') return <SeasonStage before={before} result={result} onNext={next} />;
  if (stage === 'post') return <PostStage before={before} result={result} onNext={next} />;
  return <OwnerStage before={before} result={result} onNext={next} label={lastLabel} />;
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
  return (
    <section className="screen">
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
      <div className="sticky-bar">
        {done ? (
          <button className="btn primary" onClick={onNext}>ポストシーズンへ</button>
        ) : (
          <button className="btn primary" onClick={() => setM(months.length - 1)}>スキップ</button>
        )}
      </div>
    </section>
  );
}

function Series({ label, s, teams, me, exp }: { label: string; s: SeriesResult; teams: GameState['teams']; me?: string; exp?: Record<string, number> }) {
  const enabled = postseasonExperienceEnabled();
  const edge = enabled ? s.experienceEdge ?? 0 : 0;
  // experienceEdge は teamA から見た値
  const myEdge = me === s.teamA ? edge : me === s.teamB ? -edge : 0;
  const lab = (id: string) => (enabled && exp && exp[id] !== undefined ? experienceLabel(exp[id] as number) : null);
  return (
    <div>
      <div className="row between">
        <span className="muted small">{label}</span>
        <span>{teamName(teams, s.teamA)} {s.winsA}-{s.winsB} {teamName(teams, s.teamB)}　<strong>勝：{teamName(teams, s.winner)}</strong></span>
      </div>
      {lab(s.teamA) && lab(s.teamB) && (
        <div className="muted small">短期決戦の経験：{teamName(teams, s.teamA)} {lab(s.teamA)} ／ {teamName(teams, s.teamB)} {lab(s.teamB)}</div>
      )}
      {myEdge !== 0 && <div className="small"><strong>経験の差が影響（{myEdge > 0 ? "自球団に有利" : "自球団に不利"}）</strong></div>}
    </div>
  );
}

const AWARD_LABELS: [keyof LeagueAwards, string][] = [
  ['mvp', 'MVP'], ['battingAvg', '首位打者'], ['homeRuns', '本塁打王'], ['rbi', '打点王'],
  ['steals', '盗塁王'], ['wins', '最多勝'], ['era', '最優秀防御率'], ['saves', '最多セーブ'], ['holds', '最優秀中継ぎ'],
];

function PostStage({ before, result, onNext }: { before: GameState; result: YearResult; onNext: () => void }) {
  const po = result.postseason;
  const teams = before.teams;
  const me = before.playerTeamId;
  const mine = po.champion === me;
  const involved = (x: SeriesResult) => x.teamA === me || x.teamB === me;
  const myLeague = teams.find((t) => t.id === me)!.league;
  const showCs = LEAGUES.filter((lg) => lg === myLeague && (involved(po.firstStage[lg]) || involved(po.finalStage[lg])));
  const showJs = involved(po.japanSeries);
  const myAwards = LEAGUES.map((lg) => ({
    lg,
    list: AWARD_LABELS.flatMap(([k, label]) => {
      const p = findPlayer(teams, result.season.awards[lg][k]);
      return p && teams.find((t) => t.id === me)!.players.some((x) => x.id === p.id) ? [{ label, p }] : [];
    }),
  })).filter((x) => x.list.length > 0);
  return (
    <section className="screen">
      <h2>ポストシーズン</h2>
      <div className={`banner${mine ? ' win' : ''}`}>日本一：{teamName(teams, po.champion)}</div>
      {showCs.length === 0 && !showJs && <div className="card muted">今季はポストシーズン進出ならず</div>}
      {showCs.map((lg) => (
        <div key={lg} className="card">
          <strong>{LEAGUE_NAMES[lg]} クライマックスシリーズ</strong>
          {involved(po.firstStage[lg]) && <Series label="1st" s={po.firstStage[lg]} teams={teams} />}
          {involved(po.finalStage[lg]) && <Series label="ファイナル" s={po.finalStage[lg]} teams={teams} />}
        </div>
      ))}
      {showJs && (
        <div className="card">
          <strong>日本シリーズ</strong>
          <Series label="" s={po.japanSeries} teams={teams} />
        </div>
      )}
      {myAwards.map(({ lg, list }) => (
        <div key={lg} className="card">
          <strong>自球団のタイトル（{LEAGUE_NAMES[lg]}）</strong>
          {list.map(({ label, p }) => (
            <div key={label} className="row between small"><span className="muted">{label}</span><span>{playerLabel(p)}</span></div>
          ))}
        </div>
      ))}
      <div className="sticky-bar"><button className="btn primary" onClick={onNext}>オーナー評価へ</button></div>
    </section>
  );
}

function OwnerStage({ result, onNext, label }: { before: GameState; result: YearResult; onNext: () => void; label: string }) {
  const ev = result.evaluation;
  const f = result.finance;
  return (
    <section className="screen">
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
      <div className="sticky-bar"><button className="btn primary" onClick={onNext}>{label}</button></div>
    </section>
  );
}
