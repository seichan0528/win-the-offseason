/**
 * バランス計測：難易度 × GM戦略（ランダム / 育成重視 / 補強重視 / おまかせ）で最大10シーズン回し、
 * 日本一（クリア）・解任・期限切れを集計する。シードは固定の連番（bal-<難易度>-<i>、球団は i % 12）。
 * 使い方: npm run balance [-- N] （N 既定 1000。--n=200 でも可）
 *   --strategy=random,development,reinforce,omakase   戦略を絞る（既定：すべて）
 *   --diff=weak,perennialLast,nearlyGone              難易度を絞る（既定：すべて）
 *   --quiet                                            詳細を省略し表のみ
 * 日本一でクリア、オーナー目標の連続未達で解任、10年で日本一なしなら期限切れ。
 * 注意：育成重視・補強重視ボットは真の潜在値を見ている（スカウト未実装のため）。scripts/gmBots.ts 参照。
 */
import * as BALANCE from '../src/data/balance';
import { OWNER } from '../src/data/balance';
import { generateLeague, startGame } from '../src/sim/team';
import { teamStrength } from '../src/sim/season';
import { playYear } from '../src/sim/year';
import { runAutoDraft } from '../src/sim/draftFlow';
import { openFaMarket } from '../src/sim/fa';
import { advanceToRelease, finishFaPhase, finishOffseason, finishRelease, finishRelease2 } from '../src/sim/offseasonFlow';
import type { GameState } from '../src/sim/types';
import { botOffseason, botStartingFlow, createBotRng, STRATEGY_LABEL, type StrategyId } from './gmBots';

type Difficulty = 'all';
const ALL_DIFFS: Difficulty[] = ['all'];
const ALL_STRATS: StrategyId[] = ['random', 'development', 'reinforce', 'omakase'];
const LABEL: Record<Difficulty, string> = { all: '単一設定' };
const YEARS = OWNER.maxYears;

function parseN(): number {
  for (const a of process.argv.slice(2)) {
    const m = /^(?:--n=)?(\d+)$/.exec(a);
    if (m) return Number(m[1]);
  }
  return 1000;
}
function parseList<T extends string>(key: string, all: T[]): T[] {
  const a = process.argv.slice(2).find((x) => x.startsWith(`--${key}=`));
  if (!a) return all;
  const names = a.slice(key.length + 3).split(',');
  return all.filter((x) => names.includes(x));
}

interface Stats {
  cleared: number;
  fired: number;
  timeUp: number;
  pennantRuns: number;
  clearYears: number[];
  firedYears: number[];
  rankSum: number[];
  alive: number[];
  winsSum: number[];
  achieved: number[];
  fireAt: number[];
  aFirst: number[];
  myStr: number[];
  rivalStr: number[];
  payroll: number[];
  budget: number[];
}

function runOne(d: Difficulty, strat: StrategyId, i: number, st: Stats): void {
  const league = generateLeague(`bal-${d}-${i}`);
  const team = league.teams[i % league.teams.length]!.id;
  const botRng = createBotRng(`bot-${strat}-${d}-${i}`);
  // 開始時ドラフト：おまかせはシステム自動、ボットは各戦略の方針で指名
  const s0 = startGame(league, team);
  let s: GameState;
  if (strat === 'omakase') {
    const rel = finishRelease(advanceToRelease(s0).state, { autoPlayerTeam: true }).state;
    const drafted = runAutoDraft(rel).state;
    s = finishOffseason(finishFaPhase(openFaMarket(finishRelease2(drafted, { autoPlayerTeam: true }).state, { autoPlayerTeam: true }), { autoPlayerTeam: true }).state, { autoPlayerTeam: true }).state;
  } else {
    s = botStartingFlow(strat, s0, botRng);
  }
  let pennant = false;
  let aSeen = false;
  for (let y = 1; y <= YEARS; y++) {
    const r = playYear(s, strat === 'omakase' ? { autoPlayerTeam: true } : { autoPlayerTeam: false });
    s = r.state;
    st.rankSum[y - 1]! += r.evaluation.rank;
    st.alive[y - 1]!++;
    st.winsSum[y - 1]! += r.evaluation.wins;
    {
      const mine = s.teams.find((t) => t.id === s.playerTeamId)!;
      const others = s.teams.filter((t) => t.id !== s.playerTeamId).map(teamStrength);
      st.myStr[y - 1]! += teamStrength(mine);
      st.rivalStr[y - 1]! += others.reduce((a, b) => a + b, 0) / others.length;
      st.payroll[y - 1]! += mine.players.reduce((a, p) => a + p.contract.salary, 0);
      st.budget[y - 1]! += mine.budget;
    }
    if (r.evaluation.achieved) st.achieved[y - 1]!++;
    if (r.evaluation.rank === 1) pennant = true;
    if (!aSeen && r.evaluation.rank <= 3) {
      aSeen = true;
      st.aFirst[y - 1]!++;
    }
    const status = s.owner.status;
    if (status === 'cleared') {
      st.cleared++;
      st.clearYears.push(y);
      break;
    }
    if (status === 'fired') {
      st.fired++;
      st.fireAt[y - 1]!++;
      st.firedYears.push(y);
      break;
    }
    if (status === 'timeUp') {
      st.timeUp++;
      break;
    }
    if (strat !== 'omakase') s = botOffseason(strat, s, r.season, botRng);
  }
  if (!aSeen) st.aFirst[YEARS]!++;
  if (pennant) st.pennantRuns++;
}

