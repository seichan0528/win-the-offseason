import { useEffect, useState } from 'react';
import { ProYears } from './ProYears';
import { DEVELOPMENT, RENEWAL, ROSTER_LIMIT, SALARY } from '../data/balance';
import { type Violation } from '../sim/constraints';
import {
  autoRenewPlayerTeam, performanceScore, clubAppraisal, convertToDevelopment, promoteToRoster, promotionOffer, releasePenalty, releasePlayer, renewPlayer, unresolvedContracts,
} from '../sim/contracts';
import type { AwakeningRecord } from '../sim/awakening';
import { finishOffseason } from '../sim/offseasonFlow';
import { calcOverall, rankFromOverall } from '../sim/player';
import type { GameState, SeasonResult } from '../sim/types';
import { FlashOverlay, type Flash } from './DraftScreen';
import { careerLabel, formatMoney, playerLabel, roleLabel, playerLines, vetClass } from './format';
import { BudgetInfo } from './BudgetInfo';
import { ConfirmDialog } from './ConfirmDialog';
import { useScrollTop } from './useScrollTop';
import { getLastSeasonStats } from '../sim/season';
import { FitBox } from './FitBox';
import { LongPressHint, usePlayerPopup } from './PlayerPopup';
import { RankBadge } from './RankBadge';

const VIO: Record<Violation['code'], string> = {
  roster_over: `支配下枠が上限（${ROSTER_LIMIT}人）を超えます`,
  development_over: '育成枠が上限を超えます',
  payroll_over: '年俸総額が予算を超えます',
  budget_over_cap: '予算の上限を超えます',
};
const STEP = 100;
/** 査定で年俸アップは黄緑、ダウンは赤、据え置きはそのまま */
const salClass = (band: string): string => (band === 'up' || band === 'bigUp' ? 'sal-up' : band === 'down' || band === 'bigDown' ? 'sal-down' : '');
const BAND: Record<string, { text: string; cls: string }> = {
  bigUp: { text: '▲▲ 大幅アップ', cls: 'high' },
  up: { text: '▲ アップ', cls: 'high' },
  flat: { text: '＝ 据え置き', cls: 'medium' },
  down: { text: '▼ ダウン', cls: 'low' },
  bigDown: { text: '▼▼ 大幅ダウン', cls: 'low' },
};

type Mode = { kind: 'renew' | 'promote'; id: string } | null;

