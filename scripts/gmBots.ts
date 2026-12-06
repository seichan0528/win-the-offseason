/**
 * 自動プレイ用の GM 戦略ボット。sim の公開API（契約更改・自由契約プール・ドラフト）だけを使い、
 * プレイヤーが実際にできる操作の範囲で判断する。
 *
 * 注意（既知の許容事項）：
 *   - 育成重視・補強重視ボットは選手の「真の潜在値（calcPotentialOverall）」を直接見ている。
 *     スカウト（潜在値の見えにくさ）が未実装のため当面許容。スカウト実装後は精度に応じたノイズを入れること。
 *   - 契約更改は AI と同じ希望年俸（desiredSalary）と減額手順を使う（交渉要素は未実装）。
 *   - ボット自身が戦力外にした選手は自由契約プールに入れない（再獲得の抜け道を避けるための割り切り）。
 */
import { autoReleasePlayerTeam } from '../src/sim/autoManager';
import { CONTRACTS, DEVELOPMENT, SALARY } from '../src/data/balance';
import { validateTransaction } from '../src/sim/constraints';
import {
  convertToDevelopment,
  keepScore,
  poolAsking,
  releasePlayer,
  renewalAcceptRatio,
  renewalDemand,
  renewPlayer,
  signFromPool,
  unresolvedContracts,
} from '../src/sim/contracts';
import { faOfferInterest, listFaMarket, openFaMarket, submitFaOffer } from '../src/sim/fa';
import { advanceToDraft, finishFaPhase, finishOffseason, finishRelease } from '../src/sim/offseasonFlow';
import {
  checkSigning,
  finishDraft,
  pendingAction,
  startDraft,
  submitBid,
  submitPick,
  type DraftState,
} from '../src/sim/draftFlow';
import { calcOverall, calcPotentialOverall, marketSalary } from '../src/sim/player';
import { createRng, nextFloat, nextInt, shuffle, type RngState } from '../src/sim/rng';
import { teamStrength } from '../src/sim/season';
import type { GameState, Player, SeasonResult, Team } from '../src/sim/types';

export type StrategyId = 'random' | 'development' | 'reinforce' | 'omakase';

export const STRATEGY_LABEL: Record<StrategyId, string> = {
  random: 'ランダム',
  development: '育成重視',
  reinforce: '補強重視',
  omakase: 'おまかせ(AI同等)',
};


interface ContractDecision {
  keep: boolean;
  /** 大きいほど先に更改（予算が尽きたら後ろが戦力外になる） */
  priority: number;
  /** 最初に提示する減俸率（希望年俸に対する倍率。既定1）。通らなければ段階的に下げる */
  startFactor?: number;
  /** 戦力外にしてよいか（keep=false かつ true のときだけ戦力外。ランダム以外は「明らかな不要選手」のみ true） */
  keepEvenIfCut?: boolean;
}

/** 明らかに戦力にならない選手（低能力かつ伸びしろなし／高齢で低能力） */
function clearlyUseless(p: Player): boolean {
  const cur = calcOverall(p);
  const pot = calcPotentialOverall(p);
  return (cur < 42 && pot - cur < 4) || (p.age >= 34 && cur < 48);
}

interface DraftPolicy {
  /** 候補の評価値（大きいほど先に指名）。null なら指名しない */
  value(p: Player, squad: 'regular' | 'development', rng: RngState): number | null;
  /** 本指名・育成の最大人数 */
  maxRegular: number;
  maxDevelopment: number;
}

interface Strategy {
  decide(p: Player, season: SeasonResult | undefined, team: Team, rng: RngState): ContractDecision;
  pool(state: GameState, rng: RngState): GameState;
  /** FA市場への入札（自球団の元選手の残留提示を含む。state.fa が開いているときに呼ぶ） */
  fa(state: GameState, season: SeasonResult | undefined, rng: RngState): GameState;
  draft: DraftPolicy;
  /** 第一次戦力外で外す選手（契約満了者のみ対象。違約金なし） */
  cutFirst?(p: Player): boolean;
}