/**
 * 探索用の一時上書き：--set=OWNER.improvement.winsGain=8,FA.ai.maxBids=4（値はJSON）。ファイルは書き換えない。
 * 実行時にだけ定数オブジェクトを書き換える（sim は定数を import して参照するので反映される）。
 */
function applyOverrides(): void {
  const a = process.argv.slice(2).find((x) => x.startsWith('--set='));
  if (!a) return;
  for (const kv of a.slice(6).split(';')) {
    const i = kv.indexOf('=');
    const path = kv.slice(0, i).split('.');
    const val = JSON.parse(kv.slice(i + 1)) as unknown;
    let o = BALANCE as unknown as Record<string, unknown>;
    for (const k of path.slice(0, -1)) o = o[k] as Record<string, unknown>;
    o[path[path.length - 1]!] = val;
    console.log(`[override] ${kv}`);
  }
}
applyOverrides();

const n = parseN();
const diffs = parseList('diff', ALL_DIFFS);
const strats = parseList('strategy', ALL_STRATS);
const quiet = process.argv.includes('--quiet');
console.log(`バランス計測：各 難易度×戦略 ${n} 回 × 最大${YEARS}シーズン（シード bal-<難易度>-0..${n - 1}、球団は i%12）`);
console.log('終了条件：日本一=クリア / 目標未達が連続して解任 / 10年で日本一なし=期限切れ\n');

const t0 = Date.now();
const avg = (xs: number[]): string => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : '-');
const pct = (v: number): string => ((v / n) * 100).toFixed(1) + '%';
const table: string[] = [];
for (const d of diffs) {
  for (const strat of strats) {
    const st: Stats = {
      cleared: 0,
      fired: 0,
      timeUp: 0,
      pennantRuns: 0,
      clearYears: [],
      firedYears: [],
      rankSum: new Array<number>(YEARS).fill(0),
      alive: new Array<number>(YEARS).fill(0),
      winsSum: new Array<number>(YEARS).fill(0),
      achieved: new Array<number>(YEARS).fill(0),
      fireAt: new Array<number>(YEARS).fill(0),
      aFirst: new Array<number>(YEARS + 1).fill(0),
      myStr: new Array<number>(YEARS).fill(0),
      rivalStr: new Array<number>(YEARS).fill(0),
      payroll: new Array<number>(YEARS).fill(0),
      budget: new Array<number>(YEARS).fill(0),
    };
    for (let i = 0; i < n; i++) runOne(d, strat, i, st);
    if (!quiet) {
      console.log(`■ ${LABEL[d]} (${d}) × ${STRATEGY_LABEL[strat]}`);
      console.log(`  日本一率（クリア）: ${pct(st.cleared)}　平均達成年数: ${avg(st.clearYears)} 年`);
      console.log(`  解任率: ${pct(st.fired)}　平均解任年: ${avg(st.firedYears)} 年`);
      console.log(`  期限切れ率: ${pct(st.timeUp)}`);
      console.log(`  リーグ優勝を経験した率: ${pct(st.pennantRuns)}`);
      console.log(
        `  リーグ内平均順位(1〜6)（その年まで継続した回のみ）: ${st.rankSum.map((v, k) => (st.alive[k] ? (v / st.alive[k]!).toFixed(2) : '-')).join(' ')}`,
      );
      console.log(`  各年の継続数: ${st.alive.join(' ')}`);
      console.log(`  各年の平均勝利数: ${st.winsSum.map((v, k) => (st.alive[k] ? (v / st.alive[k]!).toFixed(1) : '-')).join(' ')}`);
      console.log(`  各年の目標達成率: ${st.achieved.map((v, k) => (st.alive[k] ? ((v / st.alive[k]!) * 100).toFixed(0) + '%' : '-')).join(' ')}`);
      const per = (a: number[], f = 1, d = 1): string => a.map((v, k) => (st.alive[k] ? (v / st.alive[k]! / f).toFixed(d) : '-')).join(' ');
      console.log(`  シーズン後の自球団戦力: ${per(st.myStr)}`);
      console.log(`  シーズン後の他球団平均戦力: ${per(st.rivalStr)}`);
      console.log(`  シーズン後の年俸総額(億): ${per(st.payroll, 10000)}　予算(億): ${per(st.budget, 10000)}`);
      const cum: string[] = [];
      const ch = new Array<number>(YEARS).fill(0);
      for (const y of st.clearYears) ch[y - 1]!++;
      console.log(`  初日本一の年別分布(%): ${ch.map((v) => ((v / n) * 100).toFixed(1)).join(' ')}`);
      console.log(`  Aクラス初到達の年別分布(%)（最後=未到達）: ${st.aFirst.map((v) => ((v / n) * 100).toFixed(1)).join(' ')}　平均到達年: ${avg(st.aFirst.slice(0, YEARS).flatMap((v, k) => new Array<number>(v).fill(k + 1)))}`);
      void cum;
      console.log(`  各年の解任数: ${st.fireAt.join(' ')}\n`);
    }
    table.push(
      `| ${LABEL[d]} | ${STRATEGY_LABEL[strat]} | ${pct(st.cleared)} | ${avg(st.clearYears)} | ${pct(st.fired)} | ${pct(st.timeUp)} | ${pct(st.pennantRuns)} | ${avg(st.firedYears)} |`,
    );
  }
}
console.log('| 難易度 | 戦略 | 日本一率 | 平均達成年数 | 解任率 | 期限切れ率 | 優勝経験率 | 平均解任年 |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const l of table) console.log(l);
console.log(`\n所要時間: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
