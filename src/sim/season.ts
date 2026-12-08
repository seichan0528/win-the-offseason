import { ABSENCE, FA_RIGHTS, LEAGUE, SEASON, STATS } from '../data/balance';
import { INJURY_PARTS } from '../data/injuries';
import { calcOverall } from './player';
import { nextFloat, nextInt, nextNormal, shuffle, type RngState } from './rng';
import type {
  Absence,
  Batter,
  BatterPosition,
  BattingLine,
  LeagueAwards,
  LeagueId,
  Pitcher,
  PitchingLine,
  Player,
  SeasonResult,
  SeasonStats,
  PlayerSeasonLine,
  PlayerSeasonStats,
  StandingRow,
  Team,
} from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const POSITIONS: readonly BatterPosition[] = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];

export interface FirstTeam {
  lineup: Batter[];
  bench: Batter[];
  rotation: Pitcher[];
  /** 中継ぎ。抑えは別 */
  bullpen: Pitcher[];
  closer: Pitcher | null;
}

const byOverall = (a: Player, b: Player): number => calcOverall(b) - calcOverall(a) || (a.id < b.id ? -1 : 1);

const firstTeamCache = new WeakMap<readonly Player[], FirstTeam>();

/**
 * 一軍相当の選手を選ぶ（支配下のみ。育成は一軍に出られない）。
 * 結果は team.players（配列そのもの）をキーにキャッシュする（選手配列は更新のたびに新しい配列になる＝不変の前提。呼び出し側は結果を変更しないこと）。
 */
export function selectFirstTeam(team: Team): FirstTeam {
  const hit = firstTeamCache.get(team.players);
  if (hit) return hit;
  const ft = computeFirstTeam(team);
  firstTeamCache.set(team.players, ft);
  return ft;
}

function computeFirstTeam(team: Team): FirstTeam {
  const cfg = SEASON.firstTeam;
  const regular = team.players.filter((p) => p.squad === 'regular');
  const batters = regular.filter((p): p is Batter => p.kind === 'batter').sort(byOverall);
  const pitchers = regular.filter((p): p is Pitcher => p.kind === 'pitcher').sort(byOverall);

  // 打線：各ポジションの最良 → 空きは残りから → 残りの最良を DH
  const used = new Set<string>();
  const lineup: Batter[] = [];
  for (const pos of POSITIONS) {
    const b = batters.find((x) => x.position === pos && !used.has(x.id));
    if (b) {
      used.add(b.id);
      lineup.push(b);
    }
  }
  for (const b of batters) {
    if (lineup.length >= cfg.lineup) break;
    if (!used.has(b.id)) {
      used.add(b.id);
      lineup.push(b);
    }
  }
  const bench = batters.filter((b) => !used.has(b.id)).slice(0, cfg.bench);

  // 投手：先発 → 抑え → 中継ぎ（不足は他の役割から補う）
  const pused = new Set<string>();
  const take = (pool: Pitcher[], n: number): Pitcher[] => {
    const out: Pitcher[] = [];
    for (const p of pool) {
      if (out.length >= n) break;
      if (!pused.has(p.id)) {
        pused.add(p.id);
        out.push(p);
      }
    }
    return out;
  };
  const rotation = take(pitchers.filter((p) => p.pitcherRole === 'starter'), cfg.rotation);
  if (rotation.length < cfg.rotation) rotation.push(...take(pitchers, cfg.rotation - rotation.length));
  const closer = take(pitchers.filter((p) => p.pitcherRole === 'closer'), 1)[0] ?? take(pitchers, 1)[0] ?? null;
  const bullpen = take(pitchers.filter((p) => p.pitcherRole === 'reliever'), cfg.bullpen);
  if (bullpen.length < cfg.bullpen) bullpen.push(...take(pitchers, cfg.bullpen - bullpen.length));
  return { lineup, bench, rotation, bullpen, closer };
}

function padAvg(values: number[], n: number): number {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += values[i] ?? SEASON.replacementOverall;
  return sum / n;
}

