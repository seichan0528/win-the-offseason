/**
 * 画像を軽量な WebP に変換して public/ に出力する。
 * 元画像は design/ に置く（大きいままでよい）。画像を差し替えたら `npm run images` を実行。
 *   design/title/title.png         → public/title/title.webp（幅851）
 *   design/bg/office.png           → public/bg/office.webp（幅852）
 *   design/share/share-bg-portrait.png / share-bg-landscape.png → public/share/*.jpg（シェア画像の背景）
 *   design/logos-original/team-N.png → public/logos/team-N.webp（256×256、背景透過）
 */
import sharp from 'sharp';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const jobs: { src: string; out: string; width: number; height?: number; cover?: boolean }[] = [
  { src: 'design/title/title.png', out: 'public/title/title.webp', width: 851 },
  { src: 'design/bg/office.png', out: 'public/bg/office.webp', width: 852 },
  // ペナントレース画面の背景（横長のまま。縦画面では CSS の cover で中央を切り抜いて使う）
  { src: 'design/bg/stadium.png', out: 'public/bg/stadium.webp', width: 1672 },
  // シェア画像の背景（縦：保存用 1080×1350、横：X 投稿用 1200×675）。縦横比が違う分は中央で切り抜く
  { src: 'design/share/share-bg-portrait.png', out: 'public/share/share-bg-portrait.jpg', width: 1080, height: 1350, cover: true },
  { src: 'design/share/share-bg-landscape.png', out: 'public/share/share-bg-landscape.jpg', width: 1200, height: 675, cover: true },
  // 暗いテーマ（E・F・G）専用の背景
  { src: 'design/share/share-bg-dark-portrait.png', out: 'public/share/share-bg-dark-portrait.jpg', width: 1080, height: 1350, cover: true },
  { src: 'design/share/share-bg-dark-landscape.png', out: 'public/share/share-bg-dark-landscape.jpg', width: 1200, height: 675, cover: true },
];
// GMランクの紋章（design/rank/SSS.png 〜 G.png → public/rank/*.webp、512×512、背景透過）
const rankDir = join(root, 'design/rank');
if (existsSync(rankDir)) {
  for (const f of readdirSync(rankDir)) {
    const m = /^([A-Z]+)\.png$/.exec(f);
    if (m) jobs.push({ src: `design/rank/${f}`, out: `public/rank/${m[1]}.webp`, width: 512, height: 512 });
  }
}
const logoDir = join(root, 'design/logos-original');
if (existsSync(logoDir)) {
  for (const f of readdirSync(logoDir)) {
    const m = /^(team-\d+)\.png$/.exec(f);
    if (m) jobs.push({ src: `design/logos-original/${f}`, out: `public/logos/${m[1]}.webp`, width: 256, height: 256 });
  }
}


// ---- シェア画像の部品（design/share/parts-map.json の対応表どおり） ----
// 透過部品は透明な余白を切り取り（trim）、長辺を最大幅に縮めて WebP に。背景は cover で JPEG に。
const mapPath = join(root, 'design/share/parts-map.json');
if (existsSync(mapPath)) {
  const map = JSON.parse(readFileSync(mapPath, 'utf-8')) as Record<string, Record<string, string>>;
  const maxW: Record<string, number> = { headlines: 1400, titles: 1200, teams: 900, decor: 1200 };
  mkdirSync(join(root, 'public/share/parts'), { recursive: true });
  for (const [group, entries] of Object.entries(map)) {
    if (group.startsWith('_')) continue;
    for (const [srcName, outName] of Object.entries(entries)) {
      const src = join(root, 'design/share/parts-src', srcName);
      if (!existsSync(src)) { console.log(`スキップ（部品なし）: ${srcName}`); continue; }
      if (group === 'backgrounds') {
        const portrait = outName.endsWith('portrait');
        const out = join(root, 'public/share', `${outName}.jpg`);
        await sharp(src).resize(portrait ? 1080 : 1200, portrait ? 1350 : 675, { fit: 'cover' }).jpeg({ quality: 88 }).toFile(out);
        console.log(`public/share/${outName}.jpg  ${(statSync(out).size / 1024).toFixed(0)}KB`);
      } else {
        const out = join(root, 'public/share/parts', `${outName}.webp`);
        const trimmed = await sharp(src).trim({ threshold: 1 }).toBuffer();
        await sharp(trimmed).resize({ width: maxW[group] ?? 1200, withoutEnlargement: true }).webp({ quality: 86, alphaQuality: 95 }).toFile(out);
        const m = await sharp(out).metadata();
        console.log(`public/share/parts/${outName}.webp  ${m.width}x${m.height}  ${(statSync(out).size / 1024).toFixed(0)}KB`);
      }
    }
  }
}

for (const j of jobs) {
  const src = join(root, j.src);
  if (!existsSync(src)) { console.log(`スキップ（元画像なし）: ${j.src}`); continue; }
  const out = join(root, j.out);
  mkdirSync(join(out, '..'), { recursive: true });
  const img = sharp(src).resize(j.width, j.height, { fit: j.cover ? 'cover' : 'inside' });
  // シェア背景は Canvas に描いて PNG に書き出すため、どの環境でも読める JPEG にする
  await (j.out.endsWith('.jpg') ? img.jpeg({ quality: 88 }) : img.webp({ quality: 82, alphaQuality: 90 })).toFile(out);
  console.log(`${j.out}  ${(statSync(out).size / 1024).toFixed(0)}KB  （元 ${(statSync(src).size / 1024).toFixed(0)}KB）`);
}
