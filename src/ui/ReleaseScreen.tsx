import { useEffect, useMemo, useRef, useState } from 'react';
import { ProYears } from './ProYears';
import { ROSTER_LIMIT } from '../data/balance';
import { summarizeRoster, teamBudget } from '../sim/constraints';
import { offseasonPenalties } from '../sim/contracts';
import { finishRelease } from '../sim/offseasonFlow';
import { releasableRoster, releasePenalty, releasePlayer, releaseToDevelopment } from '../sim/contracts';
import type { ExpiredContract, Retirement } from '../sim/offseason';
import { calcOverall, rankFromOverall } from '../sim/player';
import type { GameState } from '../sim/types';
import { FlashOverlay, type Flash } from './DraftScreen';
import { playSe } from './sound';
import { useScrollTop } from './useScrollTop';
import { ConfirmDialog } from './ConfirmDialog';
import { formatMoney, playerLabel, roleLabel, statSummary, vetClass } from './format';
import { LongPressHint, usePlayerPopup } from './PlayerPopup';
import { RankBadge } from './RankBadge';

const VIO: Record<string, string> = {
  roster_over: '支配下枠が上限です',
  development_over: '育成枠が上限です',
  payroll_over: '年俸総額が予算を超えます',
  budget_over_cap: '予算の上限を超えます',
};

interface Props {
  game: GameState;
  retired?: Retirement[];
  expired?: ExpiredContract[];
  onSync: (g: GameState) => void;
  onFront: () => void;
  /** auto=true: 自球団もおまかせで戦力外を決める */
  onFinish: (g: GameState, auto: boolean) => void;
}