/** チーム戦力（総合力と同じ尺度）。打線・先発・救援（上位6人+抑え）の重み付き平均 */
const strengthCache = new WeakMap<readonly Player[], number>();

export function teamStrength(team: Team): number {
  const cached = strengthCache.get(team.players);
  if (cached !== undefined) return cached;
  const ft = selectFirstTeam(team);
  const w = SEASON.strengthWeights;
  const lineup = padAvg(ft.lineup.map(calcOverall), SEASON.firstTeam.lineup);
  const rotation = padAvg(ft.rotation.map(calcOverall), SEASON.firstTeam.rotation);
  const pen = [...ft.bullpen.slice(0, 6), ...(ft.closer ? [ft.closer] : [])].map(calcOverall);
  const bullpen = padAvg(pen, 7);
  const v = lineup * w.lineup + rotation * w.rotation + bullpen * w.bullpen;
  strengthCache.set(team.players, v);
  return v;
}

/** A が B に勝つ確率（homeA: A が本拠地） */
export function winProbability(strengthA: number, strengthB: number, homeBonus = 0): number {
  const x = (strengthA - strengthB) * SEASON.strengthScale;
  return clamp(1 / (1 + Math.exp(-x)) + homeBonus, 0.05, 0.95);
}

interface ScheduledGame {
  home: number;
  away: number;
  month: number;
}

/** 日程：ペアごとの試合を月に均等配分。ホーム/アウェイは交互 */
function buildSchedule(teams: readonly Team[]): ScheduledGame[] {
  const games: ScheduledGame[] = [];
  for (let i = 0; i < teams.length; i++) {
    for (let j = i + 1; j < teams.length; j++) {
      const same = (teams[i] as Team).league === (teams[j] as Team).league;
      const n = same ? SEASON.intraLeaguePerPair : SEASON.interleaguePerPair;
      for (let k = 0; k < n; k++) {
        const month = Math.floor((k * SEASON.months) / n);
        games.push(k % 2 === 0 ? { home: i, away: j, month } : { home: j, away: i, month });
      }
    }
  }
  return games;
}

function standings(teams: readonly Team[], wins: readonly number[], losses: readonly number[], ties: readonly number[]): StandingRow[] {
  const rows: StandingRow[] = teams.map((t, i) => {
    const decided = (wins[i] as number) + (losses[i] as number);
    const g = decided + (ties[i] as number);
    return {
      teamId: t.id,
      league: t.league,
      wins: wins[i] as number,
      losses: losses[i] as number,
      ties: ties[i] as number,
      games: g,
      // 勝率は 勝 ÷（勝＋敗）。引き分けは勝率に含めない（NPB と同じ）
      pct: decided === 0 ? 0 : (wins[i] as number) / decided,
      rank: 0,
      gamesBehind: 0,
    };
  });
  for (const lg of LEAGUE.leagues) {
    const inL = rows
      .filter((r) => r.league === lg)
      .sort((a, b) => b.pct - a.pct || b.wins - a.wins || (a.teamId < b.teamId ? -1 : 1));
    const top = inL[0];
    inL.forEach((r, idx) => {
      r.rank = idx + 1;
      if (top) r.gamesBehind = (top.wins - r.wins + (r.losses - top.losses)) / 2;
    });
  }
  return rows;
}

const r1 = (v: number): number => Math.round(v * 10) / 10;
const round = Math.round;

