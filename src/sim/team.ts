import {
  ABILITY_MAX,
  FA_RIGHTS,
  ABILITY_MIN,
  BUDGET,
  POPULARITY,
  AWAKENING,
  POSTSEASON_EXP,
  RIVALS,
  STARTING,
  ROSTER_COMPOSITION,
  SALARY,
  TEAM_STRENGTH,
} from '../data/balance';
import { TEAM_DEFS } from '../data/names';
import { initialOwnerState } from './owner';
import { calcOverall, generatePlayer } from './player';
import { chance, createRng, nextFloat, nextInt, nextNormal, pickWeighted, shuffle, type RngState } from './rng';
import { summarizeRoster } from './constraints';
import { applySeasonCareerHighs, generateStartingCareerHighs, limitPoolPlayers, withStartingCareerHigh } from './career';
import { keepScore } from './contracts';
import { selectFirstTeam, simulateSeason, teamStrength } from './season';
import type { BatterPosition, GameState, PreHistoryEntry, LeagueId, PitcherRole, Player, PoolEntry, SeasonResult, Team } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export interface IdCounter {
  next: number;
}

export interface TeamSpec {
  id: string;
  city: string;
  nickname: string;
  league: LeagueId;
  budget: number;
  popularity: number;
  /** 潜在総合力への補正（戦力） */
  strengthShift: number;
  /** 指定すると、生成後に全選手の能力・潜在を一律補正して teamStrength をこの値に合わせる（strengthShift は初期の目安） */
  targetStrength?: number;
  /** true なら、潜在は触らず現在能力だけを下げて targetStrength に合わせる（プレイヤー球団：主力流出で最下位になった設定） */
  weakenCurrentOnly?: boolean;
  /** 開始時の年俸総額 / 予算 */
  payrollRatio: number;
}

/** 支配下の年俸を一律の倍率で調整し、(育成を含む)年俸総額を target に近づける */
function scaleRegularSalaries(players: Player[], target: number): Player[] {
  let cur = players;
  for (let i = 0; i < 6; i++) {
    const { payroll } = summarizeRoster(cur);
    if (Math.abs(payroll - target) / target < 0.003) break;
    const fixed = cur.filter((p) => p.squad === 'development').reduce((s, p) => s + p.contract.salary, 0);
    const reg = payroll - fixed;
    const factor = Math.max(0.1, (target - fixed) / reg);
    cur = cur.map((p) =>
      p.squad === 'development'
        ? p
        : {
            ...p,
            contract: {
              ...p.contract,
              salary: clamp(Math.round((p.contract.salary * factor) / SALARY.roundTo) * SALARY.roundTo, SALARY.min, SALARY.max),
            },
          },
    );
  }
  return cur;
}

function isLastPlace(season: SeasonResult, teamId: string): boolean {
  const mine = season.final.find((r) => r.teamId === teamId);
  return !!mine && season.final.every((r) => r.teamId === teamId || r.pct > mine.pct);
}

/** 全選手の能力（currentOnly でなければ潜在も）を delta だけずらす（端数は確率的に丸める。1〜100に収める） */
function shiftPlayers(rng: RngState, players: Player[], delta: number | ((p: Player) => number), currentOnly = false): Player[] {
  const map = <T extends object>(o: T, d: number): T =>
    Object.fromEntries(
      Object.entries(o).map(([k, v]) => {
        const x = (v as number) + d;
        const lo = Math.floor(x);
        return [k, clamp(lo + (nextFloat(rng) < x - lo ? 1 : 0), ABILITY_MIN, ABILITY_MAX)];
      }),
    ) as T;
  return players.map((p) => {
    const d = typeof delta === 'number' ? delta : delta(p);
    return { ...p, abilities: map(p.abilities, d), ...(currentOnly ? {} : { potential: map(p.potential, d) }) } as Player;
  });
}

