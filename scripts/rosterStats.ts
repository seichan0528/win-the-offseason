/**
 * 開始時の陣容統計：ランク別人数・平均年俸・年俸総額（他球団 / 自球団）。npm run roster -- [N]
 * 例：tsx scripts/rosterStats.ts 60  （シード bal-all-0..N-1、球団は i%12）
 */
import { applyOverrides } from './overrides';
import { RANK_THRESHOLDS } from '../src/data/balance';
import { calcOverall } from '../src/sim/player';
import { teamStrength } from '../src/sim/season';
import { generateLeague, startGame } from '../src/sim/team';
import type { Player } from '../src/sim/types';

applyOverrides();
const n = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 60);
const rankOf = (p: Player): string => RANK_THRESHOLDS.find((r) => calcOverall(p) >= r.min)!.rank;
const ranks = RANK_THRESHOLDS.map((r) => r.rank as string);
type Acc = { cnt: Record<string, number>; sal: Record<string, number>; payroll: number; teams: number; str: number; reg: number; baIdx: number[] };
const mk = (): Acc => ({ cnt: {}, sal: {}, payroll: 0, teams: 0, str: 0, reg: 0, baIdx: [] });
const accs = { other: mk(), mine: mk() };
for (let i = 0; i < n; i++) {
  const league = generateLeague(`bal-all-${i}`);
  const team = league.teams[i % 12]!.id;
  const s = startGame(league, team);
  for (const t of s.teams) {
    const a = t.id === s.playerTeamId ? accs.mine : accs.other;
    a.teams++;
    a.payroll += t.players.reduce((x, p) => x + p.contract.salary, 0);
    a.str += teamStrength(t);
    a.reg += t.players.filter((p) => p.squad === 'regular').length;
    for (const p of t.players.filter((p) => p.squad === 'regular')) {
      const r = rankOf(p);
      a.cnt[r] = (a.cnt[r] ?? 0) + 1;
      a.sal[r] = (a.sal[r] ?? 0) + p.contract.salary;
    }
  }
}
for (const [k, a] of Object.entries(accs)) {
  console.log(`■ ${k === 'mine' ? '自球団' : '他球団'}（${a.teams}球団）支配下平均${(a.reg / a.teams).toFixed(1)}人　戦力${(a.str / a.teams).toFixed(1)}　年俸総額${(a.payroll / a.teams / 10000).toFixed(1)}億`);
  console.log('  ランク: ' + ranks.map((r) => `${r}:${((a.cnt[r] ?? 0) / a.teams).toFixed(1)}人/${a.cnt[r] ? Math.round(a.sal[r]! / a.cnt[r]!) : '-'}万`).join('  '));
  const b = ranks.slice(0, 3).reduce((x, r) => x + (a.cnt[r] ?? 0), 0) / a.teams;
  const sa = ranks.slice(0, 2).reduce((x, r) => x + (a.cnt[r] ?? 0), 0) / a.teams;
  console.log(`  B以上 ${b.toFixed(1)}人 / A以上 ${sa.toFixed(1)}人`);
}
