import { useEffect, useMemo, useState } from 'react';
import { summarizeRoster } from '../sim/constraints';
import { poolAskingDevelopment, releasableRoster, releasePlayer, releaseToDevelopment } from '../sim/contracts';
import type { ExpiredContract, Retirement } from '../sim/offseason';
import { calcOverall, rankFromOverall } from '../sim/player';
import { getLastSeasonStats } from '../sim/season';
import type { GameState } from '../sim/types';
import { FlashOverlay, type Flash } from './DraftScreen';
import { careerLabel, formatMoney, playerLabel, roleLabel, statLines, vetClass } from './format';
import { BudgetInfo } from './BudgetInfo';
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

/** 戦力外の選択。契約が残っていても切れるが、取り返しがつかないので画面内で2段階確認する */
export function ReleaseScreen({ game, retired = [], expired = [], onSync, onFront, onFinish }: Props) {
  const [gs, setGs] = useState(game);
  const [tab, setTab] = useState<'expired' | 'pitcher' | 'batter'>(game.teams.find((t) => t.id === game.playerTeamId)!.players.some((p) => p.contract.yearsLeft === 0) ? 'expired' : 'pitcher');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [bulkErr, setBulkErr] = useState<string[]>([]);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  useEffect(() => { onSync(gs); }, [gs]); // eslint-disable-line react-hooks/exhaustive-deps

  const me = gs.playerTeamId;
  const team = gs.teams.find((t) => t.id === me)!;
  const expiredSet = new Set(expired.map((e) => e.playerId));
  const myRetired = retired.filter((r) => r.teamId === me);
  const roster = useMemo(() => releasableRoster(gs), [gs]);
  const rows = useMemo(
    () =>
      roster
        .filter((e) => (tab === 'expired' ? e.player.contract.yearsLeft === 0 : e.player.kind === tab))
        .sort((a, b) => calcOverall(a.player) - calcOverall(b.player) || (a.player.id < b.player.id ? -1 : 1)),
    [roster, tab],
  );

  const ask = (id: string) => { setConfirmId(id); setErrMsg(null); };
  const toggle = (id: string) => {
    const n = new Set(selected);
    if (n.has(id)) n.delete(id); else n.add(id);
    setSelected(n);
    setConfirmBulk(false);
  };
  const dev = (id: string) => {
    const p = team.players.find((x) => x.id === id)!;
    const r = releaseToDevelopment(gs, id);
    if (!r.ok) {
      const v = r.violations ?? [];
      setErrMsg(r.reason === 'recent_draftee' ? '今年・前年のドラフトで指名した選手は対象外です' : r.reason === 'bad_offer' ? '育成の年俸の範囲外です' : r.reason === 'constraint' ? '育成再契約できません：' + (v.length ? v.map((x) => VIO[x.code]).join(' ／ ') : '育成枠・予算の都合') : r.reason === 'not_regular' ? '支配下の選手のみ対象です' : '育成再契約できません');
      return;
    }
    setGs(r.state);
    if (selected.has(id)) { const n = new Set(selected); n.delete(id); setSelected(n); }
    setConfirmId(null);
    setErrMsg(null);
    setFlash({ title: '育成で再契約', lines: [`${playerLabel(p)}は育成選手として残ります`] });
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
    setConfirmBulk(false);
    setBulkErr(failed);
    if (done.length > 0) setFlash({ title: `${done.length}人に戦力外通告`, lines: [penalty > 0 ? `違約金 ${formatMoney(penalty)}` : '違約金なし'], tone: 'lose' });
  };

  return (
    <section className="screen taller">
      {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
      <header>
        <div className="muted small">{gs.year}年目 オフ</div>
        <h2>戦力外</h2>
      </header>
      <BudgetInfo game={gs} />
      {myRetired.length > 0 && (
        <div className="card">
          <strong>引退（{myRetired.length}人）</strong>
          {myRetired.map((r) => <div key={r.player.id} className="small">{playerLabel(r.player)}（{r.player.age}歳）</div>)}
        </div>
      )}
      <p className="notice">チェックした選手をまとめて戦力外にできます。切らなくても進めます。契約満了の選手は、あとでFA・契約更改で扱います。今年・前年のドラフト指名選手は戦力外にできません。</p>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'expired'} className={tab === 'expired' ? 'active' : ''} onClick={() => setTab('expired')}>契約満了</button>
        <button role="tab" aria-selected={tab === 'pitcher'} className={tab === 'pitcher' ? 'active' : ''} onClick={() => setTab('pitcher')}>投手</button>
        <button role="tab" aria-selected={tab === 'batter'} className={tab === 'batter' ? 'active' : ''} onClick={() => setTab('batter')}>野手</button>
      </div>
      <ul className="list">
        {rows.length === 0 && <li className="card muted">該当する選手はいません</li>}
        {rows.map(({ player: p, canToDevelopment, penalty }) => (
          <li key={p.id} className={`card player${vetClass(p)}${selected.has(p.id) ? " selected" : ""}`}>
            <RankBadge rank={rankFromOverall(calcOverall(p))} />
            <div className="grow">
              <strong>{playerLabel(p)}</strong>
              {(expiredSet.has(p.id) || p.contract.yearsLeft === 0) && <span className="tag">契約満了</span>}
              <div className="muted small">{p.age}歳 ／ プロ{p.proYears}年目{careerLabel(p) ? ` ／ ${careerLabel(p)}` : ''} ／ {roleLabel(p)} ／ {p.squad === 'regular' ? '支配下' : '育成'}</div>
              <div className="muted small">年俸 {formatMoney(p.contract.salary)} ／ 残り{p.contract.yearsLeft}年{penalty.total > 0 ? ` ／ 切ると違約金 ${formatMoney(penalty.total)}` : " ／ 違約金なし"}</div>
              {statLines(getLastSeasonStats(gs, p.id)).map((l, i) => <div key={i} className="small">{l.label && <span className="tag">{l.label}</span>}{l.text}</div>)}
              {confirmId === p.id ? (
                <>
                  <div className="small over">支配下枠が1つ空き、育成選手として残ります（違約金なし、他球団に取られません）</div>
                  {errMsg && <div className="small over" role="alert">{errMsg}</div>}
                  <div className="row">
                    <button type="button" className="btn grow" onClick={() => dev(p.id)}>育成で再契約する（{formatMoney(poolAskingDevelopment(p).salary)}）</button>
                    <button type="button" className="btn" onClick={() => { setConfirmId(null); setErrMsg(null); }}>やめる</button>
                  </div>
                </>
              ) : (
                <div className="row">
                  <button type="button" className={`btn grow${selected.has(p.id) ? " active" : ""}`} aria-pressed={selected.has(p.id)} onClick={() => toggle(p.id)}>
                    {selected.has(p.id) ? "✓ 戦力外に選択中（タップで解除）" : "戦力外に選ぶ"}
                  </button>
                  {p.squad === "regular" && <button type="button" className="btn grow" disabled={!canToDevelopment} onClick={() => ask(p.id)}>育成で再契約</button>}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="sticky-bar col">
        {bulkErr.length > 0 && <div className="over small" role="alert">{bulkErr.map((e, i) => <div key={i}>{e}</div>)}</div>}
        {confirmBulk && (
          <div className="card danger small" role="alert">
            <strong>次の{picked.length}人を戦力外にします（取り返しがつきません）</strong>
            <div>{picked.map((e) => playerLabel(e.player)).join("、")}</div>
            <div>違約金の合計 {pickedPenalty > 0 ? formatMoney(pickedPenalty) + "（翌シーズンの予算から一括控除）" : "なし"}</div>
            <div className="row">
              <button type="button" className="btn grow danger-btn" onClick={bulkCut}>本当に戦力外にする</button>
              <button type="button" className="btn" onClick={() => setConfirmBulk(false)}>やめる</button>
            </div>
          </div>
        )}
        {picked.length > 0 && !confirmBulk && (
          <div className="small">選択 {picked.length}人 ／ 違約金 {formatMoney(pickedPenalty)} ／ 見込み：支配下 {after.regular}人・年俸総額 {formatMoney(after.payroll)}</div>
        )}
        <button type="button" className="btn danger-btn" disabled={picked.length === 0} onClick={() => { setBulkErr([]); setConfirmBulk(true); }}>選択した {picked.length} 人を戦力外にする</button>
        <div className="row">
          <button type="button" className="btn" onClick={onFront}>フロントへ</button>
          <button type="button" className="btn grow" onClick={() => onFinish(gs, true)}>おまかせ</button>
        </div>
        <button type="button" className="btn primary" onClick={() => onFinish(gs, false)}>戦力外を締め切る（FAへ）</button>
      </div>
    </section>
  );
}