/** 支配下の総合力が STARTING.minProOverall（ランクD）に満たない選手の能力を引き上げる（潜在は能力を下回らないよう揃える） */
function applyFloor(players: Player[]): Player[] {
  const min = STARTING.minProOverall;
  return players.map((p) => {
    if (p.squad !== 'regular' || calcOverall(p) >= min) return p;
    let cur = p;
    for (let i = 0; i < 40 && calcOverall(cur) < min; i++) {
      const up = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.min(ABILITY_MAX, (v as number) + 1)])) as T;
      const abilities = up(cur.abilities);
      const potential = Object.fromEntries(
        Object.entries(cur.potential).map(([k, v]) => [k, Math.max(v as number, (abilities as unknown as Record<string, number>)[k] as number)]),
      );
      cur = { ...cur, abilities, potential } as unknown as Player;
    }
    return cur;
  });
}

/** 生成した選手の戦力（teamStrength）が target になるよう、全選手を一律補正する（数回反復）。潜在も一緒にずらす */
function calibrateStrength(rng: RngState, players: Player[], target: number): Player[] {
  let cur = players;
  for (let i = 0; i < 3; i++) {
    const err = target - teamStrength({ players: cur } as Team);
    if (Math.abs(err) < 0.15) break;
    cur = applyFloor(shiftPlayers(rng, cur, err));
  }
  return cur;
}

/**
 * 「主力流出で最下位になった球団」：潜在は触らず、現在能力だけを下げて target に合わせる。
 * スター級（現在総合力が高い）は超過分を圧縮、ベテランは追加で低下、そのあと全員を一律に下げて戦力を合わせる。
 */
function weakenCurrentAbilities(rng: RngState, players: Player[], target: number): Player[] {
  const c = TEAM_STRENGTH;
  const ps = STARTING.playerStars;
  // 主力が流出した後に残った「柱」（ランクS・A）を1〜3人：現在総合力の上位から選び、75〜82 に引き上げて固定する
  // 続く数人は B 級（65〜75）：主力級だが結果が出ていない（前年成績は能力相応より下振れ。startGame）
  const starCount = nextInt(rng, ps.min, ps.max);
  const bCount = nextInt(rng, ps.bMin, ps.bMax);
  const ranked = players
    .filter((p) => p.squad === 'regular')
    .sort((a, b) => calcOverall(b) - calcOverall(a) || (a.id < b.id ? -1 : 1));
  const stars = new Map<string, number>([
    ...ranked.slice(0, starCount).map((p) => [p.id, nextInt(rng, ps.overallMin, ps.overallMax)] as const),
    ...ranked.slice(starCount, starCount + bCount).map((p) => [p.id, nextInt(rng, ps.bOverallMin, ps.bOverallMax)] as const),
  ]);
  const raiseStar = (p: Player): Player => {
    const tgt = stars.get(p.id);
    if (tgt === undefined) return p;
    let cur = p;
    // 目標の総合力に合わせる（上へも下へも。下げるときは潜在はそのまま）
    for (let i = 0; i < 80 && calcOverall(cur) < tgt; i++) {
      const abilities = Object.fromEntries(Object.entries(cur.abilities).map(([k, v]) => [k, Math.min(ABILITY_MAX, (v as number) + 1)]));
      const potential = Object.fromEntries(Object.entries(cur.potential).map(([k, v]) => [k, Math.max(v as number, abilities[k] as number)]));
      cur = { ...cur, abilities, potential } as unknown as Player;
    }
    for (let i = 0; i < 80 && calcOverall(cur) > tgt + 1; i++) {
      const abilities = Object.fromEntries(Object.entries(cur.abilities).map(([k, v]) => [k, Math.max(ABILITY_MIN, (v as number) - 1)]));
      cur = { ...cur, abilities } as unknown as Player;
    }
    return cur;
  };
  let cur = players.map(raiseStar);
  // 柱以外：スター級に届く分は圧縮、ベテランは追加で低下
  cur = shiftPlayers(
    rng,
    cur,
    (p) => (stars.has(p.id) ? 0 : -(Math.max(0, calcOverall(p) - c.playerStarCap) * c.playerStarCompress + (p.age >= c.playerVetAge ? c.playerVetDecline : 0))),
    true,
  );
  for (let i = 0; i < 8; i++) {
    const err = target - teamStrength({ players: cur } as Team);
    if (Math.abs(err) < 0.15) break;
    cur = applyFloor(shiftPlayers(rng, cur, (p) => (stars.has(p.id) ? 0 : err), true));
  }
  return cur;
}

