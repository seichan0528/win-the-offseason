/**
 * ホーム画面のアイコン（apple-touch-icon・PWA）とブラウザのタブのアイコン（favicon）を、タイトル画像から作る。
 * ホーム画面：キャッチコピー「勝つチームは／オフに／作られる。」を3行に組み直して大きく置く（実寸60pxでも読めるように）。
 *   文字は明るさで背景から抜き出し、濃紺のグラデーションに重ねる。輪郭は OS が角丸・丸に切るので枠は付けない。
 * タブ：小さい（16〜32px）ので「オフ」だけを大きく。
 * 実行：npx tsx scripts/makeIcons.ts → public/icons/*.png, public/favicon.png（元：design/icon-master.png）
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const SRC = 'design/title/title.png';
const S = 1024;
/** タイトル画像（851×1848）での各行の切り出し範囲 */
const ROWS = [
  { left: 205, top: 832, width: 460, height: 72 }, // 勝つチームは
  { left: 100, top: 905, width: 334, height: 94 }, // オフに
  { left: 438, top: 905, width: 342, height: 125 }, // 作られる。（下の光の線を含む）
];
/** 一番長い行（1行目）をアイコン幅のこの割合に（丸く切られても欠けない幅）。行の間（px、負＝少し詰める） */
const ROW_W = 0.88, GAP = -6;
/** 文字の抜き出し：RGBの最大値が KEY_LO 以下は透明、KEY_HI 以上は不透明 */
const KEY_LO = 70, KEY_HI = 140;
/** タブのアイコン用：ロゴの「オフ」の部分 */
const FAV_OF = { left: 163, top: 1294, width: 222, height: 100 };

const SCALE = (S * ROW_W) / ROWS[0]!.width;
/** 端をわずかにぼかすマスク */
const fade = (w: number, h: number) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs>
<linearGradient id="x" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.02" stop-color="#fff"/><stop offset="0.98" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<linearGradient id="y" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.08" stop-color="#fff"/><stop offset="0.92" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<mask id="m"><rect width="100%" height="100%" fill="url(#y)"/></mask></defs><rect width="100%" height="100%" fill="url(#x)" mask="url(#m)"/></svg>`);

/** 1行を切り出して拡大し、文字だけを抜き出す */
async function rowImage(r: (typeof ROWS)[number]): Promise<{ img: Buffer; w: number; h: number }> {
  const w = Math.round(r.width * SCALE), h = Math.round(r.height * SCALE);
  const { data, info } = await sharp(SRC).extract(r).resize(w, h).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const m = Math.max(data[i]!, data[i + 1]!, data[i + 2]!);
    data[i + 3] = Math.round(255 * Math.min(1, Math.max(0, (m - KEY_LO) / (KEY_HI - KEY_LO))));
  }
  const keyed = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  return { img: await sharp(keyed).composite([{ input: fade(w, h), blend: 'dest-in' }]).png().toBuffer(), w, h };
}

const bg = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><defs><radialGradient id="r" cx="50%" cy="35%" r="75%"><stop offset="0" stop-color="#1d3a86"/><stop offset="0.55" stop-color="#0b1736"/><stop offset="1" stop-color="#050a1c"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#r)"/></svg>`)).png().toBuffer();
const parts = [];
for (const r of ROWS) parts.push(await rowImage(r));
const total = parts.reduce((t, p) => t + p.h, 0) + GAP * (parts.length - 1);
let y = Math.round((S - total) / 2);
const master = await sharp(bg)
  .composite(parts.map((p) => { const c = { input: p.img, left: Math.round((S - p.w) / 2), top: y }; y += p.h + GAP; return c; }))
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
