/**
 * URLを貼ったときのカード画像（OGP・1200×630）を、タイトル画像から作る。
 * 中央：キャッチコピー〜ロゴの帯を高さいっぱいに。左右：濃紺の地に、帯の端をグラデーションで溶け込ませる。
 * 実行：npx tsx scripts/makeOgp.ts → public/ogp.jpg
 */
import sharp from 'sharp';

const SRC = 'design/title/title.png';
const OUT = 'public/ogp.jpg';
const W = 1200, H = 630;
/** タイトル画像（851×1848）から切り出す帯。上端は球場の内野を外し、下端は「はじめる」ボタンの手前。左端はユニフォームの切れ端を外す */
const TOP = 755, BOTTOM = 1435, LEFT = 45;
/** 地の色と、帯の左右を溶け込ませるグラデーションの幅 */
const BG = '#0a1428';
const FADE = 100;

const band = await sharp(SRC).extract({ left: LEFT, top: TOP, width: 851 - LEFT, height: BOTTOM - TOP }).toBuffer();
const center = await sharp(band).resize({ height: H }).toBuffer();
const cw = (await sharp(center).metadata()).width!;
const x0 = Math.round((W - cw) / 2);
const fade = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <linearGradient id="l" x1="0" x2="1"><stop offset="0" stop-color="${BG}" stop-opacity="1"/><stop offset="1" stop-color="${BG}" stop-opacity="0"/></linearGradient>
    <linearGradient id="r" x1="0" x2="1"><stop offset="0" stop-color="${BG}" stop-opacity="0"/><stop offset="1" stop-color="${BG}" stop-opacity="1"/></linearGradient>
  </defs>
  <rect x="${x0}" y="0" width="${FADE}" height="${H}" fill="url(#l)"/>
  <rect x="${x0 + cw - FADE}" y="0" width="${FADE}" height="${H}" fill="url(#r)"/>
</svg>`);
await sharp({ create: { width: W, height: H, channels: 3, background: BG } })
  .composite([{ input: center, left: x0, top: 0 }, { input: fade, left: 0, top: 0 }])
  .jpeg({ quality: 86, mozjpeg: true })
  .toFile(OUT);
console.log(`${OUT} ${W}x${H}（中央 ${cw}px）`);