/** 1球団分の選手（支配下70 + 育成数名）を生成する */
export function generateTeamPlayers(rng: RngState, ids: IdCounter, spec: TeamSpec): Player[] {
  let players: Player[] = [];
  const add = (opts: Parameters<typeof generatePlayer>[1]): void => {
    players.push(generatePlayer(rng, opts));
  };
  const base = { origin: 'pro' as const, potentialShift: spec.strengthShift };
  const newId = (): string => `p${ids.next++}`;

  for (const [role, n] of Object.entries(ROSTER_COMPOSITION.pitchers) as [PitcherRole, number][]) {
    for (let i = 0; i < n; i++) add({ ...base, id: newId(), pitcherRole: role });
  }
  for (const [pos, n] of Object.entries(ROSTER_COMPOSITION.batters) as [BatterPosition, number][]) {
    for (let i = 0; i < n; i++) add({ ...base, id: newId(), position: pos });
  }
  // 開始時の支配下人数は球団ごとにランダム（startRegularMin〜Max）。基本の内訳を超える分は控えとして上乗せ
  const baseRegular = players.length;
  const extra = nextInt(rng, ROSTER_COMPOSITION.startRegularMin, ROSTER_COMPOSITION.startRegularMax) - baseRegular;
  const extraKeys = Object.keys(ROSTER_COMPOSITION.extraWeights);
  for (let i = 0; i < extra; i++) {
    const key = pickWeighted(rng, extraKeys.map((k) => ({ value: k, weight: ROSTER_COMPOSITION.extraWeights[k]! })));
    if (key.startsWith('P:')) add({ ...base, id: newId(), pitcherRole: key.slice(2) as PitcherRole });
    else add({ ...base, id: newId(), position: key as BatterPosition });
  }
  const devCount = nextInt(rng, ROSTER_COMPOSITION.developmentMin, ROSTER_COMPOSITION.developmentMax);
  for (let i = 0; i < devCount; i++) {
    const origin = chance(rng, 0.6) ? ('highschool' as const) : ('independent' as const);
    add({ id: newId(), origin, squad: 'development', potentialShift: spec.strengthShift });
  }
  // FA権取得済みの中堅〜ベテラン（現在総合力の高い順）を数人作る（開始時FA市場・実績ある選手用）
  const fh = STARTING.faHolders;
  const holderN = nextInt(rng, fh.min, fh.max);
  const eligibleHolder = (p: Player, minOverall: number): boolean => p.squad === 'regular' && p.age >= fh.minAge && p.age <= fh.maxAge && calcOverall(p) >= minOverall;
  const byOverall = (x: Player, y: Player): number => calcOverall(y) - calcOverall(x) || (x.id < y.id ? -1 : 1);
  // 半数程度は投手（先発・抑えの主力級を優先）。打者は現在総合力の高い順
  const holderPool = players.filter((p) => p.kind === 'batter' && eligibleHolder(p, fh.minOverall)).sort(byOverall);
  const pitchHolders = players
    .filter((p) => p.kind === 'pitcher' && eligibleHolder(p, fh.pitcherMinOverall))
    .sort((x, y) => Number(x.kind === 'pitcher' && x.pitcherRole === 'reliever') - Number(y.kind === 'pitcher' && y.pitcherRole === 'reliever') || byOverall(x, y));
  const nPitch = Math.min(pitchHolders.length, Math.round(holderN * fh.pitcherShare));
  const pickedPitch = pitchHolders.slice(0, nPitch);
  const pickedBat = holderPool.slice(0, holderN - pickedPitch.length);
  const holders = new Set([...pickedPitch, ...pickedBat].map((p) => p.id));
  players = players.map((p) =>
    holders.has(p.id)
      ? { ...p, contract: { ...p.contract, yearsLeft: nextInt(rng, 0, fh.yearsLeftMax) }, faRights: { serviceDays: FA_RIGHTS.requiredDays + nextInt(rng, 0, 400), acquired: true } }
      : p,
  );
  const target = Math.round(spec.budget * spec.payrollRatio);
  const calibrated =
    spec.targetStrength === undefined
      ? players
      : spec.weakenCurrentOnly
        ? weakenCurrentAbilities(rng, players, spec.targetStrength)
        : calibrateStrength(rng, players, spec.targetStrength);
  return scaleRegularSalaries(applyFloor(calibrated), target);
}

