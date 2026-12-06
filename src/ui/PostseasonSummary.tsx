import { LEAGUE_NAMES } from '../data/names';
import { experienceLabel, postseasonExperienceEnabled } from '../sim/experience';
import type { GameState, LeagueAwards, LeagueId, SeriesResult } from '../sim/types';
import type { YearResult } from '../sim/year';
import { findPlayer, playerLabel, teamName } from './format';

const LEAGUES: LeagueId[] = ['east', 'west'];

/** シーズンのまとめに載せるポストシーズンの情報：日本一の球団、自球団が関わったシリーズ、自球団のタイトル */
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

export function PostseasonSummary({ before, result }: { before: GameState; result: YearResult }) {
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
    <>
      <strong className="sec-title">ポストシーズン</strong>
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
    </>
  );
}