/**
 * 短期決戦の経験（postseasonExp。画面ではラベル程度）の価値：経験1点＝球団の経験値で約 1/22 点 × 勝率 0.006/点 ≒ 戦力換算 0.02。
 * 補強重視は FA・自由契約の評価（戦力の上積み）に加点する。
 */
const expBonus = (p: Player): number => (p.postseasonExp ?? 0) * 0.02;

/** 50万円単位に切り上げ（受諾ラインを割らないため） */
const ceilSal = (v: number): number => Math.ceil(v / SALARY.roundTo) * SALARY.roundTo;

/** プレイヤー球団の契約満了選手を処理する（更改（減俸可）→ 育成切替 → 戦力外）。sim の公開API（renewPlayer 等）だけを使う */
function processContracts(state: GameState, season: SeasonResult | undefined, s: Strategy, rng: RngState): GameState {
  let cur = state;
  const stats = state.lastSeasonStats;
  const team0 = myTeam(cur);
  const decisions = unresolvedContracts(cur).map((p) => ({ p, d: s.decide(p, season, team0, rng) }));
  decisions.sort((a, b) => b.d.priority - a.d.priority || (a.p.id < b.p.id ? -1 : 1));
  for (const { p, d } of decisions) {
    let ok = false;
    if (d.keep) {
      const demand = renewalDemand(p, stats);
      const accept = renewalAcceptRatio(p);
      const start = Math.max(d.startFactor ?? 1, accept);
      const ratios = d.keepEvenIfCut ? [1, 0.9, 0.8, 0.7, 0.6, 0.5] : [1, 0.85, 0.7];
      const list = [...new Set([start, ...ratios.filter((r) => r < start && r >= accept), ...(d.keepEvenIfCut ? [accept] : [])])];
      for (const r of list) {
        const salary = p.squad === 'development' ? demand.salary : Math.max(SALARY.min, ceilSal(demand.salary * r));
        const res = renewPlayer(cur, p.id, { salary, years: demand.years });
        if (res.ok) {
          cur = res.state;
          ok = true;
          break;
        }
        if (res.outcome === 'held') break; // 提示が受諾ライン未満（ratio>=accept で選んでいるので通常は起きない）
      }
      // 減俸でも枠・予算に入らない若手は、戦力外にせず育成契約へ切り替える
      if (!ok && d.keepEvenIfCut && p.squad === 'regular' && p.age <= 26) {
        const res = convertToDevelopment(cur, p.id, { salary: DEVELOPMENT.minSalary, years: 2 });
        if (res.ok) {
          cur = res.state;
          ok = true;
        }
      }
    }
    if (!ok) cur = releasePlayer(cur, p.id).state;
  }
  return cur;
}

function myTeam(state: GameState): Team {
  return state.teams.find((t) => t.id === state.playerTeamId)!;
}

/** プールから選手を獲得（要求年俸ちょうどで提示） */
function trySign(state: GameState, playerId: string): GameState | null {
  const e = state.freeAgentPool.find((x) => x.player.id === playerId);
  if (!e) return null;
  const ask = poolAsking(e.player);
  const r = signFromPool(state, state.playerTeamId, playerId, ask);
  return r.ok ? r.state : null;
}

/** ---- ドラフト進行（ボット共通） ---- */
function runDraft(state: GameState, season: SeasonResult | undefined, pol: DraftPolicy, rng: RngState): GameState {
  let d: DraftState = startDraft(state, season);
  const pid = state.playerTeamId;
  let regularPicked = 0;
  let devPicked = 0;
  for (let guard = 0; guard < 400; guard++) {
    const pend = pendingAction(d);
    if (pend.kind === 'done') break;
    const squad = pend.kind === 'firstRoundBid' ? 'regular' : pend.phase;
    const cap = squad === 'regular' ? pol.maxRegular : pol.maxDevelopment;
    const done = squad === 'regular' ? regularPicked : devPicked;
    let choice: string | null = null;
    if (done < cap || pend.kind === 'firstRoundBid') {
      const cands = d.remaining
        .map((id) => ({ id, v: pol.value(d.candidates.find((c) => c.id === id)!, squad, rng) }))
        .filter((x): x is { id: string; v: number } => x.v !== null)
        .sort((a, b) => b.v - a.v);
      for (const c of cands) {
        if (checkSigning(d, pid, c.id, squad).length === 0) {
          choice = c.id;
          break;
        }
      }
    }
    const res = pend.kind === 'firstRoundBid' ? submitBid(d, choice) : submitPick(d, choice);
    if (!res.ok) {
      // 想定外の拒否は選択終了にして先へ進める
      const r2 = pend.kind === 'firstRoundBid' ? submitBid(d, null) : submitPick(d, null);
      d = r2.draft;
      continue;
    }
    if (choice !== null && pend.kind === 'pick') {
      if (squad === 'regular') regularPicked++;
      else devPicked++;
    }
    if (pend.kind === 'firstRoundBid' && choice !== null) {
      // 抽選で外れて再入札になる場合があるので、確定したかは名簿で判定
      const mine = res.draft.picks.some((p) => p.teamId === pid && p.round === 1);
      if (mine) regularPicked++;
    }
    d = res.draft;
  }
  if (d.phase !== 'done') throw new Error('bot draft did not finish');
  return finishDraft(d);
}

