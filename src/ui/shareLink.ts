/**
 * 結果の共有リンク（/r/<id>）。横の結果画像を JPEG にしてサーバー（Cloudflare Pages Functions + R2）へ送り、
 * X などに貼るとその人の結果画像がカードに出る URL をもらう。公開サイト以外（開発中・Artifact）や失敗時は null。
 */
import type { GameState } from '../sim/types';
import type { YearResult } from '../sim/year';
import { gmRankKey } from './gmRank';
import { prepareResultImages } from './shareCache';

/** サーバーに送る JPEG の画質 */
const JPEG_QUALITY = 0.86;
/** 共有ボタンを押してから送信を待つ上限（ms）。遅いときはリンクなしで共有する（スマホの共有シートは押してから数秒以内に開く必要がある） */
export const SHARE_LINK_TIMEOUT_MS = 2500;

const cache = new WeakMap<object, Promise<string | null>>();

async function toJpeg(png: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(png);
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', JPEG_QUALITY));
}

/** 共有リンクを作る（結果ごとに1回だけ送る）。siteUrl と同じサイトで動いているときだけ送る */
export function prepareShareLink(before: GameState, result: YearResult, siteUrl: string): Promise<string | null> {
  let p = cache.get(result);
  if (!p) {
    p = (async () => {
      try {
        if (typeof location === 'undefined' || new URL(siteUrl).origin !== location.origin) return null;
        const jpeg = await toJpeg(await prepareResultImages(before, result).wide);
        const res = await fetch(`/api/share?rank=${gmRankKey(result.state.owner)}`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: jpeg });
        if (!res.ok) return null;
        const j = (await res.json()) as { url?: string };
        return typeof j.url === 'string' ? j.url : null;
      } catch {
        return null;
      }
    })();
    cache.set(result, p);
  }
  return p;
}

/** 上限時間まで待って、共有リンク（なければ null）を返す */
export function shareLinkWithin(p: Promise<string | null>, ms = SHARE_LINK_TIMEOUT_MS): Promise<string | null> {
  return Promise.race([p, new Promise<null>((r) => window.setTimeout(() => r(null), ms))]);
}
