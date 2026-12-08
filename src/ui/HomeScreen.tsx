import { useMemo, useState } from 'react';
import { ProYears } from './ProYears';
import { calcOverall, playerRank } from '../sim/player';
import type { AwakeningRecord } from '../sim/awakening';
import { rankFromOverall } from '../sim/player';
import { FlashOverlay } from './DraftScreen';
import { postseasonExperience, postseasonExperienceEnabled } from '../sim/experience';
import { summarizeRoster, teamBudget } from '../sim/constraints';
import { getLastSeasonStats } from '../sim/season';
import { offseasonReady } from '../sim/year';
import { OWNER, ROSTER_LIMIT } from '../data/balance';
import { LEAGUE_NAMES } from '../data/names';
import type { GameState, Player } from '../sim/types';
import { careerLabel, formatMoney, playerLabel, roleLabel, playerLines, vetClass } from './format';
import { LongPressHint, usePlayerPopup } from './PlayerPopup';
import { TeamLogo } from './TeamLogo';
import { RankBadge } from './RankBadge';

type SortKey = 'overall' | 'age' | 'proYears' | 'salary' | 'years' | 'avg' | 'hr' | 'rbi' | 'era' | 'wins' | 'saves';
interface SortDef { key: SortKey; label: string; dir: 1 | -1; stat?: 'batter' | 'pitcher' }
const SORTS: SortDef[] = [
  { key: 'overall', label: '総合力', dir: -1 },
  { key: 'age', label: '年齢', dir: 1 },
  { key: 'proYears', label: 'プロ年数', dir: -1 },
  { key: 'salary', label: '年俸', dir: -1 },
  { key: 'years', label: '契約年数', dir: 1 },
  { key: 'avg', label: '打率', dir: -1, stat: 'batter' },
  { key: 'hr', label: '本塁打', dir: -1, stat: 'batter' },
  { key: 'rbi', label: '打点', dir: -1, stat: 'batter' },
  { key: 'era', label: '防御率', dir: 1, stat: 'pitcher' },
  { key: 'wins', label: '勝利', dir: -1, stat: 'pitcher' },
  { key: 'saves', label: 'セーブ', dir: -1, stat: 'pitcher' },
];

function sortValue(game: GameState, p: Player, k: SortKey): number | null {
  switch (k) {
    case 'overall': return calcOverall(p);
    case 'age': return p.age;
    case 'proYears': return p.proYears;
    case 'salary': return p.contract.salary;
    case 'years': return p.contract.yearsLeft;
  }
  const st = getLastSeasonStats(game, p.id);
  const s = st.first ?? st.farm;
  if (!s) return null;
  if (s.kind === 'batter') return k === 'avg' ? s.avg : k === 'hr' ? s.hr : k === 'rbi' ? s.rbi : null;
  return k === 'era' ? s.era : k === 'wins' ? s.wins : k === 'saves' ? s.saves : null;
}