/** ---- ランダム ---- */
const randomStrategy: Strategy = {
  decide(_p, _s, _t, rng) {
    return { keep: nextFloat(rng) < 0.5, priority: nextFloat(rng) };
  },
  pool(state, rng) {
    let cur = state;
    const n = nextInt(rng, 0, 3);
    const ids = shuffle(rng, cur.freeAgentPool.map((e) => e.player.id));
    let got = 0;
    for (const id of ids) {
      if (got >= n) break;
      const r = trySign(cur, id);
      if (r) {
        cur = r;
        got++;
      }
    }
    return cur;
  },
  fa(state, _season, rng) {
    let cur = state;
    for (const row of listFaMarket(cur)) {
      if (nextFloat(rng) >= 0.3) continue;
      const r = submitFaOffer(cur, { teamId: cur.playerTeamId, playerId: row.player.id, salary: row.ask.salary, years: row.ask.years, promise: 'none' });
      if (r.ok) cur = r.state;
    }
    return cur;
  },
  draft: {
    value: (_p, _sq, rng) => (nextFloat(rng) < 0.85 ? nextFloat(rng) : null),
    maxRegular: 6,
    maxDevelopment: 3,
  },
};

/** ---- 育成重視：若手・高潜在を残し、ベテラン高年俸を整理。ドラフトは潜在重視。FAはほぼ使わない ---- */
/** 育成重視が開始時などに補う即戦力の最大人数 */
const DEV_VET_MAX = 4;

