import { useEffect, useMemo, useState } from 'react';
import { FA, ROSTER_LIMIT, SALARY } from '../data/balance';
import { type Violation } from '../sim/constraints';
import {
  faOfferInterest, openFaMarket, listFaMarket, submitFaOffer, withdrawFaOffer,
  type FaInterest, type FaMarketRow,
} from '../sim/fa';
import { performanceScore, poolAsking, poolAskingDevelopment, signFromPool } from '../sim/contracts';
import { finishFaPhase } from '../sim/offseasonFlow';
import { calcOverall, rankFromOverall } from '../sim/player';
import { getLastSeasonStats } from '../sim/season';
import { recentFirstTeamLines } from '../sim/career';
import type { Rank, PoolEntry, FaOffer, FaPromise, FaSigning, GameState, Player } from '../sim/types';
import { playSe } from './sound';
import { FlashOverlay, type Flash } from './DraftScreen';
import { POSITION_LABEL, RANK_ORDER, formatMoney, playerLabel, roleLabel, playerLines, isGoodLine, teamName, vetClass } from './format';
import { BudgetInfo } from './BudgetInfo';
import { SceneBackground, preloadImage } from './SceneBackground';

/** FA 結果画面の背景は、アプリの起動時に先読みする（画面を開いてから読み込むと遅い） */
preloadImage('./bg/office.webp');
import { useScrollTop } from './useScrollTop';
import { NeedBadge, NeedsCard, fitsNeed, useNeedKeys } from './NeedsCard';
import { FitBox } from './FitBox';
import { LongPressHint, usePlayerPopup } from './PlayerPopup';
import { ExpBadge, RankBadge } from './RankBadge';

const INTEREST_LABEL: Record<FaInterest, string> = { high: '脈あり：高', medium: '脈あり：中', low: '脈あり：低' };
const interestText = (i: FaInterest) => `${i === 'high' ? '◎' : i === 'medium' ? '○' : '△'} ${INTEREST_LABEL[i]}`;
const VIO: Record<Violation['code'], string> = {
  roster_over: `支配下枠が上限（${ROSTER_LIMIT}人）を超えます`,
  development_over: '育成枠が上限を超えます',
  payroll_over: '年俸総額が予算を超えます',
  budget_over_cap: '予算の上限を超えます',
};
const STEP = 500;
/** FA の年俸スライダー：5000万〜10億円（万円単位） */
const FA_SALARY_MIN = 5000;
const FA_SALARY_MAX = 100000;
/** 自由契約の年俸スライダー：500万〜2億5000万円 */
const POOL_SALARY_MIN = 500;
const POOL_SALARY_MAX = 25000;

interface Outcome { player: Player; result: 'won' | 'lost' | 'stayed' | 'free'; to?: string; deal?: { salary: number; years: number } }
interface PoolSigned { name: string; rank: Rank; salary: number; years: number }

