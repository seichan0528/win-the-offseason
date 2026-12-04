import { useEffect, useState } from 'react';
import { DEVELOPMENT, RENEWAL, ROSTER_LIMIT, SALARY } from '../data/balance';
import { summarizeRoster, type Violation } from '../sim/constraints';
import {
  autoRenewPlayerTeam, convertToDevelopment, releasePlayer, renewalAcceptRatio, renewalDemand, renewPlayer, unresolvedContracts,
} from '../sim/contracts';
import { finishOffseason } from '../sim/offseasonFlow';
import { calcOverall, rankFromOverall } from '../sim/player';
import { getLastSeasonStats } from '../sim/season';
import type { GameState, SeasonResult } from '../sim/types';
import { FlashOverlay, type Flash } from './DraftScreen';
import { formatMoney, playerLabel, roleLabel, statLines } from './format';
import { RankBadge } from './RankBadge';

const VIO: Record<Violation['code'], string> = {
  roster_over: `支配下枠が上限（${ROSTER_LIMIT}人）を超えます`,
  development_over: '育成枠が上限を超えます',
  payroll_over: '年俸総額が予算を超えます',
  budget_over_cap: '予算の上限を超えます',
};
const STEP = 100;
type Mood = 'high' | 'medium' | 'low';
const MOOD_TEXT: Record<Mood, string> = { high: '◎ 受けてくれそう度：高', medium: '○ 受けてくれそう度：中', low: '△ 受けてくれそう度：低' };