const developmentStrategy: Strategy = {
  cutFirst: (p) => p.squad === 'regular' && clearlyUseless(p),
  decide(p, season) {
    const cur = calcOverall(p);
    const pot = calcPotentialOverall(p);
    if (p.squad === 'development') return { keep: !(p.age > 27 && pot < 50) && !clearlyUseless(p), priority: pot - 100, keepEvenIfCut: true };
    if (clearlyUseless(p)) return { keep: false, priority: 0 };
    if (p.age <= 26) return { keep: true, priority: pot * 0.6 + cur * 0.4, keepEvenIfCut: true };
    // 功労者（在籍が長い＝一軍登録日数が多い、または高い総合力）は戦力外にせず減俸で残す
    const veteran = p.yearsWithTeam >= 5 || p.faRights.serviceDays >= 600 || cur >= 60;
    const ks = keepScore(p, season);
    // ベテラン高年俸は減俸で更改（戦力外にはしない）
    const highPaid = p.age >= 31 && marketSalary(cur) >= 4000;
    return {
      keep: veteran || ks >= CONTRACTS.keepThreshold - 8,
      priority: ks - (highPaid ? 10 : 0),
      startFactor: highPaid ? 0.75 : 1,
      keepEvenIfCut: veteran,
    };
  },
  pool(state) {
    // 若く高潜在の選手が余っていれば最大1人。さらに、即戦力（総合力68以上・31歳以下）を最大 vetMax 人だけ補う（5シーズン制：開始時の補強の見せ場を最低限使う）
    let cur = state;
    const young = cur.freeAgentPool
      .filter((e) => e.player.squad === 'regular' && e.player.age <= 24 && calcPotentialOverall(e.player) >= 65)
      .sort((a, b) => calcPotentialOverall(b.player) - calcPotentialOverall(a.player))
      .slice(0, 3);
    for (const e of young) {
      const r = trySign(cur, e.player.id);
      if (r) {
        cur = r;
        break;
      }
    }
    const vets = cur.freeAgentPool
      .filter((e) => e.player.squad === 'regular' && e.player.age <= 31 && calcOverall(e.player) >= 68)
      .sort((a, b) => calcOverall(b.player) - calcOverall(a.player))
      .slice(0, DEV_VET_MAX);
    for (const e of vets) {
      const r = trySign(cur, e.player.id);
      if (r) cur = r;
    }
    return cur;
  },
  fa(state, season) {
    // FA市場は使わないが、宣言した自球団の元選手（功労者・若手）は残留を提示する
    let cur = state;
    for (const row of listFaMarket(cur)) {
      if (!row.ownPlayer) continue;
      const d = developmentStrategy.decide(row.player, season, myTeam(cur), createRng('x'));
      if (!d.keep) continue;
      const r = submitFaOffer(cur, { teamId: cur.playerTeamId, playerId: row.player.id, salary: Math.max(SALARY.min, ceilSal(row.ask.salary * 0.9)), years: row.ask.years, promise: 'none' });
      if (r.ok) cur = r.state;
    }
    return cur;
  },
  draft: {
    value: (p, sq) => {
      const pot = calcPotentialOverall(p);
      const v = pot * 0.6 + calcOverall(p) * 0.4 + (p.age <= 19 ? 2 : 0);
      return v >= (sq === 'regular' ? 50 : 46) ? v : null;
    },
    maxRegular: 10,
    maxDevelopment: 6,
  },
};

/** ---- 補強重視：予算の範囲で自由契約プールから即戦力を獲得、ドラフトは即戦力 ---- */
const reinforceStrategy: Strategy = {
  cutFirst: (p) => p.squad === 'regular' && clearlyUseless(p),
  decide(p, season) {
    const cur = calcOverall(p);
    if (p.squad === 'development') return { keep: !(p.age > 26 && calcPotentialOverall(p) < 52) && !clearlyUseless(p), priority: -100, keepEvenIfCut: true };
    if (clearlyUseless(p)) return { keep: false, priority: 0 };
    // 簡単には戦力外にしない：現有戦力は減俸してでも残す（枠・予算で入らない分だけ戦力外）
    return { keep: true, priority: cur + keepScore(p, season) * 0.1, keepEvenIfCut: true };
  },
  pool(state) {
    let cur = state;
    for (let n = 0; n < 12; n++) {
      const team = myTeam(cur);
      const base = teamStrength(team);
      const cands = cur.freeAgentPool
        .filter((e) => e.player.squad === 'regular')
        .sort((a, b) => calcOverall(b.player) - calcOverall(a.player))
        .slice(0, 25);
      let best: { id: string; gain: number } | null = null;
      for (const e of cands) {
        const ask = poolAsking(e.player);
        const signed: Player = { ...e.player, contract: { salary: ask.salary, yearsLeft: ask.years } };
        if (validateTransaction(team, { add: [signed] }).length > 0) continue;
        const gain = teamStrength({ ...team, players: [...team.players, signed] }) - base + expBonus(e.player);
        // 戦力の上積みが大きい順（年俸が高い選手はわずかな上積みなら見送る）
        if (gain >= 0.05 + ask.salary / 400000 && (!best || gain > best.gain)) best = { id: e.player.id, gain };
      }
      if (!best) break;
      const r = trySign(cur, best.id);
      if (!r) break;
      cur = r;
    }
    return cur;
  },
  fa(state, season) {
    // 他球団のFA選手を戦力の上積み（teamStrength の増分）が大きい順に狙う。受諾見込み（faUtility）が足りなければ増額
    let cur = state;
    const m = cur.fa!;
    const team = myTeam(cur);
    const base = teamStrength(team);
    let planned = team.players.reduce((a, x) => a + x.contract.salary, 0);
    const cands = listFaMarket(cur)
      .map((row) => {
        const signed: Player = { ...row.player, contract: { salary: row.ask.salary, yearsLeft: row.ask.years } };
        const gain = teamStrength({ ...team, players: [...team.players, signed] }) - base + expBonus(row.player);
        return { row, gain };
      })
      .filter((x) => x.gain > 0.05 || (x.row.ownPlayer && x.row.score >= CONTRACTS.keepThreshold))
      .sort((a, b) => b.gain - a.gain);
    let n = 0;
    for (const { row, gain } of cands) {
      if (n >= 6) break;
      const entry = m.entries.find((e) => e.player.id === row.player.id)!;
      const promise = gain > 0.3 ? 'starter' : 'none';
      // 年俸・年数を調整：希望年数から始め、脈あり度が 'low' でなくなる最小の年俸を探す（予算・上積みに見合う範囲）
      let done = false;
      for (const f of [1.0, 1.1, 1.2, 1.35]) {
        const salary = ceilSal(row.ask.salary * f);
        if (planned + salary > team.budget) break;
        if (salary / 400000 > gain) break; // 上積みに見合わない高額は見送る
        for (const years of [row.ask.years, Math.min(5, row.ask.years + 1)]) {
          const offer = { teamId: cur.playerTeamId, playerId: row.player.id, salary, years, promise } as const;
          if (faOfferInterest(cur, offer) === 'low') continue;
          const r = submitFaOffer(cur, offer);
          if (r.ok) {
            cur = r.state;
            planned += salary;
            n++;
          }
          done = true;
          break;
        }
        if (done) break;
      }
      void entry;
    }
    void season;
    return cur;
  },
  draft: {
    value: (p, sq) => {
      const v = calcOverall(p) * 0.8 + calcPotentialOverall(p) * 0.2;
      return v >= (sq === 'regular' ? 45 : 99) ? v : null; // 育成は指名しない
    },
    maxRegular: 4,
    maxDevelopment: 0,
  },
};