export function generateTeam(rng: RngState, ids: IdCounter, spec: TeamSpec): Team {
  return {
    id: spec.id,
    name: spec.city + spec.nickname,
    city: spec.city,
    nickname: spec.nickname,
    league: spec.league,
    budget: spec.budget,
    popularity: spec.popularity,
    players: generateTeamPlayers(rng, ids, spec),
    deadMoney: [],
  };
}

/** 球団選択前の12球団（プレイヤー球団なし）。名前・リーグ・戦力は seed だけで決まる */
export interface League {
  seed: string;
  teams: Team[];
  /** 乱数状態（球団生成後） */
  rng: { s: number };
  nextPlayerId: number;
}

/** 球団選択画面向けの表示情報 */
export interface TeamPreview {
  id: string;
  name: string;
  city: string;
  nickname: string;
  league: LeagueId;
  /** 選択前（AI球団としての）予算・年俸総額（万円） */
  budget: number;
  payroll: number;
  popularity: number;
  /** 支配下の総合力平均 */
  avgOverall: number;
  /** 戦力順位（1が最強、12球団中） */
  strengthRank: number;
}

/** プレイヤー球団の開始条件（選んだ球団に適用される値） */
export interface StartingConditions {
  budget: number;
  popularity: number;
  /** 目標戦力（teamStrength） */
  targetStrength: number;
  payrollRatioMin: number;
  payrollRatioMax: number;
}

export function startingConditions(): StartingConditions {
  return {
    budget: BUDGET.player,
    popularity: POPULARITY.player,
    targetStrength: TEAM_STRENGTH.player,
    payrollRatioMin: STARTING.playerPayrollRatio.min,
    payrollRatioMax: STARTING.playerPayrollRatio.max,
  };
}

/** 12球団を生成（全球団AI扱い）。同じ seed なら必ず同じ結果 */
export function generateLeague(seed: string): League {
  const rng = createRng(seed);
  // 球団名・リーグは固定（TEAM_DEFS）。予算・戦力・人気だけが seed でランダム
  const total = TEAM_DEFS.length;
  const ids: IdCounter = { next: 1 };
  const aiMid = (BUDGET.aiMin + BUDGET.aiMax) / 2;
  const aiHalf = (BUDGET.aiMax - BUDGET.aiMin) / 2;

  const teams: Team[] = [];
  for (let i = 0; i < total; i++) {
    const budget = Math.round((BUDGET.aiMin + nextFloat(rng) * (BUDGET.aiMax - BUDGET.aiMin)) / 1000) * 1000;
    const strengthShift = ((budget - aiMid) / aiHalf) * TEAM_STRENGTH.aiBudgetSpan + nextNormal(rng, 0, TEAM_STRENGTH.aiNoiseSd);
    const popularity = nextInt(rng, POPULARITY.aiMin, POPULARITY.aiMax);
    const r = BUDGET.startPayrollRatio;
    teams.push(
      generateTeam(rng, ids, {
        id: `team-${i + 1}`,
        city: (TEAM_DEFS[i] as (typeof TEAM_DEFS)[number]).city,
        nickname: (TEAM_DEFS[i] as (typeof TEAM_DEFS)[number]).nickname,
        league: (TEAM_DEFS[i] as (typeof TEAM_DEFS)[number]).league,
        budget,
        popularity,
        strengthShift,
        payrollRatio: r.min + nextFloat(rng) * (r.max - r.min),
      }),
    );
  }
  return { seed, teams, rng: { s: rng.s }, nextPlayerId: ids.next };
}