export function ContractScreen({ game, season, onSync, onFinish }: { game: GameState; season?: SeasonResult; onSync: (g: GameState) => void; onFront?: () => void; onFinish: (g: GameState, awakenings?: AwakeningRecord[]) => void }) {
  const [gs, setGs] = useState<GameState>(game);
  const pp = usePlayerPopup(gs);
  useEffect(() => { onSync(gs); }, [gs]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState<Mode>(null);
  useScrollTop(mode?.id ?? null);
  const [tab, setTab] = useState<'renew' | 'dev'>('renew');
  const [sortKey, setSortKey] = useState<'perf' | 'salary'>('perf');
  const [form, setForm] = useState({ salary: 0, years: 1 });
  const [held, setHeld] = useState<Set<string>>(new Set());
  const [flash, setFlash] = useState<Flash | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmAuto, setConfirmAuto] = useState(false);

  const me = gs.teams.find((t) => t.id === gs.playerTeamId)!;
  const list = unresolvedContracts(gs);
  const devList = me.players.filter((p) => p.squad === 'development');
  const sel = mode ? me.players.find((p) => p.id === mode.id) ?? null : null;

  const header = <BudgetInfo game={gs} hideRoster />;

  const auto = () => {
    const fin = finishOffseason(autoRenewPlayerTeam(gs, season).state, { autoPlayerTeam: true });
    if (fin.ok) onFinish(fin.state);
  };
  const next = () => {
    const fin = finishOffseason(gs);
    if (fin.ok) onFinish(fin.state);
    else setMsg(fin.blockers?.[0]?.message ?? '契約満了の選手が残っています。合意するか、自由契約にしてください');
  };
  const back = () => { setMode(null); setMsg(null); };
  const openRenew = (id: string) => {
    const a = clubAppraisal(gs, id);
    setForm({ salary: a?.salary ?? 0, years: a?.years ?? 1 });
    setMsg(null);
    setMode({ kind: 'renew', id });
  };
  const openPromote = (id: string) => {
    const p = me.players.find((x) => x.id === id)!;
    setForm(promotionOffer(p));
    setMsg(null);
    setMode({ kind: 'promote', id });
  };

  if (sel && mode) {
    const promote = mode.kind === 'promote';
    const dev = sel.squad === 'development';
    const appraisal = promote ? null : clubAppraisal(gs, sel.id);
    const lo = promote ? SALARY.min : dev ? DEVELOPMENT.minSalary : SALARY.min;
    const hi = promote ? SALARY.max : dev ? DEVELOPMENT.maxSalary : SALARY.max;
    const base = promote ? promotionOffer(sel).salary : appraisal?.salary ?? form.salary;
    const clampSalary = (v: number) => Math.min(hi, Math.max(lo, Math.round(v / SALARY.roundTo) * SALARY.roundTo));

    const offer = () => {
      if (promote) {
        const r = promoteToRoster(gs, sel.id, { salary: form.salary, years: form.years });
        if (r.ok) {
          setGs(r.state);
          setFlash({ title: '支配下登録', lines: [`${playerLabel(sel)}　${formatMoney(form.salary)}／${form.years}年`], tone: 'win' });
          back();
        } else {
          const v = r.violations ?? [];
          setMsg(
            r.reason === 'constraint' ? `登録できません：${v.length ? v.map((x) => VIO[x.code]).join(' ／ ') : '支配下枠・予算の都合'}`
            : r.reason === 'bad_offer' ? `年俸は支配下の最低年俸（${formatMoney(SALARY.min)}）以上にしてください`
            : r.reason === 'wrong_phase' ? '契約更改の段階でのみ登録できます' : '登録できません',
          );
        }
        return;
      }
      const r = renewPlayer(gs, sel.id, { salary: form.salary, years: form.years });
      setGs(r.state);
      if (r.outcome === 'signed') {
        setFlash({ title: '契約合意', lines: [`${playerLabel(sel)}　${formatMoney(form.salary)}／${form.years}年`], tone: 'win' });
        back();
      } else if (r.outcome === 'held') {
        setHeld(new Set(held).add(sel.id));
        setFlash({ title: '保留…', lines: ['モチベーションが下がり、FAのリスクが上がります'], tone: 'lose' });
        setMsg('保留されました。条件を見直して再提示するか、自由契約にしてください。');
      } else if (r.outcome === 'constraint') setMsg(`提示できません：${(r.violations ?? []).map((v) => VIO[v.code]).join(' ／ ')}`);
      else setMsg('この条件は提示できません');
    };
    const toDev = () => {
      const salary = Math.min(DEVELOPMENT.maxSalary, Math.max(DEVELOPMENT.minSalary, Math.round(Math.min(form.salary, DEVELOPMENT.maxSalary) / SALARY.roundTo) * SALARY.roundTo));
      const r = convertToDevelopment(gs, sel.id, { salary, years: form.years });
      if (r.ok) {
        setGs(r.state);
        setFlash({ title: '育成契約へ', lines: [`${playerLabel(sel)}　${formatMoney(salary)}／${form.years}年`] });
        back();
      } else setMsg(r.violations?.length ? `切り替えできません：${r.violations.map((v) => VIO[v.code]).join(' ／ ')}` : '育成契約にできません');
    };
    const cut = () => {
      const r = releasePlayer(gs, sel.id);
      if (!r.ok) { setMsg(r.reason === 'recent_draftee' ? '今年・前年のドラフト指名選手は戦力外にできません' : '戦力外にできません'); return; }
      setGs(r.state);
      setFlash({ title: '戦力外通告', lines: [`${playerLabel(sel)}（${sel.age}歳）は自由契約になりました`], tone: 'lose' });
      back();
    };

    return (
      <section className="screen tall">
        {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
        <FitBox>
        <BudgetInfo game={gs} hideRoster pending={form.salary - sel.contract.salary} pendingLabel="提示後の残り" />
        <div className={`card player${vetClass(sel)}`}>
          <RankBadge rank={rankFromOverall(calcOverall(sel))} />
          <div className="grow">
            <strong>{playerLabel(sel)}</strong>
            <div className="muted small meta1">{sel.age}歳・<ProYears n={sel.proYears} />{careerLabel(sel) ? `・${careerLabel(sel)}` : ''}・{roleLabel(sel)}・在籍{sel.yearsWithTeam}年・{dev ? '育成' : '支配下'}</div>
            {playerLines(gs, sel.id).map((l, i) => (
              <div key={i} className="small">{l.label && <span className="tag">{l.label}</span>}{l.text}</div>
            ))}
            <div className="small">現年俸 {formatMoney(sel.contract.salary)}</div>
          </div>
        </div>
        {appraisal && (
          <div className={`card interest-${BAND[appraisal.band]?.cls ?? 'medium'}`} role="status">
            <div className="muted small">球団査定</div>
            <strong>{BAND[appraisal.band]?.text}　<span className={salClass(appraisal.band)}>{formatMoney(appraisal.salary)}</span>／{appraisal.years}年</strong>
            {(appraisal.mvp || (appraisal.titles?.length ?? 0) > 0) && (
              <div className="small">
                <span className="muted">査定の理由：</span>
                {appraisal.mvp && <span className="tag title-tag">MVP</span>}
                {(appraisal.titles ?? []).map((t) => <span key={t.key} className="tag title-tag">{t.label}</span>)}
              </div>
            )}
            <div className="muted small">査定どおりの提示が基本です。査定以上ならほぼ合意、まれに保留されます。</div>
          </div>
        )}
        {promote && <div className="notice">育成選手を支配下に登録します。年俸は支配下の最低年俸以上、支配下枠（{ROSTER_LIMIT}人）と予算の範囲内です。</div>}
        <div className="card">
          <div className="muted small">{promote ? '登録時の年俸' : '提示する年俸'}</div>
          <div className="row between">
            <button type="button" className="btn" aria-label="年俸を下げる" onClick={() => setForm({ ...form, salary: clampSalary(form.salary - STEP) })}>－</button>
            <strong>{formatMoney(form.salary)}</strong>
            <button type="button" className="btn" aria-label="年俸を上げる" onClick={() => setForm({ ...form, salary: clampSalary(form.salary + STEP) })}>＋</button>
          </div>
          <input type="range" className="slider" aria-label="年俸" min={lo} max={Math.min(hi, Math.max(base * 2, lo + 1000))} step={SALARY.roundTo}
            value={Math.min(form.salary, hi)} onChange={(e) => setForm({ ...form, salary: clampSalary(Number(e.target.value)) })} />
        </div>
        <div className="card">
          <div className="muted small">契約年数</div>
          <div className="tabs">
            {Array.from({ length: RENEWAL.maxYears }, (_, i) => i + 1).map((y) => (
              <button key={y} type="button" aria-pressed={form.years === y} className={form.years === y ? 'active' : ''} onClick={() => setForm({ ...form, years: y })}>{y}年</button>
            ))}
          </div>
        </div>
        {!promote && held.has(sel.id) && <div className="notice">保留中：モチベーションが下がっています。</div>}

        </FitBox>
        <div className="sticky-bar col">
          {msg && <div className="over small" role="alert">{msg}</div>}
          {!promote && <div className="small">{(releasePenalty(gs, sel.id)?.total ?? 0) > 0 ? `戦力外にした場合の違約金 ${formatMoney(releasePenalty(gs, sel.id)!.total)}` : '違約金なし（契約満了）'}</div>}
          <div className="row">
            <button type="button" className="btn grow" onClick={back}>戻る</button>
            {!promote && sel.squad === 'regular' && <button type="button" className="btn grow" onClick={toDev}>育成契約へ</button>}
            {!promote && <button type="button" className="btn grow" onClick={cut}>自由契約</button>}
          </div>
          <button type="button" className="btn primary" onClick={offer}>{promote ? '支配下に登録する' : 'この条件で提示'}</button>
        </div>
      </section>
    );
  }

  const perfKey = (id: string): number => {
    const st = getLastSeasonStats(gs, id);
    const pl = me.players.find((x) => x.id === id)!;
    return st.first || st.farm ? performanceScore(pl, gs.lastSeasonStats) : -1e9;
  };
  const key = (p: (typeof list)[number]): number => (sortKey === 'perf' ? perfKey(p.id) : p.contract.salary);
  const rows = [...(tab === 'renew' ? list : devList)].sort(
    (a, b) => Number(held.has(b.id)) - Number(held.has(a.id)) || key(b) - key(a) || calcOverall(b) - calcOverall(a) || (a.id < b.id ? -1 : 1),
  );
  return (
    <section className="screen tall list-screen">
      {pp.node}
      {confirmAuto && (
        <ConfirmDialog
          message={'残りの契約更改を自動で決めて、次のシーズンへ進みます。\nよろしいですか？'}
          onNo={() => setConfirmAuto(false)}
          onYes={() => { setConfirmAuto(false); auto(); }}
        />
      )}
      {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
      <header>
        <div className="muted small">{game.year}年目 オフ</div>
        <h2>契約更改</h2>
      </header>
      {header}
      <p className="notice">契約満了 {list.length}人。球団査定を目安に提示します。保留された場合は、条件を見直して再提示するか、自由契約にしてください。全員が決まるまで次へ進めません。</p>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'renew'} className={tab === 'renew' ? 'active' : ''} onClick={() => setTab('renew')}>更改対象（{list.length}）</button>
        <button role="tab" aria-selected={tab === 'dev'} className={tab === 'dev' ? 'active' : ''} onClick={() => setTab('dev')}>育成選手（{devList.length}）</button>
      </div>
      <label className="sort">
        並べ替え（保留中は上に固定）
        <select value={sortKey} onChange={(e) => setSortKey(e.target.value as typeof sortKey)}>
          <option value="perf">成績順（前年）</option>
          <option value="salary">年俸順（高い順）</option>
        </select>
      </label>
      <LongPressHint />
      <ul className="list list-scroll">
        {rows.length === 0 && <li className="card muted">{tab === 'renew' ? '契約満了の選手はいません' : '育成選手はいません'}</li>}
        {rows.map((p) => {
          const a = tab === 'renew' ? clubAppraisal(gs, p.id) : null;
          return (
            <li key={p.id} {...pp.bind(p.id)}>
              <button type="button" className={`card cand${vetClass(p)}`} onClick={() => (tab === 'renew' ? openRenew(p.id) : openPromote(p.id))}>
                <RankBadge rank={rankFromOverall(calcOverall(p))} />
                <span className="grow">
                  <strong>{playerLabel(p)}{held.has(p.id) ? '（保留中）' : ''}</strong>
                  <span className="muted small meta1">{p.age}歳・<ProYears n={p.proYears} />{careerLabel(p) ? `・${careerLabel(p)}` : ''}・{roleLabel(p)}・在籍{p.yearsWithTeam}年・{p.squad === 'development' ? '育成' : '支配下'}</span>
                  {playerLines(gs, p.id).map((l, i) => (
                    <span key={i} className="small block">{l.label && <span className="tag">{l.label}</span>}{l.text}</span>
                  ))}
                  <span className="small block">
                    現年俸 {formatMoney(p.contract.salary)}
                    {a && <> → <strong className={salClass(a.band)}>{a.band === 'flat' ? '据え置き' : formatMoney(a.salary)}</strong></>}
                    {a && (a.mvp || (a.titles?.length ?? 0) > 0) && <span className="block">{a.mvp && <span className="tag title-tag">MVP</span>}{(a.titles ?? []).map((t) => <span key={t.key} className="tag title-tag">{t.label}</span>)}</span>}
                    {tab === 'dev' && <> ／ <strong>支配下登録できます</strong></>}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="sticky-bar col">
        {msg && <div className="over small" role="alert">{msg}</div>}
        {list.length > 0 && <div className="small muted">あと{list.length}人の更改が必要です</div>}
        <div className="row">
          <button type="button" className="btn grow" onClick={() => setConfirmAuto(true)}>おまかせ</button>
          <button type="button" className="btn primary" disabled={list.length > 0} onClick={next}>更改を終える</button>
        </div>
      </div>
    </section>
  );
}
