import { useEffect, useMemo, useState } from 'react';
import { poolAskingDevelopment, releasePenalty, releasePlayer, releaseSlots, releaseToDevelopment } from '../sim/contracts';
import type { ExpiredContract, Retirement } from '../sim/offseason';
import { calcOverall, rankFromOverall } from '../sim/player';
import { getLastSeasonStats } from '../sim/season';
import type { GameState } from '../sim/types';
import { FlashOverlay, type Flash } from './DraftScreen';
import { formatMoney, playerLabel, roleLabel, statLines } from './format';
import { BudgetInfo } from './BudgetInfo';
import { RankBadge } from './RankBadge';

const penaltyText = (total: number) => (total > 0 ? `違約金 ${formatMoney(total)}（翌シーズンの予算から一括で引かれます）` : '違約金なし（契約満了）');

const LIMIT_TEXT = '戦力外の上限人数に達しています';
const VIO: Record<string, string> = {
  roster_over: '支配下枠が上限です',
  development_over: '育成枠が上限です',
  payroll_over: '年俸総額が予算を超えます',
  budget_over_cap: '予算の上限を超えます',
};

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
  const [confirmKind, setConfirmKind] = useState<'cut' | 'dev'>('cut');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  useEffect(() => { onSync(gs); }, [gs]); // eslint-disable-line react-hooks/exhaustive-deps

  const me = gs.playerTeamId;
  const team = gs.teams.find((t) => t.id === me)!;
  const expiredSet = new Set(expired.map((e) => e.playerId));
  const myRetired = retired.filter((r) => r.teamId === me);
  const rows = useMemo(
    () =>
      team.players
        .filter((p) => (tab === 'expired' ? p.contract.yearsLeft === 0 : p.kind === tab))
        .sort((a, b) => calcOverall(a) - calcOverall(b) || (a.id < b.id ? -1 : 1)),
    [team, tab],
  );

  const slots = releaseSlots(gs);
  const full = slots.active && slots.remaining <= 0;
  const ask = (id: string, kind: 'cut' | 'dev') => { setConfirmId(id); setConfirmKind(kind); setErrMsg(null); };
  const dev = (id: string) => {
    const p = team.players.find((x) => x.id === id)!;
    const r = releaseToDevelopment(gs, id);
    if (!r.ok) {
      const v = r.violations ?? [];
      setErrMsg(r.reason === 'limit' ? LIMIT_TEXT : r.reason === 'bad_offer' ? '育成の年俸の範囲外です' : r.reason === 'constraint' ? '育成再契約できません：' + (v.length ? v.map((x) => VIO[x.code]).join(' ／ ') : '育成枠・予算の都合') : r.reason === 'not_regular' ? '支配下の選手のみ対象です' : '育成再契約できません');
      return;
    }
    setGs(r.state);
    setConfirmId(null);
    setErrMsg(null);
    setFlash({ title: '育成で再契約', lines: [`${playerLabel(p)}は育成選手として残ります`] });
  };

  const cut = (id: string) => {
    const p = team.players.find((x) => x.id === id)!;
    const r = releasePlayer(gs, id);
    if (!r.ok) { setErrMsg(r.reason === 'limit' ? LIMIT_TEXT : '戦力外にできません'); return; }
    setErrMsg(null);
    setGs(r.state);
    setConfirmId(null);
    setFlash({ title: '戦力外通告', lines: [`${playerLabel(p)}（${p.age}歳）は自由契約になりました`, r.penalty && r.penalty.total > 0 ? `違約金 ${formatMoney(r.penalty.total)}` : '違約金なし'], tone: 'lose' });
  };

  return (
    <section className="screen tall">
      {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
      <header>
        <div className="muted small">{gs.year}年目 オフ</div>
        <h2>{second ? '第二次戦力外' : '戦力外の選択'}</h2>
      </header>
      <BudgetInfo game={gs} />
      <div className={`card${full ? ' danger' : ''}`} role="status">
        <strong>戦力外 あと {slots.remaining} 人</strong>
        <span className="muted small">（上限{slots.limit}人／育成再契約を含む）</span>
        {full && <div className="over small">上限に達したので、これ以上は戦力外・育成再契約にできません</div>}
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
                <>
                  <div className="small over">
                    {confirmKind === "dev"
                      ? "支配下枠が1つ空き、育成選手として残ります（違約金なし、他球団に取られません）"
                      : penaltyText(releasePenalty(gs, p.id)?.total ?? 0)}
                  </div>
                  {errMsg && <div className="small over" role="alert">{errMsg}</div>}
                  <div className="row">
                    {confirmKind === "dev"
                      ? <button type="button" className="btn grow" onClick={() => dev(p.id)}>育成で再契約する（{formatMoney(poolAskingDevelopment(p).salary)}）</button>
                      : <button type="button" className="btn grow danger-btn" onClick={() => cut(p.id)}>本当に戦力外（取り消し不可）</button>}
                    <button type="button" className="btn" onClick={() => { setConfirmId(null); setErrMsg(null); }}>やめる</button>
                  </div>
                </>
              ) : (
                <div className="row">
                  <button type="button" className="btn grow" disabled={full} onClick={() => ask(p.id, "cut")}>戦力外（自由契約）</button>
                  {p.squad === "regular" && <button type="button" className="btn grow" disabled={full} onClick={() => ask(p.id, "dev")}>育成で再契約</button>}
                </div>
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