export function ContractScreen({ game, season, onSync, onFront, onFinish }: { game: GameState; season?: SeasonResult; onSync: (g: GameState) => void; onFront: () => void; onFinish: (g: GameState) => void }) {
  const [gs, setGs] = useState<GameState>(game);
  useEffect(() => { onSync(gs); }, [gs]); // eslint-disable-line react-hooks/exhaustive-deps
  const [selId, setSelId] = useState<string | null>(null);
  const [form, setForm] = useState({ salary: 0, years: 1 });
  const [held, setHeld] = useState<Set<string>>(new Set());
  const [flash, setFlash] = useState<Flash | null>(null);
  const [confirmCut, setConfirmCut] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const me = gs.playerTeamId;
  const myTeam = gs.teams.find((t) => t.id === me)!;
  const sum = summarizeRoster(myTeam.players);
  const list = unresolvedContracts(gs);
  const sel = list.find((p) => p.id === selId) ?? null;

  const header = (
    <div className="card">
      <div className="row between small"><span>年俸総額 / 予算</span><strong className={sum.payroll > myTeam.budget ? 'over' : ''}>{formatMoney(sum.payroll)} / {formatMoney(myTeam.budget)}</strong></div>
      <div className="row between small"><span>支配下</span><strong>{sum.regularCount}/{ROSTER_LIMIT}人 ／ 育成 {sum.developmentCount}人</strong></div>
    </div>
  );

  const auto = () => {
    const fin = finishOffseason(autoRenewPlayerTeam(gs, season).state, { autoPlayerTeam: true });
    if (fin.ok) onFinish(fin.state);
  };
  const next = () => {
    const fin = finishOffseason(gs);
    if (fin.ok) onFinish(fin.state);
    else setMsg("契約満了の選手が残っています。合意するか、自由契約にしてください");
  };

  if (sel) {
    const demand = renewalDemand(sel, gs.lastSeasonStats);
    const acc = renewalAcceptRatio(sel);
    const ratio = form.salary / demand.salary;
    const mood: Mood = ratio >= acc + 0.03 ? 'high' : ratio >= acc - 0.05 ? 'medium' : 'low';
    const dev = sel.squad === 'development';
    const lo = dev ? DEVELOPMENT.minSalary : SALARY.min;
    const hi = dev ? DEVELOPMENT.maxSalary : SALARY.max;
    const clampSalary = (v: number) => Math.min(hi, Math.max(lo, Math.round(v / SALARY.roundTo) * SALARY.roundTo));
    const back = () => { setSelId(null); setConfirmCut(false); setMsg(null); };

    const offer = () => {
      const r = renewPlayer(gs, sel.id, { salary: form.salary, years: form.years });
      setGs(r.state);
      if (r.outcome === 'signed') {
        setFlash({ title: '契約合意', lines: [`${playerLabel(sel)}　${formatMoney(form.salary)}／${form.years}年`], tone: 'win' });
        back();
      } else if (r.outcome === 'held') {
        setHeld(new Set(held).add(sel.id));
        setFlash({ title: '保留…', lines: ['モチベーションが下がり、FAのリスクが上がります'], tone: 'lose' });
        setMsg('保留されました。条件を見直して再提示できます。');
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
      if (!r.ok) return;
      setGs(r.state);
      setFlash({ title: '戦力外通告', lines: [`${playerLabel(sel)}（${sel.age}歳）は自由契約になりました`], tone: 'lose' });
      back();
    };

    return (
      <section className="screen tall">
        {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
        {header}
        <div className="card player">
          <RankBadge rank={rankFromOverall(calcOverall(sel))} />
          <div className="grow">
            <strong>{playerLabel(sel)}</strong>
            <div className="muted small">{sel.age}歳 ／ プロ{sel.proYears}年目 ／ {roleLabel(sel)} ／ 在籍{sel.yearsWithTeam}年 ／ {dev ? '育成' : '支配下'}</div>
            {statLines(getLastSeasonStats(gs, sel.id)).map((l, i) => (
              <div key={i} className="small">{l.label && <span className="tag">{l.label}</span>}{l.text}</div>
            ))}
            <div className="small">現年俸 {formatMoney(sel.contract.salary)} ／ 希望 {formatMoney(demand.salary)}</div>
          </div>
        </div>
        <div className="card">
          <div className="muted small">提示する年俸</div>
          <div className="row between">
            <button type="button" className="btn" aria-label="年俸を下げる" onClick={() => setForm({ ...form, salary: clampSalary(form.salary - STEP) })}>－</button>
            <strong>{formatMoney(form.salary)}</strong>
            <button type="button" className="btn" aria-label="年俸を上げる" onClick={() => setForm({ ...form, salary: clampSalary(form.salary + STEP) })}>＋</button>
          </div>
          <input type="range" className="slider" aria-label="年俸" min={lo} max={Math.min(hi, Math.max(demand.salary * 2, lo + 1000))} step={SALARY.roundTo}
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
        <div className={`card interest-${mood}`} role="status">
          <strong>{MOOD_TEXT[mood]}</strong>
          <div className="muted small">{sel.yearsWithTeam >= 8 ? '在籍が長い功労者なので、多少の減俸でも受けてくれる可能性があります。' : '希望額に近いほど受けてくれやすくなります。'}</div>
        </div>
        {held.has(sel.id) && <div className="notice">保留中：モチベーションが下がっています。</div>}

        <div className="sticky-bar col">
          {msg && <div className="over small" role="alert">{msg}</div>}
          <div className="row">
            <button type="button" className="btn grow" onClick={back}>戻る</button>
            {sel.squad === 'regular' && <button type="button" className="btn grow" onClick={toDev}>育成契約へ</button>}
            {confirmCut
              ? <button type="button" className="btn grow danger-btn" onClick={cut}>本当に戦力外（取り消し不可）</button>
              : <button type="button" className="btn grow" onClick={() => setConfirmCut(true)}>戦力外</button>}
          </div>
          <button type="button" className="btn primary" onClick={offer}>この条件で提示</button>
        </div>
      </section>
    );
  }

  return (
    <section className="screen tall">
      {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
      <header>
        <div className="muted small">{game.year}年目 オフ</div>
        <h2>契約更改</h2>
      </header>
      {header}
      <p className="notice">契約満了 {list.length}人。選手を選んで年俸と年数を提示します。保留（受諾ライン未満）の場合は、条件を見直して再提示するか、自由契約にしてください。全員が決まるまで次へ進めません。</p>
      <ul className="list">
        {list.length === 0 && <li className="card muted">契約満了の選手はいません</li>}
        {list.map((p) => {
          const demand = renewalDemand(p, gs.lastSeasonStats);
          return (
            <li key={p.id}>
              <button type="button" className="card cand" onClick={() => { setForm({ salary: demand.salary, years: demand.years }); setMsg(null); setSelId(p.id); }}>
                <RankBadge rank={rankFromOverall(calcOverall(p))} />
                <span className="grow">
                  <strong>{playerLabel(p)}{held.has(p.id) ? '（保留中）' : ''}</strong>
                  <span className="muted small block">{p.age}歳 ／ プロ{p.proYears}年目 ／ {roleLabel(p)} ／ 在籍{p.yearsWithTeam}年 ／ {p.squad === 'development' ? '育成' : '支配下'}</span>
                  {statLines(getLastSeasonStats(gs, p.id)).map((l, i) => (
                    <span key={i} className="small block">{l.label && <span className="tag">{l.label}</span>}{l.text}</span>
                  ))}
                  <span className="small block">現年俸 {formatMoney(p.contract.salary)} → 希望 {formatMoney(demand.salary)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="sticky-bar wrap">
        {msg && <div className="over small" role="alert" style={{flexBasis:"100%"}}>{msg}</div>}
        <button type="button" className="btn" onClick={onFront}>フロントへ</button>
        <button type="button" className="btn" onClick={auto}>おまかせ</button>
        <button type="button" className="btn primary" disabled={list.length > 0} onClick={next}>
          {list.length > 0 ? `あと${list.length}人の更改が必要` : 'シーズンへ（更改を終える）'}
        </button>
      </div>
    </section>
  );
}
