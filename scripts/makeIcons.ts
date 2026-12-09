/**
 * ホーム画面のアイコン（apple-touch-icon・PWA）とブラウザのタブのアイコン（favicon）を、タイトル画像のロゴから作る。
 * ホーム画面：ロゴ「オフで勝て！」を「オフで／勝て！」の2段に組み、濃紺のグラデーションに置く（実寸60pxでも読めるように）。
 *   ロゴは斜体なので、2段の切れ目は斜めの線で切る。輪郭は OS が角丸・丸に切るので枠は付けない。
 * タブ：小さい（16〜32px）ので「オフ」だけを大きく。
 * 実行：npx tsx scripts/makeIcons.ts → public/icons/*.png, public/favicon.png（元：design/icon-master.png）
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const SRC = 'design/title/title.png';
const S = 1024;
/** タイトル画像（851×1848）でのロゴの2段（赤い筆の帯ごと） */
const ROW1 = { left: 135, top: 1272, width: 350, height: 140 }; // オフで
const ROW2 = { left: 436, top: 1272, width: 340, height: 140 }; // 勝て！
/** 2段の切れ目（タイトル画像の座標。上の点と下の点を結ぶ斜めの線）。各段の切り出し範囲はこの線をまたぐように広く取る */
const CUT = { x1: 480, y1: 1262, x2: 438, y2: 1432 };
/** 各段の横幅（アイコンの幅に対する割合）、段の間（負＝少し重ねる）、左右へのずらし（階段状） */
const ROW_W = 0.84, ROW_GAP = -0.02, SHIFT = 0.03;
/** 各段の左右の端をぼかす幅（段の横幅に対する割合） */
const EDGE = 0.06;
/** 斜めの切れ目の縁のぼかし（タイトル画像の px。アイコンでは約3〜4px） */
const CUT_BLUR = 1.5;
/** タブのアイコン用：ロゴの「オフ」の部分 */
const FAV_OF = { left: 163, top: 1294, width: 222, height: 100 };

/** 切れ目の線の x（タイトル画像の y における） */
const cutX = (y: number) => CUT.x1 + ((CUT.x2 - CUT.x1) * (y - CUT.y1)) / (CUT.y2 - CUT.y1);

/** 1段を切り出し、切れ目の側を斜めに落とし、もう一方の端をぼかして、幅 w に縮める */
async function row(r: { left: number; top: number; width: number; height: number }, keep: 'left' | 'right'): Promise<Buffer> {
  const { left, top, width: w, height: h } = r;
  const xt = cutX(top) - left, xb = cutX(top + h) - left; // 切れ目（この段の座標）
  const poly = keep === 'left' ? `0,0 ${xt},0 ${xb},${h} 0,${h}` : `${xt},0 ${w},0 ${w},${h} ${xb},${h}`;
  const e = EDGE * 100;
  const fade = keep === 'left'
    ? `<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="${e}%" stop-color="#fff"/><stop offset="1" stop-color="#fff"/>`
    : `<stop offset="0" stop-color="#fff"/><stop offset="${100 - e}%" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>`;
  const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" x2="1">${fade}</linearGradient>
    <linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.15" stop-color="#fff"/><stop offset="0.85" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <mask id="m"><rect width="100%" height="100%" fill="url(#v)"/></mask>
    <filter id="b" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="${CUT_BLUR}"/></filter></defs>
    <g mask="url(#m)"><polygon points="${poly}" fill="url(#g)" filter="url(#b)"/></g></svg>`;
  const cut = await sharp(SRC).extract(r).ensureAlpha().composite([{ input: Buffer.from(mask), blend: 'dest-in' }]).png().toBuffer();
  return sharp(cut).resize({ width: Math.round(S * ROW_W * (w / ROW1.width)) }).png().toBuffer();
}

const bg = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><defs><radialGradient id="r" cx="50%" cy="35%" r="75%"><stop offset="0" stop-color="#1d3a86"/><stop offset="0.55" stop-color="#0b1736"/><stop offset="1" stop-color="#050a1c"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#r)"/></svg>`)).png().toBuffer();
const r1 = await row(ROW1, 'left'), r2 = await row(ROW2, 'right');
const m1 = await sharp(r1).metadata(), m2 = await sharp(r2).metadata();
const gap = Math.round(S * ROW_GAP);
const totalH = m1.height! + m2.height! + gap;
const top = Math.round((S - totalH) / 2);
const master = await sharp(bg)
  .composite([
    { input: r1, left: Math.round((S - m1.width!) / 2 - S * SHIFT), top },
    { input: r2, left: Math.round((S - m2.width!) / 2 + S * SHIFT), top: top + m1.height! + gap },
  ])
  .png()
  .toBuffer();
mkdirSync('public/icons', { recursive: true });
await sharp(master).toFile('design/icon-master.png');
for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]] as const) {
  await sharp(master).resize(size, size).png().toFile(`public/icons/${name}`);
}

// タブのアイコン：「オフ」だけを角丸の濃紺に
const FAV = 256;
const of = await sharp(SRC).extract(FAV_OF).resize({ width: Math.round(FAV * 0.96) }).toBuffer();
const ofh = (await sharp(of).metadata()).height!;
const round = (fill: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${FAV}" height="${FAV}"><rect width="100%" height="100%" rx="${FAV * 0.12}" fill="${fill}"/></svg>`);
const fav = await sharp({ create: { width: FAV, height: FAV, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: round('#0b1736'), left: 0, top: 0 }, { input: of, left: Math.round(FAV * 0.02), top: Math.round((FAV - ofh) / 2) }])
  .png()
  .toBuffer();
const favRounded = await sharp(fav).composite([{ input: round('#fff'), blend: 'dest-in' }]).png().toBuffer();
await sharp(favRounded).resize(64, 64).png().toFile('public/favicon.png');
console.log('icons done');