function avgRegularOverall(t: Team): number {
  const reg = t.players.filter((p) => p.squad === 'regular');
  return reg.reduce((s, p) => s + calcOverall(p), 0) / Math.max(1, reg.length);
}

export function previewTeams(league: League): TeamPreview[] {
  const avgs = league.teams.map(avgRegularOverall);
  const sorted = [...avgs].sort((a, b) => b - a);
  return league.teams.map((t, i) => ({
    id: t.id,
    name: t.name,
    city: t.city,
    nickname: t.nickname,
    league: t.league,
    budget: t.budget,
    payroll: summarizeRoster(t.players).payroll,
    popularity: t.popularity,
    avgOverall: avgs[i] as number,
    strengthRank: sorted.indexOf(avgs[i] as number) + 1,
  }));
}

/**
 * 選んだ球団を「ダントツ最下位」（予算25億・戦力 TEAM_STRENGTH.player・年俸総額は予算の0.85〜0.97倍）にして開始し、
 * 他の11球団は「強豪設定」（予算35〜60億・戦力は互いに近い）で作り直す。
 * 球団名・リーグ・ID は league のまま。同一 seed + teamId なら完全再現。
 * 全選手の前年成績（lastSeasonStats、year=0）と前年順位表（lastSeasonRecords）を生成して入れる。
 * 返す state は1年目の開始前で phase='summary'（前年のシーズンのまとめから、戦力外→ドラフト→FA→契約更改の流れを経て1年目へ）。
 * UI は startDraft(state) → pendingAction / submitBid / submitPick → finishDraft(d) で開始時ドラフトを行い、playSeason / playYear へ進む。
 * 注意：選手は全球団作り直すため、league.teams の選手は使われない（名前・リーグ一覧用）。
 */