export function batterLine(rng: RngState, b: Batter, starter: boolean): BattingLine {
  const c = STATS.batter;
  const a = b.abilities;
  const games = starter
    ? Math.round(SEASON.games * (c.gamesMin + nextFloat(rng) * (1 - c.gamesMin)))
    : Math.round(c.benchGames * (0.7 + nextFloat(rng) * 0.6));
  const ab = round(games * (starter ? c.abPerGameStarter : c.abPerGameBench));
  const avgTrue = clamp(
    c.avgBase + (a.contact - 50) * c.avgPerContact + (a.power - 50) * c.avgPerPower + (a.speed - 50) * c.avgPerSpeed + nextNormal(rng, 0, c.avgNoiseSd),
    c.avgMin,
    c.avgMax,
  );
  const hits = round(ab * avgTrue);
  const hrRate = Math.max(0, c.hrBase + (a.power - 50) * c.hrPerPower + (a.contact - 50) * c.hrPerContact);
  const hr = Math.min(hits, Math.max(0, round(ab * hrRate * Math.max(0.2, 1 + nextNormal(rng, 0, c.hrNoiseSd)))));
  const rbi = Math.max(0, round(hr * c.rbiPerHr + (hits - hr) * c.rbiPerOtherHit + nextNormal(rng, 0, c.rbiNoiseSd)));
  const sb = Math.max(
    0,
    round(Math.max(0, a.speed - c.sbThreshold) * c.sbPerSpeed * (games / SEASON.games) * Math.max(0, 1 + nextNormal(rng, 0, c.sbNoiseSd))),
  );
  return { games, ab, hits, hr, rbi, sb, avg: ab === 0 ? 0 : hits / ab };
}

export function scaleBatting(l: BattingLine, r: number): BattingLine {
  const ab = round(l.ab * r);
  const hits = round(l.hits * r);
  return { games: round(l.games * r), ab, hits, hr: round(l.hr * r), rbi: round(l.rbi * r), sb: round(l.sb * r), avg: ab === 0 ? 0 : hits / ab };
}

export function scalePitching(l: PitchingLine, r: number): PitchingLine {
  return {
    games: round(l.games * r),
    gamesStarted: round(l.gamesStarted * r),
    ip: r1(l.ip * r),
    wins: round(l.wins * r),
    losses: round(l.losses * r),
    saves: round(l.saves * r),
    holds: round(l.holds * r),
    era: l.era,
  };
}

function pitcherEra(rng: RngState, p: Pitcher): number {
  const c = STATS.pitcher;
  const a = p.abilities;
  const base = (a.velocity + a.control + a.breaking) / 3;
  return clamp(c.eraBase - (base - 50) * c.eraPerAbility + nextNormal(rng, 0, c.eraNoiseSd), c.eraMin, c.eraMax);
}

export function pitcherLine(rng: RngState, p: Pitcher, role: 'starter' | 'reliever' | 'closer', teamPct: number, teamWins: number): PitchingLine {
  const c = STATS.pitcher;
  const era = pitcherEra(rng, p);
  if (role === 'starter') {
    const gs = clamp(round(c.startsMean + nextNormal(rng, 0, c.startsSd)), c.startsMin, c.startsMax);
    const ip = gs * (c.ipPerStartBase + (p.abilities.stamina / 100) * c.ipPerStartStamina);
    const decisions = round(gs * c.decisionRate);
    const pw = clamp(0.5 + (c.eraBase - era) * c.winPerEraDiff + (teamPct - 0.5) * c.winPerTeamPct, 0.1, 0.9);
    const wins = clamp(round(decisions * pw + nextNormal(rng, 0, c.winNoiseSd)), 0, decisions);
    return { games: gs, gamesStarted: gs, ip: r1(ip), wins, losses: decisions - wins, saves: 0, holds: 0, era: Math.round(era * 100) / 100 };
  }
  const games = Math.max(10, round(c.relieverGames + nextNormal(rng, 0, c.relieverGamesSd)));
  const ip = games * (role === 'closer' ? c.closerIpPerGame : c.relieverIpPerGame);
  const wins = Math.max(0, round(nextNormal(rng, c.relieverDecisionMean, c.relieverDecisionSd)));
  const losses = Math.max(0, round(nextNormal(rng, c.relieverDecisionMean, c.relieverDecisionSd)));
  const saves = role === 'closer' ? clamp(round(teamWins * c.savesPerTeamWin + nextNormal(rng, 0, c.savesNoiseSd)), 0, games) : 0;
  const holds =
    role === 'closer'
      ? Math.max(0, round(nextNormal(rng, c.closerHoldMean, c.closerHoldSd)))
      : Math.max(0, round(nextNormal(rng, c.relieverHoldMean, c.relieverHoldSd)));
  return { games, gamesStarted: 0, ip: r1(ip), wins, losses, saves, holds, era: Math.round(era * 100) / 100 };
}