export function HomeScreen({ game, awakenings = [], onAwakeningsClose, onPlay, onStep, onQuit }: { game: GameState; awakenings?: AwakeningRecord[]; onAwakeningsClose?: () => void; onPlay: () => void; onStep: () => void; onQuit: () => void }) {
  const team = game.teams.find((t) => t.id === game.playerTeamId)!;
  const sum = useMemo(() => summarizeRoster(team.players), [team]);
  const budget = teamBudget(team);
  const over = sum.payroll - budget;
  const [tab, setTab] = useState<'pitcher' | 'batter'>('pitcher');
  const [sortKey, setSortKey] = useState<SortKey>('overall');
  const options = SORTS.filter((s) => !s.stat || s.stat === tab);
  const def = options.find((s) => s.key === sortKey) ?? (options[0] as SortDef);

  const rows = useMemo(() => {
    const list = team.players.filter((p) => p.kind === tab);
    return [...list].sort((a, b) => {
      const va = sortValue(game, a, def.key);
      const vb = sortValue(game, b, def.key);
      if (va === null && vb === null) return a.id.localeCompare(b.id);
      if (va === null) return 1;
      if (vb === null) return -1;
      return def.dir * (va - vb) || a.id.localeCompare(b.id);
    });
  }, [game, team, tab, def]);

  const pp = usePlayerPopup(game);
  const goal = game.owner.goal;
  const exp = postseasonExperience(game, game.playerTeamId);
  const ready = offseasonReady(game);
  const STEP_BUTTON = { summary: "シーズンのまとめへ", draft: "ドラフト会議へ", release: "戦力外の選択へ", fa: "FA・自由契約へ", contracts: "契約更改へ" } as const;
  const blocked = game.phase === 'ready' && !ready.ok;

  const mineAw = awakenings.filter((a) => a.teamId === game.playerTeamId);
  const otherAw = awakenings.filter((a) => a.teamId !== game.playerTeamId);
  const awLines = [
    ...mineAw.map((a) => `${a.name.family} ${a.name.given}　${a.draftRound ? `${a.draftedAs === 'development' ? '育成' : 'ドラフト'}${a.draftRound}位入団 → ` : ''}総合力 ${rankFromOverall(a.overallBefore)}→${rankFromOverall(a.overallAfter)}`),
    ...(otherAw.length ? [`他球団でも${otherAw.length}人が覚醒（${otherAw.slice(0, 2).map((a) => `${a.name.family}${a.name.given}`).join('、')}${otherAw.length > 2 ? 'ほか' : ''}）`] : []),
  ];

  return (
    <section className="screen">
      {pp.node}
      {awLines.length > 0 && onAwakeningsClose && (
        <FlashOverlay flash={{ title: mineAw.length ? '覚醒！' : '他球団で覚醒', lines: awLines, tone: mineAw.length ? 'win' : undefined }} onClose={onAwakeningsClose} />
      )}
      <header className="front">
        <div className="muted small">{game.year}年目／最大{OWNER.maxYears}年{game.phase === 'ready' ? "" : "（オフ）"} ／ {LEAGUE_NAMES[team.league]}</div>
        <h2 className="row"><TeamLogo teamId={team.id} size={40} />{team.name}</h2>
      </header>

      <div className={`card${game.owner.warning ? ' danger' : ''}`}>
        <div className="muted small">今年のオーナー目標</div>
        <strong>{goal.text}</strong>
        {game.owner.warning && (
          <div className="over" role="alert">⚠ 警告：前年は目標未達でした。今年も未達だと解任されます。</div>
        )}
      </div>

      {postseasonExperienceEnabled() && (
        <div className="card">
          <div className="row between"><span>短期決戦の経験</span><strong>{exp.label}</strong></div>
          <div className="muted small">CS・日本シリーズは経験の差が勝敗に影響します。初出場は不利</div>
        </div>
      )}

      <div className={`card budget${over > 0 ? ' danger' : ''}`}>
        <div className="row between"><span>使える予算</span><strong>{formatMoney(budget)}</strong></div>
        {budget !== team.budget && <div className="muted small">予算 {formatMoney(team.budget)} − 違約金 {formatMoney(team.budget - budget)}</div>}
        <div className="row between"><span>年俸総額</span><strong>{formatMoney(sum.payroll)}</strong></div>
        {over > 0 ? (
          <div className="over" role="alert">⚠ 予算を {formatMoney(over)} 超過しています</div>
        ) : (
          <div className="ok">予算内です</div>
        )}
        <div className="muted small">
          支配下 {sum.regularCount}/{ROSTER_LIMIT}人 ／ 育成 {sum.developmentCount}人 ／ 人気 {team.popularity}
        </div>
      </div>

      {game.phase !== 'ready' && <p className="notice">"オフの手順：まとめ → 戦力外 → ドラフト → FA・自由契約 → 契約更改。主ボタンで現在の段階に進みます。"</p>}

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'pitcher'} className={tab === 'pitcher' ? 'active' : ''} onClick={() => setTab('pitcher')}>投手</button>
        <button role="tab" aria-selected={tab === 'batter'} className={tab === 'batter' ? 'active' : ''} onClick={() => setTab('batter')}>野手</button>
      </div>

      <label className="sort">
        並べ替え
        <select value={def.key} onChange={(e) => setSortKey(e.target.value as SortKey)}>
          {options.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </label>

      <LongPressHint />
      <ul className="list list-scroll">
        {rows.map((p) => (
          <li key={p.id} {...pp.bind(p.id)} className={`lp card player${vetClass(p)}`}>
            <RankBadge rank={playerRank(p)} />
            <div className="grow">
              <strong>{playerLabel(p)}</strong>{p.awakenedYear !== undefined && <span className="tag awaken">覚醒</span>}
              <div className="muted small meta1">
                {p.contract.yearsLeft === 0 && game.phase !== 'summary' && game.phase !== 'ready' && <span className="tag">契約満了</span>}{roleLabel(p)}・{p.age}歳・<ProYears n={p.proYears} />{careerLabel(p) ? `・${careerLabel(p)}` : ''}・{p.squad === 'regular' ? '支配下' : '育成'}
              </div>
              <div className="muted small">年俸 {formatMoney(p.contract.salary)} ／ 残り{p.contract.yearsLeft}年</div>
              {playerLines(game, p.id).map((l, i) => (
                <div key={i} className="small">{l.label && <span className="tag">{l.label}</span>}{l.text}</div>
              ))}
            </div>
          </li>
        ))}
      </ul>

      <div className="sticky-bar col">
        {blocked && <div className="over small" role="alert">{ready.blockers[0]?.message}</div>}
        <div className="row">
        {game.lastSeasonStats.year === 0 && <button type="button" className="btn" onClick={onQuit}>タイトルへ</button>}
        <button type="button" className="btn primary" disabled={blocked} onClick={game.phase === 'ready' ? onPlay : onStep}>
          {game.phase === 'ready' ? `${game.year}年目のシーズン開始` : STEP_BUTTON[game.phase]}
        </button>
        </div>
      </div>
    </section>
  );
}
