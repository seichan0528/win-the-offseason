/**
 * 画像を軽量な WebP に変換して public/ に出力する。
 * 元画像は design/ に置く（大きいままでよい）。画像を差し替えたら `npm run images` を実行。
 *   design/title/title.png         → public/title/title.webp（幅851）
 *   design/bg/office.png           → public/bg/office.webp（幅852）
 *   design/logos-original/team-N.png → public/logos/team-N.webp（256×256、背景透過）
 */
import sharp from 'sharp';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const jobs: { src: string; out: string; width: number; height?: number }[] = [
  { src: 'design/title/title.png', out: 'public/title/title.webp', width: 851 },
  { src: 'design/bg/office.png', out: 'public/bg/office.webp', width: 852 },
];
const logoDir = join(root, 'design/logos-original');
if (existsSync(logoDir)) {
  for (const f of readdirSync(logoDir)) {
    const m = /^(team-\d+)\.png$/.exec(f);
    if (m) jobs.push({ src: `design/logos-original/${f}`, out: `public/logos/${m[1]}.webp`, width: 256, height: 256 });
  }
}

for (const j of jobs) {
  const src = join(root, j.src);
  if (!existsSync(src)) { console.log(`スキップ（元画像なし）: ${j.src}`); continue; }
  const out = join(root, j.out);
  mkdirSync(join(out, '..'), { recursive: true });
  await sharp(src).resize(j.width, j.height, { fit: 'inside' }).webp({ quality: 82, alphaQuality: 90 }).toFile(out);
  console.log(`${j.out}  ${(statSync(out).size / 1024).toFixed(0)}KB  （元 ${(statSync(src).size / 1024).toFixed(0)}KB）`);
}