function leader<T>(items: readonly { id: string; v: T }[], better: (a: T, b: T) => boolean): string | null {
  let best: { id: string; v: T } | null = null;
  for (const it of items) if (!best || better(it.v, best.v)) best = it;
  return best ? best.id : null;
}

function buildAwards(
  teams: readonly Team[],
  rows: readonly StandingRow[],
  batting: Record<string, BattingLine>,
  pitching: Record<string, PitchingLine>,
  lg: LeagueId,
): LeagueAwards {
  const pct = new Map(rows.map((r) => [r.teamId, r.pct] as const));
  const bat: { id: string; line: BattingLine; mvp: number }[] = [];
  const pit: { id: string; line: PitchingLine; mvp: number }[] = [];
  for (const t of teams) {
    if (t.league !== lg) continue;
    const bonus = ((pct.get(t.id) ?? 0.5) - 0.5) * STATS.mvpTeamBonus;
    for (const p of t.players) {
      const b = batting[p.id];
      if (b) bat.push({ id: p.id, line: b, mvp: (b.avg - 0.24) * 400 + b.hr * 0.8 + b.rbi * 0.25 + b.sb * 0.4 + bonus });
      const q = pitching[p.id];
      if (q) pit.push({ id: p.id, line: q, mvp: (STATS.pitcher.eraBase - q.era) * (q.ip / 10) + q.wins * 0.6 + q.saves * 0.5 + bonus });
    }
  }
  const qAb = SEASON.games * STATS.batter.qualifyPaPerGame;
  const qIp = SEASON.games * STATS.pitcher.qualifyIpPerGame;
  const qual = bat.filter((x) => x.line.ab >= qAb);
  const qualP = pit.filter((x) => x.line.ip >= qIp);
  const hi = (a: number, b: number): boolean => a > b;
  const all = [...bat.map((x) => ({ id: x.id, v: x.mvp })), ...pit.map((x) => ({ id: x.id, v: x.mvp }))];
  return {
    mvp: leader(all, hi),
    battingAvg: leader(qual.map((x) => ({ id: x.id, v: x.line.avg })), hi),
    homeRuns: leader(bat.map((x) => ({ id: x.id, v: x.line.hr })), hi),
    rbi: leader(bat.map((x) => ({ id: x.id, v: x.line.rbi })), hi),
    steals: leader(bat.map((x) => ({ id: x.id, v: x.line.sb })), hi),
    wins: leader(pit.map((x) => ({ id: x.id, v: x.line.wins })), hi),
    era: leader(qualP.map((x) => ({ id: x.id, v: x.line.era })), (a, b) => a < b),
    saves: leader(pit.map((x) => ({ id: x.id, v: x.line.saves })), hi),
    holds: leader(pit.map((x) => ({ id: x.id, v: x.line.holds })), hi),
  };
}