const STRATEGIES: Record<Exclude<StrategyId, 'omakase'>, Strategy> = {
  random: randomStrategy,
  development: developmentStrategy,
  reinforce: reinforceStrategy,
};

/**
 * プレイヤー球団のオフ操作（新しい流れ）：まとめ → 戦力外（ボットは契約更改時にまとめて判断）→ ドラフト → FA＋自由契約 → 契約更改。
 * state は playYear(…, {autoPlayerTeam:false}) の戻り（phase='summary'）。season は終えたシーズン。
 */
export function botOffseason(id: Exclude<StrategyId, 'omakase'>, state: GameState, season: SeasonResult, botRng: RngState): GameState {
  return botFlow(STRATEGIES[id], state, season, botRng);
}

function botFlow(s: Strategy, state: GameState, season: SeasonResult | undefined, botRng: RngState): GameState {
  let cur = advanceToDraft(state).state;
  cur = runDraft(cur, season, s.draft, botRng);
  // 戦力外（ドラフト後の1段階）：契約満了で明らかに不要な選手だけ外す（違約金なし）。他は契約更改で判断
  if (s.cutFirst) {
    for (const p of unresolvedContracts(cur)) {
      if (s.cutFirst(p)) cur = releasePlayer(cur, p.id).state;
    }
  }
  cur = openFaMarket(finishRelease(autoReleasePlayerTeam(cur)).state);
  if (cur.fa) cur = s.fa(cur, season, botRng);
  cur = s.pool(cur, botRng);
  cur = finishFaPhase(cur).state;
  cur = processContracts(cur, season, s, botRng);
  // 保留などで残った契約満了者は AI と同じ判断で解決して次のシーズンへ
  return finishOffseason(cur, { autoPlayerTeam: true }).state;
}

/** 開始時フロー（startGame 直後）：同じ流れ（戦力外 → ドラフト → FA＋自由契約 → 契約更改）を1年目の前に実施 */
export function botStartingFlow(id: Exclude<StrategyId, 'omakase'>, state: GameState, botRng: RngState): GameState {
  return botFlow(STRATEGIES[id], state, undefined, botRng);
}

export function createBotRng(seed: string): RngState {
  return createRng(seed);
}