/** 戦力外の選択。チェックした選手をまとめて戦力外または育成契約にする（確認なしで即実行） */
export function ReleaseScreen({ game, retired = [], expired = [], onSync, onFront, onFinish }: Props) {
  const [gs, setGs] = useState(game);
  const pp = usePlayerPopup(gs, (pl) => {
    const pen = releasePenalty(gs, pl.id)?.total ?? 0;
    return <div className="small">戦力外にした場合の違約金：<strong className={pen > 0 ? 'over' : ''}>{pen > 0 ? formatMoney(pen) : 'なし'}</strong></div>;
  });
  const [tab, setTab] = useState<'expired' | 'pitcher' | 'batter'>(game.teams.find((t) => t.id === game.playerTeamId)!.players.some((p) => p.contract.yearsLeft === 0) ? 'expired' : 'pitcher');
  // タブを切り替えたら、一覧を先頭から表示する
  useScrollTop(tab);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** この画面で育成契約に切り替えた選手（一覧から外す） */
  const [devDone, setDevDone] = useState<Set<string>>(new Set());
  const [bulkErr, setBulkErr] = useState<string[]>([]);
  const [flash, setFlash] = useState<Flash | null>(null);
  const initialGame = useRef(game);
  const [confirm, setConfirm] = useState<'auto' | 'none' | null>(null);
  useEffect(() => { onSync(gs); }, [gs]); // eslint-disable-line react-hooks/exhaustive-deps

  const me = gs.playerTeamId;
  const team = gs.teams.find((t) => t.id === me)!;
  const nowIds = new Set(team.players.map((p) => p.id));
  const releasedAny = initialGame.current.teams.find((t) => t.id === me)!.players.some((p) => !nowIds.has(p.id));
  const expiredSet = new Set(expired.map((e) => e.playerId));
  const myRetired = retired.filter((r) => r.teamId === me);
  const roster = useMemo(() => releasableRoster(gs), [gs]);
  const rows = useMemo(
    () =>
      roster
        .filter((e) => e.player.proYears > 2)
        .filter((e) => !devDone.has(e.player.id))
        .filter((e) => (tab === 'expired' ? e.player.contract.yearsLeft === 0 : e.player.kind === tab && e.player.contract.yearsLeft > 0))
        .sort((a, b) => calcOverall(a.player) - calcOverall(b.player) || (a.player.id < b.player.id ? -1 : 1)),
    [roster, tab, devDone],
  );

  const toggle = (id: string) => {
    const n = new Set(selected);
    if (n.has(id)) n.delete(id); else n.add(id);
    setSelected(n);
  };
  // 選択中の選手（一覧に出ている戦力外の対象のみ）
  const picked = roster.filter((e) => selected.has(e.player.id));
  const pickedPenalty = picked.reduce((t, e) => t + e.penalty.total, 0);
  const cur = summarizeRoster(team.players);
  const after = {
    regular: cur.regularCount - picked.filter((e) => e.player.squad === 'regular').length,
    development: cur.developmentCount - picked.filter((e) => e.player.squad === 'development').length,
    payroll: cur.payroll - picked.reduce((t, e) => t + e.player.contract.salary, 0),
  };
  const devReason = (reason?: string, v: { code: string }[] = []) =>
    reason === 'recent_draftee' ? '今年・前年のドラフト指名選手は対象外です'
    : reason === 'bad_offer' ? '育成の年俸の範囲外です'
    : reason === 'constraint' ? '育成枠・予算の都合で契約できません' + (v.length ? '（' + v.map((x) => VIO[x.code] ?? x.code).join('／') + '）' : '')
    : reason === 'not_regular' ? 'すでに育成選手です' : '育成契約にできません';
  const pen = offseasonPenalties(gs);
  const overLimit = cur.regularCount > ROSTER_LIMIT;
  const overMsg = useMemo(() => (overLimit ? finishRelease(gs).blockers?.[0]?.message ?? `支配下が${cur.regularCount}人です。${ROSTER_LIMIT}人以下になるまで戦力外にしてください` : ''), [gs, overLimit, cur.regularCount]);
  const bulkDev = () => {
    let st = gs;
    const failed: string[] = [];
    const done: string[] = [];
    for (const e of picked) {
      if (!e.canToDevelopment) { failed.push(`${playerLabel(e.player)}：${e.player.squad === 'development' ? 'すでに育成選手です' : '育成契約にできません'}`); continue; }
      const r = releaseToDevelopment(st, e.player.id);
      if (r.ok) { st = r.state; done.push(e.player.id); }
      else failed.push(`${playerLabel(e.player)}：${devReason(r.reason, r.violations)}`);
    }
    setGs(st);
    if (done.length > 0) setDevDone(new Set([...devDone, ...done]));
    setSelected(new Set(picked.filter((e) => !done.includes(e.player.id)).map((e) => e.player.id)));
    setBulkErr(failed);
    if (done.length > 0) setFlash({ title: `${done.length}人を育成契約に`, lines: ['育成選手として残ります（違約金なし）'] });
  };
  const bulkCut = () => {
    let st = gs;
    const failed: string[] = [];
    const done: string[] = [];
    let penalty = 0;
    for (const e of picked) {
      const r = releasePlayer(st, e.player.id);
      if (r.ok) { st = r.state; done.push(e.player.id); penalty += r.penalty?.total ?? 0; }
      else failed.push(`${playerLabel(e.player)}：${r.reason === 'recent_draftee' ? '今年・前年のドラフト指名選手は戦力外にできません' : '戦力外にできません'}`);
    }
    setGs(st);
    setSelected(new Set(picked.filter((e) => !done.includes(e.player.id)).map((e) => e.player.id)));
    setBulkErr(failed);
    if (done.length > 0) playSe('release');
    if (done.length > 0) setFlash({ title: `${done.length}人に戦力外通告`, lines: [penalty > 0 ? `違約金 ${formatMoney(penalty)}` : '違約金なし'], tone: 'lose' });
  };

  return (
    <section className="screen tall list-screen">
      {pp.node}
      {confirm && (
        <ConfirmDialog
          message={confirm === 'auto' ? '戦力外にする選手を自動で選びます。\nよろしいですか？' : '戦力外0人のまま FA へ進みます。\nよろしいですか？'}
          onNo={() => setConfirm(null)}
          onYes={() => { const c = confirm; setConfirm(null); onFinish(gs, c === 'auto'); }}
        />
      )}
      {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
      <header>
        <div className="muted small">{gs.year}年目 オフ</div>
        <h2>戦力外</h2>
      </header>
      <div className={`card compact-card${overLimit ? ' danger' : ''}`} role={overLimit ? 'alert' : 'status'}>
        <div className="row between">
          <span>残り予算 <strong className={teamBudget(team) - cur.payroll < 0 ? 'over' : ''}>{formatMoney(teamBudget(team) - cur.payroll)}</strong></span>
          {pen.newTotal > 0 && <span className="small">違約金 <strong className="over">{formatMoney(pen.newTotal)}</strong></span>}
        </div>
        <div className="small">支配下 <strong className={overLimit ? 'over' : ''}>{cur.regularCount}</strong>/{ROSTER_LIMIT}人 ／ 育成 {cur.developmentCount}人 ／ 引退 {myRetired.length}人</div>
        {overLimit && <div className="over small">{overMsg}</div>}
      </div>
      <p className="notice">選手をタップして選び、下のボタンで「戦力外」か「育成契約」にします。切らなくても進めます。契約満了の選手は、あとでFA・契約更改で扱います。今年・前年のドラフト指名選手は戦力外にできません。</p>
      <div className="tabs-wrap"><div className="tabs" role="tablist">
        {([['expired', '契約満了'], ['pitcher', '投手'], ['batter', '野手']] as const).map(([key, label]) => {
          // そのタブに属する選手のうち選択中の人数（別のタブを開いていても、各タブの枠の中に出す）
          const n = picked.filter((e) => (key === 'expired' ? e.player.contract.yearsLeft === 0 : e.player.kind === key && e.player.contract.yearsLeft > 0)).length;
          return (
            <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
              {label}{n > 0 && <span className="tab-picked">選択中{n}人</span>}
            </button>
          );
        })}
      </div></div>
      <LongPressHint />
      <ul className="list list-scroll">
        {rows.length === 0 && <li className="card muted">該当する選手はいません</li>}
        {rows.map(({ player: p }) => (
          <li key={p.id} {...pp.bind(p.id)} role="checkbox" aria-checked={selected.has(p.id)} tabIndex={0} onClick={() => toggle(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(p.id); } }} className={`lp card player${vetClass(p)}${selected.has(p.id) ? " selected" : ""}`}>
            <RankBadge rank={rankFromOverall(calcOverall(p))} />
            <div className="grow">
              <div className="name-row">
                <strong>{playerLabel(p)}</strong>
                {(expiredSet.has(p.id) || p.contract.yearsLeft === 0) && <span className="tag">契約満了</span>}
                <span className="muted small meta-inline">{roleLabel(p)}・<ProYears n={p.proYears} />・{formatMoney(p.contract.salary)}</span>
              </div>
              {(() => {
                const ss = statSummary(gs, p.id);
                return (
                  <div className="stat-line">
                    <span className={`stat-big ${ss.tone}${ss.none ? ' none' : ''}`}>{ss.big}</span>
                    {ss.farm && <span className="tag">二軍</span>}
                    <span className="stat-sub">{ss.parts.map((x, i) => <span key={i} className={x.tone ? `hr-${x.tone}` : undefined}>{x.text}</span>)}</span>
                  </div>
                );
              })()}
              {selected.has(p.id) && <div className="small"><strong>✓ 選択中（タップで解除）</strong></div>}
            </div>
          </li>
        ))}
      </ul>
      <div className="sticky-bar col compact">
        {bulkErr.length > 0 && <div className="over small" role="alert">{bulkErr.map((e, i) => <div key={i}>{e}</div>)}</div>}
        {picked.length > 0 && (
          <div className="small">選択 {picked.length}人 ／ <strong>違約金 {pickedPenalty > 0 ? formatMoney(pickedPenalty) : "なし"}</strong> ／ 支配下 {after.regular}人・年俸 {formatMoney(after.payroll)}</div>
        )}
        <div className="row">
          <button type="button" className="btn grow danger-btn btn-fit" disabled={picked.length === 0} onClick={() => { setBulkErr([]); bulkCut(); }}>{picked.length}人を戦力外</button>
          <button type="button" className="btn grow btn-fit" disabled={picked.length === 0} onClick={() => { setBulkErr([]); bulkDev(); }}>{picked.length}人を育成契約</button>
        </div>
        <div className="row">
          <button type="button" className="btn btn-fit" onClick={onFront}>フロント</button>
          <button type="button" className="btn btn-fit" onClick={() => setConfirm('auto')}>おまかせ</button>
          <button type="button" className="btn primary grow" disabled={overLimit} onClick={() => (releasedAny ? onFinish(gs, false) : setConfirm('none'))}>締め切る（FAへ）</button>
        </div>
      </div>
    </section>
  );
}