/** シーズン（143試合）を進める。rng を消費する（呼び出し側で複製して使う） */
export function simulateSeason(teams: readonly Team[], year: number, rng: RngState): SeasonResult {
  const strengths = teams.map(teamStrength);
  const games = shuffle(rng, buildSchedule(teams));
  // 月順に並べ替え（月内の順序はシャッフルのまま）
  games.sort((a, b) => a.month - b.month);
  const wins = teams.map(() => 0);
  const losses = teams.map(() => 0);
  const ties = teams.map(() => 0);
  const monthly: StandingRow[][] = [];
  let cur = 0;
  for (const g of games) {
    while (cur < g.month) {
      monthly.push(standings(teams, wins, losses, ties));
      cur++;
    }
    // 引き分け（ペナントレースのみ。CS・日本シリーズは従来どおりなし）
    if (nextFloat(rng) < SEASON.tieRate) {
      ties[g.home]!++;
      ties[g.away]!++;
      continue;
    }
    const p = winProbability(strengths[g.home] as number, strengths[g.away] as number, SEASON.homeAdvantage);
    if (nextFloat(rng) < p) {
      wins[g.home]!++;
      losses[g.away]!++;
    } else {
      wins[g.away]!++;
      losses[g.home]!++;
    }
  }
  while (monthly.length < SEASON.months) monthly.push(standings(teams, wins, losses, ties));
  const final = monthly[monthly.length - 1] as StandingRow[];

  const { batting, pitching, farmBatting, farmPitching, absences } = generateTeamStats(teams, final.map((r) => r.pct), wins, rng);

  const strength: Record<string, number> = {};
  teams.forEach((t, i) => (strength[t.id] = strengths[i] as number));
  const awards = { east: buildAwards(teams, final, batting, pitching, 'east'), west: buildAwards(teams, final, batting, pitching, 'west') };
  return { year, monthly, final, batting, pitching, farmBatting, farmPitching, absences, awards, strength };
}

/** 一軍に登録された選手の登録日数を加算（FA権の取得判定も更新）。入力は変更しない */
export function applyServiceDays(teams: readonly Team[], result: SeasonResult): Team[] {
  return teams.map((t) => {
    const ft = selectFirstTeam(t);
    const days = new Map<string, number>();
    const full = SEASON.serviceDaysFull;
    for (const p of [...ft.lineup, ...ft.rotation, ...ft.bullpen, ...(ft.closer ? [ft.closer] : [])]) days.set(p.id, full);
    for (const p of ft.bench) days.set(p.id, Math.round(full * SEASON.serviceDaysBenchRatio));
    return {
      ...t,
      players: t.players.map((p) => {
        const d = days.get(p.id);
        if (!d || !(p.id in result.batting || p.id in result.pitching)) return p;
        const serviceDays = p.faRights.serviceDays + d;
        return { ...p, faRights: { serviceDays, acquired: serviceDays >= FA_RIGHTS.requiredDays } };
      }),
    };
  });
}