export function FaScreen({ game, onSync, onFront, onFinish }: { game: GameState; onSync: (g: GameState) => void; onFront: () => void; onFinish: (g: GameState) => void }) {
  const [gs, setGs] = useState<GameState>(() => (game.fa ? game : openFaMarket(game)));
  const pp = usePlayerPopup(gs);
  const needKeys = useNeedKeys(gs);
  const [view, setView] = useState<'fa' | 'pool'>('fa');
  const [poolId, setPoolId] = useState<string | null>(null);
  const [pform, setPform] = useState({ salary: 0, years: 1, squad: 'regular' as 'regular' | 'development' });
  const [pmsg, setPmsg] = useState<string | null>(null);
  const [poolSigned, setPoolSigned] = useState<PoolSigned[]>([]);
  const [poolSort, setPoolSort] = useState<'perf' | 'overall' | 'age' | 'ask'>('perf');
  const [poolKind, setPoolKind] = useState<'all' | 'pitcher' | 'batter'>('all');
  const [poolPos, setPoolPos] = useState<string>('all');
  const [poolShown, setPoolShown] = useState(30);
  useEffect(() => { onSync(gs); }, [gs]); // eslint-disable-line react-hooks/exhaustive-deps
  const [selId, setSelId] = useState<string | null>(null);
  const [form, setForm] = useState<{ salary: number; years: number; promise: FaPromise }>({ salary: 0, years: 1, promise: 'none' });
  const [outcomes, setOutcomes] = useState<{ list: Outcome[]; next: GameState; pool: PoolSigned[] } | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  useScrollTop(selId, poolId, outcomes !== null, view);

  const me = gs.playerTeamId;
  // 既定の並び：総合力ランクの高い順 → 同ランク内は前年成績の良い順（成績なしは末尾）
  const rows = useMemo(() => {
    const perf = (r: FaMarketRow): number => {
      const st = getLastSeasonStats(gs, r.player.id);
      return st.first || st.farm ? performanceScore(r.player, gs.lastSeasonStats) : -Infinity;
    };
    const rankIdx = (r: FaMarketRow): number => RANK_ORDER.length - 1 - RANK_ORDER.indexOf(rankFromOverall(calcOverall(r.player)));
    return listFaMarket(gs)
      .map((r) => ({ r, k: rankIdx(r), p: perf(r) }))
      .sort((x, y) => y.k - x.k || (x.p === y.p ? 0 : x.p === -Infinity ? 1 : y.p === -Infinity ? -1 : y.p - x.p))
      .map((x) => x.r);
  }, [gs]);
  const offered = rows.filter((r) => r.myOffer);
  const offeredTotal = offered.reduce((s, r) => s + (r.myOffer?.salary ?? 0), 0);
  const sel = rows.find((r) => r.player.id === selId) ?? null;

  const headerWith = (pending?: number, label?: string) => (
    <BudgetInfo
      game={gs}
      pending={pending}
      pendingLabel={label}
      extra={offered.length > 0 && <div className="row between small"><span>提示中 {offered.length}人</span><strong>合計 {formatMoney(offeredTotal)}</strong></div>}
    />
  );

  if (outcomes) {
    const empty = outcomes.list.length === 0 && outcomes.pool.length === 0;
    const dealText = (d?: { salary: number; years: number }) => (d ? ` ／ ${formatMoney(d.salary)}・${d.years}年` : '');
    const rowsUi = (
      <>
        {empty && <div className="muted">提示・獲得はありませんでした</div>}
        {outcomes.pool.map((n, i) => (
          <div key={`p${i}`} className="card player"><RankBadge rank={n.rank} /><div className="grow"><strong>{n.name}</strong><div className="small">自由契約から獲得{dealText(n)}</div></div></div>
        ))}
        {outcomes.list.map((o) => (
          <div key={o.player.id} {...pp.bind(o.player.id)} className={`lp card player${vetClass(o.player)}`}>
            <RankBadge rank={rankFromOverall(calcOverall(o.player))} />
            <div className="grow">
              <strong>{playerLabel(o.player)}</strong>
              <div className="small">
                {o.result === 'won' ? `獲得成功${dealText(o.deal)}` : o.result === 'lost' ? `他球団へ（${o.to}）` : o.result === 'stayed' ? <><span className="tag">宣言残留</span>{o.to ?? 'チーム'}</> : 'どの球団とも合意せず自由契約'}
              </div>
            </div>
          </div>
        ))}
      </>
    );
    const legacy = (
      <section className="screen">
        {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
        <h2>FA交渉の結果</h2>
        <div className="list">{rowsUi}</div>
        <div className="sticky-bar">
          <button type="button" className="btn primary" onClick={() => onFinish(outcomes.next)}>契約更改へ</button>
        </div>
      </section>
    );
    return (
      <SceneBackground src="./bg/office.webp" imgW={852} imgH={1846} fallback={legacy}>
        {pp.node}
        {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
        <div className="fa-head"><h2>FA交渉の結果</h2></div>
        <div className="fa-card">{rowsUi}</div>
        <div className="fa-btn-cover fa-btn-fixed" />
        <button type="button" className="fa-btn fa-btn-fixed" onClick={() => onFinish(outcomes.next)}>契約更改へ</button>
      </SceneBackground>
    );
  }

  const finish = (noBid = false) => {
    const base: GameState = noBid && gs.fa ? { ...gs, fa: { ...gs.fa, offers: gs.fa.offers.filter((o) => o.teamId !== me) } } : gs;
    const entries = new Map(rows.map((r) => [r.player.id, r.player] as const));
    const fromOf = new Map(rows.map((r) => [r.player.id, r.fromTeamId] as const));
    const mine = rows.filter((r) => r.ownPlayer || (!noBid && r.myOffer)).map((r) => r.player.id);
    const fin = finishFaPhase(base);
    const r = { ...fin.fa, state: fin.state };
    const signs = new Map<string, FaSigning>(r.signings.map((s) => [s.playerId, s] as const));
    const list: Outcome[] = mine.map((id) => {
      const s = signs.get(id);
      const player = entries.get(id) as Player;
      if (s && s.teamId === me) return { player, result: 'won' as const, deal: { salary: s.salary, years: s.years } };
      if (s) return { player, result: 'lost' as const, to: teamName(r.state.teams, s.teamId) };
      if (r.stayedAfterDeclaring.includes(id)) return { player, result: 'stayed' as const, to: teamName(r.state.teams, fromOf.get(id) ?? me) };
      return { player, result: 'free' as const };
    });
    const won = list.filter((o) => o.result === 'won').length;
    const stayed = list.filter((o) => o.result === 'stayed').length;
    if (won > 0) playSe('sign'); else if (list.length > 0) playSe('fail');
    setOutcomes({ list, next: r.state, pool: poolSigned });
    setFlash({
      title: list.length === 0 ? '交渉終了' : won > 0 ? `${won}人を獲得！` : '獲得ならず…',
      lines: list.length ? [`獲得 ${won}人${stayed ? ` ／ 宣言残留 ${stayed}人` : ''}`] : [],
      tone: won > 0 ? 'win' : list.length ? 'lose' : undefined,
    });
  };

  const poolRows: PoolEntry[] = [...gs.freeAgentPool].sort((a, b) => b.score - a.score || (a.player.id < b.player.id ? -1 : 1));
  // 前年に良い成績（一軍・既存の色分けで「良」）を残した選手が自由契約にいるか → タブに★
  // 基準：直近3年のうちいずれかで、一軍の成績が好成績（二軍は対象外）
  const isGoodPool = (e: PoolEntry): boolean => recentFirstTeamLines(gs, e.player.id).some((r) => isGoodLine(r.line as unknown as Parameters<typeof isGoodLine>[0]));
  const poolHasStar = poolRows.some(isGoodPool);
  const poolSel = poolRows.find((e) => e.player.id === poolId) ?? null;
  if (poolSel) {
    const p = poolSel.player;
    const former = poolSel.fromTeamId === me;
    const squad = former ? "development" : pform.squad;
    const ask = squad === "development" ? poolAskingDevelopment(p) : poolAsking(p);
    const salary = Math.min(POOL_SALARY_MAX, Math.max(POOL_SALARY_MIN, pform.salary));
    const sign = () => {
      const r = signFromPool(gs, me, p.id, { salary, years: pform.years, squad });
      if (r.ok) {
        setGs(r.state);
        setPoolSigned([...poolSigned, { name: playerLabel(p), rank: rankFromOverall(calcOverall(p)), salary, years: pform.years }]);
        playSe('sign');
        setFlash({ title: "契約成立", lines: [playerLabel(p)], tone: "win" });
        setPoolId(null);
        setPmsg(null);
      } else {
        setPmsg(r.reason === "former_team" ? "自分が自由契約にした選手は、支配下では獲得できません（育成のみ）" : r.outcome === "rejected" || r.reason === "offer_too_low" ? (r.gap === "close" ? "断られました。もう少し上げれば合意してくれそうです" : "断られました。かなり足りないようです") : r.reason === "constraint" ? "枠・予算の都合で獲得できません：" + (r.violations ?? []).map((v) => VIO[v.code]).join(" ／ ") : "獲得できません");
      }
    };
    return (
      <section className="screen tall">
        {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
        <FitBox>
        {headerWith(salary, '契約後の残り')}
        <div className={`card player${vetClass(p)}`}>
          <RankBadge rank={rankFromOverall(calcOverall(p))} />
          <div className="grow">
            <strong>{playerLabel(p)}</strong><ExpBadge p={p} />
            <div className="muted small meta1">{p.age}歳・{p.proYears}年目・{roleLabel(p)}・{teamName(gs.teams, poolSel.fromTeamId)}</div>
            {playerLines(gs, p.id).map((l, i) => <div key={i} className="small">{l.label && <span className="tag">{l.label}</span>}{l.text}</div>)}
            <div className="small">目安額 {formatMoney(ask.salary)} ／ {ask.years}年</div>
          </div>
        </div>
        <div className="card">
          <div className="muted small">契約区分</div>
          <div className="tabs">
            <button type="button" disabled={former} className={squad === "regular" ? "active" : ""} aria-pressed={squad === "regular"} onClick={() => setPform({ ...pform, squad: "regular", salary: poolAsking(p).salary })}>支配下</button>
            <button type="button" className={squad === "development" ? "active" : ""} aria-pressed={squad === "development"} onClick={() => setPform({ ...pform, squad: "development", salary: poolAskingDevelopment(p).salary })}>育成</button>
          </div>
          {former && <div className="muted small">自分が自由契約にした選手は育成契約のみ可能です。</div>}
        </div>
        <div className="card">
          <div className="muted small">年俸</div>
          <div className="row between">
            <button type="button" className="btn" onClick={() => setPform({ ...pform, salary: Math.max(POOL_SALARY_MIN, salary - 100) })}>－</button>
            <strong>{formatMoney(salary)}</strong>
            <button type="button" className="btn" onClick={() => setPform({ ...pform, salary: Math.min(POOL_SALARY_MAX, salary + 100) })}>＋</button>
          </div>
          <input type="range" className="slider" aria-label="年俸" min={POOL_SALARY_MIN} max={POOL_SALARY_MAX} step={SALARY.roundTo}
            value={Math.min(POOL_SALARY_MAX, Math.max(POOL_SALARY_MIN, salary))} onChange={(e) => setPform({ ...pform, salary: Number(e.target.value) })} />
          <div className="muted small">年数</div>
          <div className="tabs">
            {[1, 2, 3].map((y) => <button key={y} type="button" aria-pressed={pform.years === y} className={pform.years === y ? "active" : ""} onClick={() => setPform({ ...pform, years: y })}>{y}年</button>)}
          </div>
        </div>
        </FitBox>
        <div className="sticky-bar col">
          {pmsg && <div className="over small" role="alert">{pmsg}</div>}
          <div className="row"><button type="button" className="btn grow" onClick={() => { setPoolId(null); setPmsg(null); }}>戻る</button></div>
          <button type="button" className="btn primary" onClick={sign}>この条件で契約する</button>
        </div>
      </section>
    );
  }

  if (sel) {
    const offer: FaOffer = { teamId: me, playerId: sel.player.id, salary: form.salary, years: form.years, promise: form.promise };
    const interest = faOfferInterest(gs, offer);
    const trial = submitFaOffer(gs, offer);
    const vio = trial.violations ?? [];
    const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
    const clampSalary = (v: number) => Math.min(FA_SALARY_MAX, Math.max(FA_SALARY_MIN, Math.round(v / SALARY.roundTo) * SALARY.roundTo));
    return (
      <section className="screen tall">
        <FitBox>
        {headerWith(offeredTotal - (sel.myOffer?.salary ?? 0) + form.salary)}
        <div className={`card player${vetClass(sel.player)}`}>
          <RankBadge rank={rankFromOverall(calcOverall(sel.player))} />
          <div className="grow">
            <strong>{playerLabel(sel.player)}</strong><ExpBadge p={sel.player} />
            <div className="muted small meta1">{sel.player.age}歳・{sel.player.proYears}年目・{roleLabel(sel.player)}・{teamName(gs.teams, sel.fromTeamId)}</div>
            <div className="small">希望 {formatMoney(sel.ask.salary)} ／ {sel.ask.years}年 ／ 他球団の関心 {sel.interest}球団</div>
          </div>
        </div>

        <div className="card">
          <div className="muted small">年俸</div>
          <div className="row between">
            <button type="button" className="btn" aria-label="年俸を下げる" onClick={() => set({ salary: clampSalary(form.salary - STEP) })}>－</button>
            <strong>{formatMoney(form.salary)}</strong>
            <button type="button" className="btn" aria-label="年俸を上げる" onClick={() => set({ salary: clampSalary(form.salary + STEP) })}>＋</button>
          </div>
          <input
            type="range" className="slider" aria-label="年俸" min={FA_SALARY_MIN} max={FA_SALARY_MAX} step={SALARY.roundTo}
            value={Math.min(FA_SALARY_MAX, Math.max(FA_SALARY_MIN, form.salary))} onChange={(e) => set({ salary: clampSalary(Number(e.target.value)) })}
          />
        </div>
        <div className="card">
          <div className="muted small">契約年数</div>
          <div className="tabs">
            {Array.from({ length: FA.maxYears }, (_, i) => i + 1).map((y) => (
              <button key={y} type="button" aria-pressed={form.years === y} className={form.years === y ? 'active' : ''} onClick={() => set({ years: y })}>{y}年</button>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="muted small">起用の約束</div>
          <div className="tabs">
            <button type="button" aria-pressed={form.promise === 'none'} className={form.promise === 'none' ? 'active' : ''} onClick={() => set({ promise: 'none' })}>なし</button>
            <button type="button" aria-pressed={form.promise === 'starter'} className={form.promise === 'starter' ? 'active' : ''} onClick={() => set({ promise: 'starter' })}>レギュラー保証</button>
          </div>
        </div>
        <div className={`card interest-${interest}`} role="status">
          <strong>{interestText(interest)}</strong>
          <div className="muted small">今のチーム状況では、高い条件を示さないと来てくれにくいです。</div>
        </div>

        </FitBox>
        <div className="sticky-bar col">
          {vio.length > 0 && <div className="over small" role="alert">提示できません：{vio.map((v) => VIO[v.code]).join(' ／ ')}</div>}
          <div className="row">
            <button type="button" className="btn grow" onClick={() => setSelId(null)}>戻る</button>
            {sel.myOffer && (
              <button type="button" className="btn grow" onClick={() => { setGs(withdrawFaOffer(gs, me, sel.player.id)); setSelId(null); }}>提示を取り下げる</button>
            )}
          </div>
          <button type="button" className="btn primary" disabled={!trial.ok} onClick={() => { setGs(trial.state); setSelId(null); }}>
            {sel.myOffer ? '条件を更新して提示' : 'この条件で提示'}
          </button>
        </div>
      </section>
    );
  }

  const open = (r: FaMarketRow) => {
    const o = r.myOffer;
    const cl = (v: number) => Math.min(FA_SALARY_MAX, Math.max(FA_SALARY_MIN, v));
    setForm(o ? { salary: cl(o.salary), years: o.years, promise: o.promise } : { salary: cl(r.ask.salary), years: r.ask.years, promise: 'none' });
    setSelId(r.player.id);
  };

  return (
    <section className="screen tall list-screen">
      {pp.node}
      {flash && <FlashOverlay flash={flash} onClose={() => setFlash(null)} />}
      <header>
        <div className="muted small">{game.year}年目 オフ FA・自由契約</div>
        <h2>FA市場</h2>
      </header>
      {headerWith()}
      <NeedsCard state={gs} />
      <p className="notice">今のチーム状況では、高い条件が必要です。気になる選手を選んで条件を出しましょう。</p>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={view === "fa"} className={view === "fa" ? "active" : ""} onClick={() => setView("fa")}>FA選手（{rows.length}）</button>
        <button role="tab" aria-selected={view === "pool"} className={view === "pool" ? "active" : ""} onClick={() => setView("pool")}>{poolHasStar && <span className="tab-star" aria-label="好成績の選手がいます">★</span>}自由契約（{poolRows.length}）</button>
      </div>
      {view === "pool" && (
        <>
          <div className="tabs" role="tablist">
            {([["all", "全て"], ["pitcher", "投手"], ["batter", "野手"]] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={poolKind === k} className={poolKind === k ? "active" : ""} onClick={() => { setPoolKind(k); setPoolPos("all"); setPoolShown(30); }}>{l}</button>
            ))}
          </div>
          <div className="row">
            <label className="sort grow">
              並べ替え
              <select value={poolSort} onChange={(e) => { setPoolSort(e.target.value as typeof poolSort); setPoolShown(30); }}>
                <option value="perf">成績順（前年）</option>
                <option value="overall">総合力順</option>
                <option value="age">若い順</option>
                <option value="ask">要求年俸の安い順</option>
              </select>
            </label>
            {poolKind === "batter" && (
              <label className="sort">
                守備
                <select value={poolPos} onChange={(e) => { setPoolPos(e.target.value); setPoolShown(30); }}>
                  <option value="all">全て</option>
                  {["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"].map((x) => <option key={x} value={x}>{POSITION_LABEL[x]}</option>)}
                </select>
              </label>
            )}
          </div>
          {(() => {
            const perf = (e: PoolEntry) => {
              const st = getLastSeasonStats(gs, e.player.id);
              return st.first || st.farm ? performanceScore(e.player, gs.lastSeasonStats) : -Infinity;
            };
            const rankIdx = (o: number) => RANK_ORDER.length - 1 - RANK_ORDER.indexOf(rankFromOverall(o));
            const key = (e: PoolEntry): number =>
              poolSort === "perf" ? perf(e) : poolSort === "overall" ? calcOverall(e.player) : poolSort === "age" ? -e.player.age : -poolAsking(e.player).salary;
            const filtered = poolRows
              .filter((e) => (poolKind === "all" || e.player.kind === poolKind) && (poolPos === "all" || (e.player.kind === "batter" && e.player.position === poolPos)))
              .map((e) => ({ e, k: key(e), o: calcOverall(e.player) }))
              .sort((x, y) => (poolSort === "perf" ? rankIdx(y.o) - rankIdx(x.o) : 0) || (x.k === y.k ? 0 : x.k === -Infinity ? 1 : y.k === -Infinity ? -1 : y.k - x.k) || y.o - x.o || (x.e.player.id < y.e.player.id ? -1 : 1))
              .map((x) => x.e);
            return (
              <>
                <LongPressHint />
                <div className="muted small">{filtered.length}人{poolSort === "perf" ? "（前年の成績が良い順。成績なしは末尾）" : ""}</div>
                <ul className="list list-scroll">
                  {filtered.length === 0 && <li className="card muted">該当する選手はいません</li>}
                  {filtered.slice(0, poolShown).map((e) => {
                    const ask = poolAsking(e.player);
                    return (
                      <li key={e.player.id} {...pp.bind(e.player.id)}>
                        <button type="button" className={`card cand${vetClass(e.player)}`} onClick={() => { const former = e.fromTeamId === me; setPform({ salary: former ? poolAskingDevelopment(e.player).salary : ask.salary, years: ask.years, squad: former ? "development" : "regular" }); setPmsg(null); setPoolId(e.player.id); }}>
                          <RankBadge rank={rankFromOverall(calcOverall(e.player))} />
                          <span className="grow">
                            {isGoodPool(e) && <span className="tab-star" aria-label="前年好成績">★</span>}<strong>{playerLabel(e.player)}</strong><ExpBadge p={e.player} /><NeedBadge show={fitsNeed(needKeys, e.player, true)} />
                            <span className="muted small meta1">{e.player.age}歳・{e.player.proYears}年目・{roleLabel(e.player)}・{teamName(gs.teams, e.fromTeamId)}</span>
                            {playerLines(gs, e.player.id).map((l, i) => <span key={i} className="small block">{l.label && <span className="tag">{l.label}</span>}{l.text}</span>)}
                            <span className="small block">目安額 {formatMoney(ask.salary)}／{ask.years}年</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                  {filtered.length > poolShown && <li><button type="button" className="btn" onClick={() => setPoolShown(poolShown + 30)}>もっと見る（残り{filtered.length - poolShown}人）</button></li>}
                </ul>
              </>
            );
          })()}
        </>
      )}
      {view === "fa" && <LongPressHint />}
      <ul className="list list-scroll" hidden={view !== "fa"}>
        {rows.length === 0 && <li className="card muted">FA宣言した選手はいません</li>}
        {[...rows.filter((r) => r.fromTeamId === me), ...rows.filter((r) => r.fromTeamId !== me)].map((r) => (
          <li key={r.player.id} {...pp.bind(r.player.id)}>
            <button type="button" className={`card cand${vetClass(r.player)}${r.myOffer ? ' selected' : ''}${r.fromTeamId === me ? ' own-fa' : ''}`} onClick={() => open(r)}>
              <RankBadge rank={rankFromOverall(calcOverall(r.player))} />
              <span className="grow">
                <strong>{playerLabel(r.player)}</strong>{r.fromTeamId === me && <span className="own-fa-note">残留交渉が可能です</span>}<ExpBadge p={r.player} /><NeedBadge show={fitsNeed(needKeys, r.player, true)} />
                <span className="muted small meta1">{r.player.age}歳・{r.player.proYears}年目・{roleLabel(r.player)}・{teamName(gs.teams, r.fromTeamId)}</span>
                {playerLines(gs, r.player.id).map((l, i) => (
                  <span key={i} className="small block">{l.label && <span className="tag">{l.label}</span>}{l.text}</span>
                ))}
                <span className="small block">希望 {formatMoney(r.ask.salary)}／{r.ask.years}年 ／ 他球団の関心 {r.interest}</span>
                {r.myOffer && r.myInterest && (
                  <span className="small block"><strong>提示済み {formatMoney(r.myOffer.salary)}／{r.myOffer.years}年 {interestText(r.myInterest)}</strong></span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="sticky-bar">
        <button type="button" className="btn" onClick={onFront}>フロントへ</button>
        <button type="button" className="btn primary" onClick={() => finish()}>交渉を締め切る</button>
      </div>
    </section>
  );
}
