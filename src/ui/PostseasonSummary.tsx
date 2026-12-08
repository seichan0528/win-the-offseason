import type { GameState, LeagueId, SeriesResult } from '../sim/types';
import type { YearResult } from '../sim/year';
import { teamName } from './format';
import { titleLines } from './shareData';
import { TeamLogo } from './TeamLogo';

const LEAGUES: LeagueId[] = ['east', 'west'];

/** 自球団がポストシーズンに出た（CS 以降に進んだ）か、日本一か */
export function myPostseason(before: GameState, result: YearResult): { played: boolean; champion: boolean } {
  const po = result.postseason;
  const me = before.playerTeamId;
  const inv = (x: SeriesResult) => x.teamA === me || x.teamB === me;
  const champion = po.champion === me;
  const played = champion || inv(po.japanSeries) || (['east', 'west'] as const).some((lg) => inv(po.firstStage[lg]) || inv(po.finalStage[lg]));
  return { played, champion };
}

/** シーズンのまとめに載せるポストシーズンの情報：日本一の球団（ロゴ付き）と、自球団が関わったシリーズ（1行ずつ） */
export function PostseasonSummary({ before, result }: { before: GameState; result: YearResult }) {
  const po = result.postseason;
  const teams = before.teams;
  const me = before.playerTeamId;
  const myTeam = result.state.teams.find((t) => t.id === me) ?? teams.find((t) => t.id === me)!;
  const involved = (x: SeriesResult) => x.teamA === me || x.teamB === me;

  const rounds: { key: string; label: string; s: SeriesResult; final?: boolean }[] = [];
  for (const lg of LEAGUES) {
    if (lg !== myTeam.league) continue;
    if (involved(po.firstStage[lg])) rounds.push({ key: `f-${lg}`, label: 'CS 1st', s: po.firstStage[lg] });
    if (involved(po.finalStage[lg])) rounds.push({ key: `n-${lg}`, label: 'CS Final', s: po.finalStage[lg] });
  }
  if (involved(po.japanSeries)) rounds.push({ key: 'js', label: '日本シリーズ', s: po.japanSeries, final: true });

  return (
    <div className="po-sum">
      {po.champion === me && (
        <div className="po-champ-banner" role="status">
          <TeamLogo teamId={me} size={44} />
          <span>日本一</span>
          <TeamLogo teamId={me} size={44} />
        </div>
      )}
      <div className={`po-champ${po.champion === me ? ' mine' : ''}`}>
        <TeamLogo teamId={po.champion} size={36} />
        <div>
          <div className="po-champ-label">日本一</div>
          <div className="po-champ-name">{teamName(teams, po.champion)}</div>
        </div>
      </div>

      {rounds.length === 0 ? (
        <div className="muted small">今季はポストシーズン進出ならず</div>
      ) : (
        <div className="po-rounds">
          {rounds.map(({ key, label, s, final }) => {
            const meIsA = s.teamA === me;
            const myWins = meIsA ? s.winsA : s.winsB;
            const oppWins = meIsA ? s.winsB : s.winsA;
            const opp = meIsA ? s.teamB : s.teamA;
            const won = s.winner === me;
            return (
              <div key={key} className="po-row">
                <span className="po-round">{label}</span>
                <span className="po-score">
                  <TeamLogo teamId={me} size={24} />
                  <strong>{myWins}勝{oppWins}敗</strong>
                  <TeamLogo teamId={opp} size={24} title={teamName(teams, opp)} />
                </span>
                <span className={`po-badge ${won ? 'win' : 'lose'}`}>{won ? (final ? '日本一' : '突破') : '敗退'}</span>
              </div>
            );
          })}
        </div>
      )}

    </div>
  );
}

/** 自球団のタイトル（MVP・首位打者など）を1行ずつ。「今期の成績」のすぐ下に置く */
export function OwnTitles({ result }: { result: YearResult }) {
  const st = result.state;
  const myTeam = st.teams.find((t) => t.id === st.playerTeamId)!;
  const titles = titleLines(result, myTeam).filter((l) => l.label !== '主力');
  if (titles.length === 0) return null;
  return (
    <div className="card po-titles">
      <div className="po-titles-head">自球団のタイトル</div>
      {titles.map((l) => (
        <div key={l.label} className="po-title-row small">
          <span className="po-title-name">{l.name}</span>
          <span><strong className="po-title-label">{l.label}</strong> <span className="muted">{l.stat}</span></span>
        </div>
      ))}
    </div>
  );
}