export function startGame(league: League, teamId: string): GameState {
  if (!league.teams.some((t) => t.id === teamId)) throw new RangeError(`startGame: unknown teamId ${teamId}`);
  const rng = createRng(`${league.seed}|${teamId}`);
  const ids: IdCounter = { next: league.nextPlayerId };
  const c = startingConditions();
  const mid = (RIVALS.budgetMin + RIVALS.budgetMax) / 2;
  const half = (RIVALS.budgetMax - RIVALS.budgetMin) / 2;
  const teams = league.teams.map((orig) => {
    const base = { id: orig.id, city: orig.city, nickname: orig.nickname, league: orig.league };
    if (orig.id === teamId) {
      return generateTeam(rng, ids, {
        ...base,
        budget: c.budget,
        popularity: c.popularity,
        strengthShift: TEAM_STRENGTH.playerPotentialShift, // 潜在は他球団と同じ分布（弱さは現在能力だけで表現する）
        targetStrength: c.targetStrength,
        weakenCurrentOnly: true,
        payrollRatio: c.payrollRatioMin + nextFloat(rng) * (c.payrollRatioMax - c.payrollRatioMin),
      });
    }
    const budget = Math.min(BUDGET.max, Math.round((RIVALS.budgetMin + nextFloat(rng) * (RIVALS.budgetMax - RIVALS.budgetMin)) / 1000) * 1000);
    const r = BUDGET.startPayrollRatio;
    const targetStrength = RIVALS.strengthMean + ((budget - mid) / half) * RIVALS.budgetStrengthSpan + nextNormal(rng, 0, RIVALS.noiseSd);
    return generateTeam(rng, ids, {
      ...base,
      budget,
      popularity: nextInt(rng, POPULARITY.aiMin, POPULARITY.aiMax),
      strengthShift: targetStrength - TEAM_STRENGTH.baseAtZeroShift,
      targetStrength,
      payrollRatio: r.min + nextFloat(rng) * (r.max - r.min),
    });
  });
  // 元主力の流出：他球団の主力級の選手を、プレイヤー球団から過去数年で流出した選手として登録する（メタデータのみ。能力・戦力は変えない）
  const ex = STARTING.exStars;
  const STARTING_A = STARTING.preHistoryA;
  const exCands = shuffle(
    rng,
    teams
      .filter((t) => t.id !== teamId)
      .flatMap((t) =>
        t.players
          .filter((p) => p.squad === 'regular' && p.age >= ex.minAge && p.age <= ex.maxAge)
          .sort((a, b) => calcOverall(b) - calcOverall(a) || (a.id < b.id ? -1 : 1))
          .slice(0, ex.topN)
          .map((p) => ({ teamId: t.id, playerId: p.id })),
      ),
  );
  const exCount = nextInt(rng, ex.min, ex.max);
  const exPicked = new Map<string, { teamId: string; year: number; reason: 'fa' | 'trade' }>();
  const usedTeams = new Set<string>();
  for (const c of exCands) {
    if (exPicked.size >= exCount) break;
    if (usedTeams.has(c.teamId)) continue;
    usedTeams.add(c.teamId);
    exPicked.set(c.playerId, { teamId, year: ex.departedYear, reason: chance(rng, 0.5) ? 'fa' : 'trade' });
  }
  // 球団史：A年（year -1）日本一 → 同年オフに主力流出 → B年（year 0＝前年成績）ダントツ最下位
  const winsA = nextInt(rng, STARTING_A.winsMin, STARTING_A.winsMax);
  const preHistory: PreHistoryEntry[] = [{ year: ex.departedYear, rank: 1, wins: winsA, losses: 143 - winsA, champion: true, note: '日本一（リーグ優勝・日本シリーズ制覇）。同年オフに主力が流出' }];
  // 短期決戦の経験（開始時）：他球団の一軍メンバーは戦力順位（強豪ほど高い）に応じた値、プレイヤー球団は主力が流出済みで低く、
  // 流出した元主力は高い経験値を持っていく
  const px = POSTSEASON_EXP.start;
  const rivalOrder = teams.filter((t) => t.id !== teamId).sort((a, b) => teamStrength(b) - teamStrength(a) || (a.id < b.id ? -1 : 1)).map((t) => t.id);
  const yt = STARTING.youngTalent;
  const teamsWithEx = teams.map((t) => {
    const firstIds = new Set(selectFirstTeam(t).lineup.concat([]).map((p) => p.id));
    const ft = selectFirstTeam(t);
    for (const p of [...ft.bench, ...ft.rotation, ...ft.bullpen, ...(ft.closer ? [ft.closer] : [])]) firstIds.add(p.id);
    const rank = rivalOrder.indexOf(t.id);
    const base = rank < 0 ? 0 : px.highest - ((px.highest - px.lowest) * rank) / Math.max(1, rivalOrder.length - 1);
    return {
      ...t,
      players: t.players.map((p) => {
        const dep = exPicked.get(p.id);
        let exp: number;
        if (dep) exp = nextInt(rng, px.exStars.min, px.exStars.max);
        else if (t.id === teamId) exp = nextInt(rng, 0, px.ownMax);
        else if (firstIds.has(p.id)) exp = clamp(Math.round(base + nextNormal(rng, 0, px.noiseSd)), 0, POSTSEASON_EXP.cap);
        else exp = nextInt(rng, 0, px.benchMax);
        // 開始時から在籍する若手（プロ1〜3年目）にも、まれに覚醒の素質持ち（非公開）を置く
        const talent = !dep && p.proYears <= yt.maxProYears && nextFloat(rng) < yt.prob ? { hiddenCeiling: nextInt(rng, AWAKENING.ceiling[0], AWAKENING.ceiling[1]) } : {};
        return { ...p, postseasonExp: exp, ...talent, ...(dep ? { departedFrom: dep } : {}) };
      }),
    };
  });
  // 開始時の自由契約プール：即戦力級（中堅〜ベテラン）を数人置く（開始時のオフの補強の余地）
  const sp = STARTING.poolVets;
  const startingPool: PoolEntry[] = [];
  const vetOveralls: number[] = [
    ...(chance(rng, sp.sChance) ? [nextInt(rng, sp.sOverall[0], sp.sOverall[1])] : []),
    ...Array.from({ length: nextInt(rng, sp.a[0], sp.a[1]) }, () => nextInt(rng, sp.aOverall[0], sp.aOverall[1])),
    ...Array.from({ length: nextInt(rng, sp.b[0], sp.b[1]) }, () => nextInt(rng, sp.bOverall[0], sp.bOverall[1])),
    ...Array.from({ length: nextInt(rng, sp.c[0], sp.c[1]) }, () => nextInt(rng, sp.cOverall[0], sp.cOverall[1])),
  ];
  for (let i = 0; i < vetOveralls.length; i++) {
    const overall = vetOveralls[i] as number;
    // 半数は投手（先発・抑えが中心）
    const role: PitcherRole = (['starter', 'closer', 'reliever'] as const)[nextInt(rng, 0, 2)]!;
    const pos = (Object.keys(ROSTER_COMPOSITION.batters) as BatterPosition[])[nextInt(rng, 0, 7)]!;
    const kindOpts = i % 2 === 0 ? { pitcherRole: role } : { position: pos };
    // 生成のばらつきでランクがずれたら引き直す（A=75以上 / B=65〜74 / C=55〜64 の人数を守る）
    const bucket = (o: number): number => (o >= 85 ? 3 : o >= 75 ? 2 : o >= 65 ? 1 : 0);
    let gen = generatePlayer(rng, { id: `p${ids.next}`, origin: 'pro', ...kindOpts, age: nextInt(rng, sp.age[0], sp.age[1]), currentOverall: overall, potentialOverall: overall + 3 });
    for (let t = 0; t < 12 && bucket(calcOverall(gen)) !== bucket(overall); t++) {
      gen = generatePlayer(rng, { id: `p${ids.next}`, origin: 'pro', ...kindOpts, age: nextInt(rng, sp.age[0], sp.age[1]), currentOverall: overall, potentialOverall: overall + 3 });
    }
    ids.next++;
    const player = { ...gen, contract: { ...gen.contract, yearsLeft: 0 }, postseasonExp: nextInt(rng, 0, 3) };
    const from = rivalOrder[nextInt(rng, 0, rivalOrder.length - 1)] as string;
    startingPool.push({ player, fromTeamId: from, releasedYear: 0, offseasons: 0, score: keepScore(player) });
  }
  // 前年（year=0）のシーズンを仮想的に実施して、前年成績・前年順位表を作る
  // プレイヤー球団は「前年最下位」（12球団中、勝率が単独で最も低い）になるまで引き直す（ドラフトのウェーバー順に使う）
  let prev = simulateSeason(teamsWithEx, 0, rng);
  for (let i = 1; i < STARTING.prevSeasonMaxTries && !isLastPlace(prev, teamId); i++) prev = simulateSeason(teamsWithEx, 0, rng);
  // プレイヤー球団のB級の選手は前年成績が能力相応より悪い（苦しんでいて結果が出ていない）
  const slump = STARTING.playerSlump;
  const batting = { ...prev.batting };
  const pitching = { ...prev.pitching };
  for (const p of teamsWithEx.find((t) => t.id === teamId)!.players) {
    const o = calcOverall(p);
    if (p.squad !== 'regular' || o < slump.minOverall || o >= slump.maxOverall) continue;
    const b = batting[p.id];
    if (b) {
      const avg = Math.max(0.15, b.avg - slump.avg);
      batting[p.id] = { ...b, avg, hits: Math.round(b.ab * avg), hr: Math.round(b.hr * slump.hrRatio), rbi: Math.round(b.rbi * slump.rbiRatio) };
    }
    const l = pitching[p.id];
    if (l) pitching[p.id] = { ...l, era: Math.round((l.era + slump.eraAdd) * 100) / 100, wins: Math.round(l.wins * slump.winRatio) };
  }
  const mineRow = prev.final.find((r) => r.teamId === teamId)!;
  preHistory.push({ year: 0, rank: mineRow.rank, wins: mineRow.wins, losses: mineRow.losses, champion: false, note: '主力の流出を埋める選手が台頭せず、リーグ最下位' });
  const startStats = { year: 0, batting, pitching, farmBatting: prev.farmBatting, farmPitching: prev.farmPitching, absences: prev.absences };
  const poolWithCh = startingPool.map((e) => ({ ...e, player: withStartingCareerHigh(rng, e.player) })); // プールの即戦力にもキャリアハイ
  // 開始時の自由契約プールの即戦力は、前年の出場なし or 極端に少ない（理由つき）。キャリアハイ・直近成績もそれに合わせる
  const limited = limitPoolPlayers(startStats, poolWithCh.map((e) => e.player), 0);
  return {
    seed: league.seed,
    year: 1,
    // 開始時のプロ在籍選手の過去のベストシーズン（キャリアハイ）。前年の成績がそれを上回っていれば前年（year=0）が更新する
    teams: applySeasonCareerHighs(generateStartingCareerHighs(rng, teamsWithEx, { batting, pitching, farmBatting: prev.farmBatting, farmPitching: prev.farmPitching }), batting, pitching, 0, prev.farmBatting, prev.farmPitching),
    playerTeamId: teamId,
    rng: { s: league.rng.s },
    nextPlayerId: ids.next,
    freeAgentPool: poolWithCh.map((e, i) => ({ ...e, player: limited.players[i] as Player })),
    lastSeasonStats: limited.stats,
    lastSeasonRecords: prev.final,
    preHistory,
    phase: 'summary',
    owner: initialOwnerState(),
    fa: null,
  };
}

export interface FormerStar {
  player: Player;
  /** 現在の在籍球団 */
  currentTeamId: string;
  /** 流出した年度（開始時の元主力は 0 以下） */
  departedYear: number;
  reason: 'fa' | 'trade';
}

/**
 * 球団 teamId から流出した元主力（現在は他球団に在籍）の一覧（現在総合力の高い順）。
 * UI の「元◯◯の主力」表示や、将来の出戻り（FA復帰）演出に使う。開始時はプレイヤー球団の元主力が 2〜4 人いる。
 */
export function formerStarsOf(state: GameState, teamId: string): FormerStar[] {
  const out: FormerStar[] = [];
  for (const t of state.teams) {
    if (t.id === teamId) continue;
    for (const p of t.players) {
      if (p.departedFrom?.teamId === teamId) out.push({ player: p, currentTeamId: t.id, departedYear: p.departedFrom.year, reason: p.departedFrom.reason });
    }
  }
  return out.sort((a, b) => calcOverall(b.player) - calcOverall(a.player) || (a.player.id < b.player.id ? -1 : 1));
}
