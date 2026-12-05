import { OWNER } from '../data/balance';
import { LEAGUE_NAMES } from '../data/names';
import type { GameState } from '../sim/types';
import type { YearResult } from '../sim/year';
import { REACH_LABEL, findPlayer, playerLabel } from './format';

interface Props { before: GameState; result: YearResult; onAgain: () => void }

export function buildShareText(before: GameState, result: YearResult): string {
  const st = result.state;
  const me = st.teams.find((t) => t.id === st.playerTeamId)!;
  const ev = result.evaluation;
  const mvpId = result.season.awards[me.league].mvp;
  const mvp = findPlayer(before.teams, mvpId);
  const mvpName = mvp ? playerLabel(mvp) : 'なし';
  const head =
    st.owner.status === 'cleared'
      ? `最下位球団を${ev.year}年目で日本一に！`
      : st.owner.status === 'fired'
        ? `${ev.year}年目で解任… 最終順位${ev.rank}位`
        : `${OWNER.maxYears}年で日本一に届かず…`;
  return `${head}\n球団：${me.name}（架空）\nMVP：${mvpName}\n#ゼロから日本一`;
}

export function EndingScreen({ before, result, onAgain }: Props) {
  const st = result.state;
  const me = st.teams.find((t) => t.id === st.playerTeamId)!;
  const status = st.owner.status;
  const ev = result.evaluation;
  const title = status === 'cleared' ? `${ev.year}年目で日本一！` : status === 'fired' ? `${ev.year}年目に解任` : `${OWNER.maxYears}年で日本一に届かず`;

  const share = () => {
    const text = buildShareText(before, result);
    window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };

  return (
    <section className="screen">
      <div className={`banner${status === 'cleared' ? ' win' : ' lose'}`}>{title}</div>
      <div className="muted">{me.name} ／ {LEAGUE_NAMES[me.league]}</div>
      <div className="card">
        <strong>年表</strong>
        <ul className="list">
          {st.owner.history.map((h) => (
            <li key={h.year} className="small row between">
              <span>{h.year}年目 {h.rank}位 {h.wins}勝{h.losses}敗</span>
              <span>{REACH_LABEL[h.reached]}{h.achieved ? '' : '（目標未達）'}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="sticky-bar">
        <button className="btn" onClick={onAgain}>もう一度</button>
        <button className="btn primary" onClick={share}>Xでシェア</button>
      </div>
    </section>
  );
}
