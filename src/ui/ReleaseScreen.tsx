import { useEffect, useMemo, useState } from 'react';
import { ROSTER_LIMIT } from '../data/balance';
import { summarizeRoster } from '../sim/constraints';
import { releasePlayer } from '../sim/contracts';
import type { ExpiredContract, Retirement } from '../sim/offseason';
import { calcOverall, rankFromOverall } from '../sim/player';
import { getLastSeasonStats } from '../sim/season';
import type { GameState } from '../sim/types';
import { FlashOverlay, type Flash } from './DraftScreen';
import { formatMoney, playerLabel, roleLabel, statLines } from './format';
import { RankBadge } from './RankBadge';

interface Props {
  game: GameState;
  /** first=シーズン直後の戦力外 / second=ドラフト後の第二次戦力外（新人を含め枠を整理） */
  stage?: 'first' | 'second';
  retired?: Retirement[];
  expired?: ExpiredContract[];
  onSync: (g: GameState) => void;
  onFront: () => void;
  /** auto=true: 自球団もおまかせで戦力外を決める */
  onFinish: (g: GameState, auto: boolean) => void;
}

/** 戦力外の選択。契約が残っていても切れるが、取り返しがつかないので画面内で2段階確認する */
export function ReleaseScreen({ game, stage = 'first', retired = [], expired = [], onSync, onFront, onFinish }: Props) {
  const second = stage === 'second';
  const [gs, setGs] = useState(game);
  const [tab, setTab] = useState<'expired' | 'pitcher' | 'batter'>(stage !== 'second' && game.teams.find((t) => t.id === game.playerTeamId)!.players.some((p) => p.contract.yearsLeft === 0) ? 'expired' : 'pitcher');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  useEffect(() => { onSync(gs); }, [gs]); // eslint-disable-line react-hooks/exhaustive-deps

  const me = gs.playerTeamId;
  const team = gs.teams.find((t) => t.id === me)!;
  const sum = summarizeRoster(team.players);
  const expiredSet = new Set(expired.map((e) => e.playerId));
  const myRetired = retired.filter((r) => r.teamId === me);
  const rows = useMemo(
    () =>
      team.players
        .filter((p) => (tab === 'expired' ? p.contract.yearsLeft === 0 : p.kind === tab))
        .sort((a, b) => calcOverall(a) - calcOverall(b) || (a.id < b.id ? -1 : 1)),
    [team, tab],
  );

  const cut = (id: string) => {
    const p = team.players.find((x) => x.id === id)!;
    const r = releasePlayer(gs, id);
    if (!r.ok) return;
    setGs(r.state);
    setConfirmId(null);
    setFlash({ title: '戦力外通告', lines: [`${playerLabel(p)}（${p.age}歳）は自由契約になりました`], tone: 'lose' });
  };

  return (
    <section className="screen tall">
      {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
      <header>
        <div className="muted small">{gs.year}年目 オフ</div>
        <h2>{second ? '第二次戦力外' : '戦力外の選択'}</h2>
      </header>
      <div className="card">
        <div className="row between small"><span>年俸総額 / 予算</span><strong className={sum.payroll > team.budget ? 'over' : ''}>{formatMoney(sum.payroll)} / {formatMoney(team.budget)}</strong></div>
        <div className="row between small"><span>支配下</span><strong>{sum.regularCount}/{ROSTER_LIMIT}人 ／ 育成 {sum.developmentCount}人</strong></div>
      </div>
      {myRetired.length > 0 && (
        <div className="card">
          <strong>引退（{myRetired.length}人）</strong>
          {myRetired.map((r) => <div key={r.player.id} className="small">{playerLabel(r.player)}（{r.player.age}歳）</div>)}
        </div>
      )}
      <p className="notice">{second ? 'ドラフトで指名した新人を含め、枠を整理できます。切らなくても（0人でも）進めます。' : '切る選手を選んでください。切らなくても進めます。契約満了の選手は、あとでFA・契約更改で扱います。'}</p>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'expired'} className={tab === 'expired' ? 'active' : ''} onClick={() => setTab('expired')}>契約満了</button>
        <button role="tab" aria-selected={tab === 'pitcher'} className={tab === 'pitcher' ? 'active' : ''} onClick={() => setTab('pitcher')}>投手</button>
        <button role="tab" aria-selected={tab === 'batter'} className={tab === 'batter' ? 'active' : ''} onClick={() => setTab('batter')}>野手</button>
      </div>
      <ul className="list">
        {rows.length === 0 && <li className="card muted">該当する選手はいません</li>}
        {rows.map((p) => (
          <li key={p.id} className="card player">
            <RankBadge rank={rankFromOverall(calcOverall(p))} />
            <div className="grow">
              <strong>{playerLabel(p)}</strong>
              {(expiredSet.has(p.id) || p.contract.yearsLeft === 0) && <span className="tag">契約満了</span>}
              <div className="muted small">{p.age}歳 ／ プロ{p.proYears}年目 ／ {roleLabel(p)} ／ {p.squad === 'regular' ? '支配下' : '育成'}</div>
              <div className="muted small">年俸 {formatMoney(p.contract.salary)} ／ 残り{p.contract.yearsLeft}年</div>
              {statLines(getLastSeasonStats(gs, p.id)).map((l, i) => <div key={i} className="small">{l.label && <span className="tag">{l.label}</span>}{l.text}</div>)}
              {confirmId === p.id ? (
                <div className="row">
                  <button type="button" className="btn grow danger-btn" onClick={() => cut(p.id)}>本当に戦力外（取り消し不可）</button>
                  <button type="button" className="btn" onClick={() => setConfirmId(null)}>やめる</button>
                </div>
              ) : (
                <button type="button" className="btn" onClick={() => setConfirmId(p.id)}>戦力外にする</button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="sticky-bar col">
        <div className="row">
          <button type="button" className="btn" onClick={onFront}>フロントへ</button>
          <button type="button" className="btn grow" onClick={() => onFinish(gs, true)}>おまかせ</button>
        </div>
        <button type="button" className="btn primary" onClick={() => onFinish(gs, false)}>{second ? '戦力外を締め切る（FAへ）' : '戦力外を締め切る（ドラフトへ）'}</button>
      </div>
    </section>
  );
}
