/** 結果カード画像（縦長 1080×1350）を Canvas API だけで描く。外部ライブラリなし */
import { OWNER } from '../data/balance';
import { LEAGUE_NAMES } from '../data/names';
import type { GameState, SeasonReach } from '../sim/types';
import type { YearResult } from '../sim/year';
import { gmRank } from './gmRank';
import { findPlayer, fmtAvg, playerLabel } from './format';

const W = 1080;
const H = 1350;
const REACH: Record<SeasonReach, string> = { missedPostseason: '圏外', csFirst: 'CS1次', csFinal: 'CS決勝', japanSeries: '日本S', champion: '日本一' };
const FONT = (px: number, bold = false) => `${bold ? 'bold ' : ''}${px}px "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif`;

export function renderResultCard(before: GameState, result: YearResult): Promise<Blob> {
  const st = result.state;
  const me = st.teams.find((t) => t.id === st.playerTeamId)!;
  const ev = result.evaluation;
  const cleared = st.owner.status === 'cleared';
  const title = cleared ? `${ev.year}年目で日本一！` : st.owner.status === 'fired' ? `${ev.year}年目に解任` : `${OWNER.maxYears}年で日本一に届かず`;
  const mvp = findPlayer(before.teams, result.season.awards[me.league].mvp) ?? findPlayer(st.teams, result.season.awards[me.league].mvp);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  // 背景
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, cleared ? '#8a6a00' : '#2a2f3a');
  g.addColorStop(1, '#14171c');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(255,255,255,0.08)';
  c.fillRect(40, 40, W - 80, H - 80);

  const text = (s: string, x: number, y: number, px: number, opts: { bold?: boolean; color?: string; align?: CanvasTextAlign } = {}) => {
    c.font = FONT(px, opts.bold);
    c.fillStyle = opts.color ?? '#ffffff';
    c.textAlign = opts.align ?? 'left';
    c.fillText(s, x, y);
  };

  const gm = gmRank(st.owner);
  text('最下位球団を、日本一へ。', W / 2, 100, 32, { color: '#d8dce6', align: 'center' });
  text('GMランク', W / 2, 160, 34, { color: '#d8dce6', align: 'center' });
  text(gm.grade, W / 2, 300, 170, { bold: true, align: 'center', color: gm.color });
  text(gm.title, W / 2, 365, 54, { bold: true, align: 'center' });
  text(title, W / 2, 440, 60, { bold: true, align: 'center', color: cleared ? '#ffe27a' : '#ffb4ab' });
  text(`${me.name}（架空）／ ${LEAGUE_NAMES[me.league]}`, W / 2, 495, 34, { align: 'center' });
  text(`MVP：${mvp ? playerLabel(mvp) : 'なし'}`, W / 2, 550, 36, { bold: true, align: 'center', color: '#ffe27a' });

  // 年表
  let y = 610;
  text('年表', 80, y, 38, { bold: true });
  y += 20;
  c.fillStyle = 'rgba(255,255,255,0.3)';
  c.fillRect(80, y, W - 160, 2);
  const cols = [80, 250, 400, 650, 1000];
  y += 50;
  text('年目', cols[0] as number, y, 30, { color: '#aab0bf' });
  text('順位', cols[1] as number, y, 30, { color: '#aab0bf' });
  text('勝-敗-分', cols[2] as number, y, 30, { color: '#aab0bf' });
  text('到達', cols[3] as number, y, 30, { color: '#aab0bf' });
  text('目標', cols[4] as number, y, 30, { color: '#aab0bf', align: 'right' });
  for (const h of st.owner.history) {
    y += 46;
    text(`${h.year}`, cols[0] as number, y, 36);
    text(`${h.rank}位`, cols[1] as number, y, 36);
    text(`${h.wins}-${h.losses}${h.ties > 0 ? `-${h.ties}` : ''}`, cols[2] as number, y, 36);
    text(REACH[h.reached], cols[3] as number, y, 36, { bold: h.reached === 'champion', color: h.reached === 'champion' ? '#ffe27a' : '#ffffff' });
    text(h.achieved ? '達成' : '未達', cols[4] as number, y, 36, { align: 'right', color: h.achieved ? '#9be7a1' : '#ffb4ab' });
  }

  // 日本一シーズンの主な選手
  if (cleared) {
    y += 80;
    text('優勝シーズンの主な成績', 80, y, 38, { bold: true });
    y += 20;
    c.fillStyle = 'rgba(255,255,255,0.3)';
    c.fillRect(80, y, W - 160, 2);
    const bats = me.players
      .filter((p) => p.kind === 'batter' && result.season.batting[p.id])
      .sort((a, b) => result.season.batting[b.id]!.ab - result.season.batting[a.id]!.ab)
      .slice(0, 4);
    const pits = me.players
      .filter((p) => p.kind === 'pitcher' && result.season.pitching[p.id])
      .sort((a, b) => result.season.pitching[b.id]!.ip - result.season.pitching[a.id]!.ip)
      .slice(0, 4);
    for (const p of bats) {
      y += 52;
      const b = result.season.batting[p.id]!;
      text(playerLabel(p), 80, y, 34);
      text(`打率${fmtAvg(b.avg)}  ${b.hr}本  ${b.rbi}打点  ${b.sb}盗`, 1000, y, 34, { align: 'right' });
    }
    for (const p of pits) {
      y += 52;
      const q = result.season.pitching[p.id]!;
      text(playerLabel(p), 80, y, 34);
      text(`${q.wins}勝${q.losses}敗${q.saves > 0 ? ` ${q.saves}S` : ''}${q.holds > 0 ? ` ${q.holds}H` : ''}  防${q.era.toFixed(2)}`, 1000, y, 34, { align: 'right' });
    }
  }

  text('#ゼロから日本一', W / 2, H - 80, 40, { bold: true, align: 'center', color: '#d8dce6' });

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
}