/** 全チームの一軍成績を生成する（pcts / wins はチーム順。シーズン進行と開始時の前年成績で共用） */
export function generateTeamStats(
  teams: readonly Team[],
  pcts: readonly number[],
  wins: readonly number[],
  rng: RngState,
): {
  batting: Record<string, BattingLine>;
  pitching: Record<string, PitchingLine>;
  farmBatting: Record<string, BattingLine>;
  farmPitching: Record<string, PitchingLine>;
  absences: Record<string, Absence>;
} {
  const batting: Record<string, BattingLine> = {};
  const pitching: Record<string, PitchingLine> = {};
  const farmBatting: Record<string, BattingLine> = {};
  const farmPitching: Record<string, PitchingLine> = {};
  const absences: Record<string, Absence> = {};
  teams.forEach((t, i) => {
    const ft = selectFirstTeam(t);
    const pct = pcts[i] as number;
    const w = wins[i] as number;
    for (const b of ft.lineup) batting[b.id] = batterLine(rng, b, true);
    for (const b of ft.bench) batting[b.id] = batterLine(rng, b, false);
    for (const p of ft.rotation) pitching[p.id] = pitcherLine(rng, p, 'starter', pct, w);
    for (const p of ft.bullpen) pitching[p.id] = pitcherLine(rng, p, 'reliever', pct, w);
    if (ft.closer) pitching[ft.closer.id] = pitcherLine(rng, ft.closer, 'closer', pct, w);
    // 二軍成績：一軍の出場がない／少ない選手（育成を含む）。総合力ベース＋ランダムで、一軍用の生成値を縮小する
    const f = STATS.farm;
    const farmBatters: Batter[] = [];
    const farmStarters: Pitcher[] = [];
    const farmRelievers: Pitcher[] = [];
    for (const p of t.players) {
      // 一軍に入らない選手の一部は前年の出場なし（故障・育成で出場機会なし）：二軍成績も付けず、理由を残す
      if (!(p.id in batting) && !(p.id in pitching)) {
        const u = nextFloat(rng);
        if (u < ABSENCE.injuryRate) {
          const part = INJURY_PARTS[nextInt(rng, 0, INJURY_PARTS.length - 1)] as string;
          absences[p.id] = { kind: 'injury', part, label: `${part}のけが` };
          continue;
        }
        if (p.squad === 'development' && u < ABSENCE.injuryRate + ABSENCE.developmentNoPlayRate) {
          absences[p.id] = { kind: 'development_noplay', label: '出場無し' };
          continue;
        }
      }
      if (p.kind === 'batter') {
        if ((batting[p.id]?.ab ?? 0) < f.minAb) farmBatters.push(p);
      } else if ((pitching[p.id]?.ip ?? 0) < f.minIp) {
        (p.pitcherRole === 'starter' ? farmStarters : farmRelievers).push(p);
      }
    }
    // 出場量は二軍内の序列（総合力、育成は割引）で決まる：上位ほど多く、下位は少ない
    const rankOf = (list: Player[]): Player[] => {
      const key = (p: Player): number => calcOverall(p) - (p.squad === 'development' ? f.developmentPenalty : 0);
      return list.slice().sort((a, b) => key(b) - key(a) || (a.id < b.id ? -1 : 1));
    };
    const ratioAt = (p: Player, rank: number, n: number, regulars: number, reg: readonly [number, number], rest: readonly [number, number]): number => {
      let r: number;
      if (rank < regulars) r = reg[0] + nextFloat(rng) * (reg[1] - reg[0]);
      else {
        const t = (rank - regulars) / Math.max(1, n - regulars - 1);
        r = (rest[1] - (rest[1] - rest[0]) * t) * (1 - f.ratioNoise + nextFloat(rng) * 2 * f.ratioNoise);
      }
      if (p.squad === 'development') r *= f.developmentRatioMult;
      return clamp(r, f.ratioMin, reg[1]);
    };
    const bs = rankOf(farmBatters) as Batter[];
    bs.forEach((p, i) => {
      const ratio = ratioAt(p, i, bs.length, f.batterRegulars, f.batterRegularRatio, f.batterRestRatio);
      farmBatting[p.id] = scaleBatting(batterLine(rng, p, true), ratio);
    });
    const ss = rankOf(farmStarters) as Pitcher[];
    ss.forEach((p, i) => {
      const ratio = ratioAt(p, i, ss.length, f.starterRegulars, f.starterRegularRatio, f.starterRestRatio);
      farmPitching[p.id] = scalePitching(pitcherLine(rng, p, p.pitcherRole, 0.5, 71), ratio);
    });
    const rs = rankOf(farmRelievers) as Pitcher[];
    rs.forEach((p, i) => {
      const ratio = ratioAt(p, i, rs.length, f.relieverRegulars, f.relieverRegularRatio, f.relieverRestRatio);
      farmPitching[p.id] = scalePitching(pitcherLine(rng, p, p.pitcherRole, 0.5, 71), ratio);
    });
  });
  return { batting, pitching, farmBatting, farmPitching, absences };
}

/**
 * UI向け：選手の直近シーズン成績。first=一軍、farm=二軍（一軍出場がない／少ない選手のみ。UIで「二軍成績」と明記すること）。
 * 成績なし（開始前の新人など）は両方 null。
 */
export function getLastSeasonStats(state: { lastSeasonStats: SeasonStats }, playerId: string): PlayerSeasonStats {
  const s = state.lastSeasonStats;
  const line = (b: BattingLine | undefined, p: PitchingLine | undefined, level: 'first' | 'farm'): PlayerSeasonLine | null =>
    b ? { kind: 'batter', year: s.year, level, ...b } : p ? { kind: 'pitcher', year: s.year, level, ...p } : null;
  return { first: line(s.batting[playerId], s.pitching[playerId], 'first'), farm: line(s.farmBatting?.[playerId], s.farmPitching?.[playerId], 'farm') };
}
