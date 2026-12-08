/**
 * 結果の共有リンク（Cloudflare Pages Functions 共通）。
 * 横画像（JPEG・1200×675）を R2 に保存し、/r/<id> で結果カード付きのページ、/i/<id> で画像を返す。
 */
import { GM_RANKS, type GmRankKey } from '../../src/ui/gmRank';

/** R2 の最小限の型（@cloudflare/workers-types を入れずに済ませる） */
export interface R2Object { body: ReadableStream; customMetadata?: Record<string, string> }
export interface R2Bucket {
  get(key: string): Promise<R2Object | null>;
  head(key: string): Promise<{ customMetadata?: Record<string, string> } | null>;
  put(key: string, value: ArrayBuffer, opts?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }): Promise<unknown>;
}
export interface Env { SHARE_BUCKET?: R2Bucket }
export interface Ctx { request: Request; env: Env; params: Record<string, string | string[]> }

export const IMG_W = 1200;
export const IMG_H = 675;
/** 受け付ける画像の大きさの上限（バイト） */
export const MAX_BYTES = 800 * 1024;
export const ID_RE = /^[A-Za-z0-9]{12}$/;
export const SITE_TITLE = 'オフで勝て！';
export const SITE_DESC = '最下位球団のGMになって、5年以内に日本一を目指せ！ ドラフト・FA・戦力外。采配はせず、オフの判断だけで勝てるチームを作る野球ゲーム。';

export const imageKey = (id: string): string => `r/${id}.jpg`;

export function rankOf(key: string | undefined): { key: GmRankKey; grade: string; title: string; desc: string } | null {
  if (!key || !Object.prototype.hasOwnProperty.call(GM_RANKS, key)) return null;
  const r = GM_RANKS[key as GmRankKey];
  return { key: key as GmRankKey, grade: r.grade, title: r.title, desc: r.desc };
}

export function newId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

/** JPEG の幅・高さ（SOF マーカーから読む）。JPEG でなければ null */
export function jpegSize(buf: Uint8Array): { w: number; h: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const m = buf[i + 1]!;
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    const len = (buf[i + 2]! << 8) | buf[i + 3]!;
    if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) {
      return { h: (buf[i + 5]! << 8) | buf[i + 6]!, w: (buf[i + 7]! << 8) | buf[i + 8]! };
    }
    i += 2 + len;
  }
  return null;
}

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
