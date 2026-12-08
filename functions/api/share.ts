/** POST /api/share?rank=<GmRankKey>  本文：横の結果画像（image/jpeg・1200×675）→ { id, url } */
import { IMG_H, IMG_W, MAX_BYTES, imageKey, jpegSize, newId, rankOf, type Ctx } from '../_lib/share';

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  const bucket = env.SHARE_BUCKET;
  if (!bucket) return json({ error: 'not_configured' }, 503);
  // 他のサイトからの投稿は受けない
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'bad_origin' }, 403);
  const rank = rankOf(new URL(request.url).searchParams.get('rank') ?? undefined);
  if (!rank) return json({ error: 'bad_rank' }, 400);
  if ((request.headers.get('content-type') ?? '').split(';')[0] !== 'image/jpeg') return json({ error: 'bad_type' }, 415);
  const len = Number(request.headers.get('content-length') ?? '0');
  if (len > MAX_BYTES) return json({ error: 'too_large' }, 413);
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.length === 0 || buf.length > MAX_BYTES) return json({ error: 'too_large' }, 413);
  const size = jpegSize(buf);
  if (!size || size.w !== IMG_W || size.h !== IMG_H) return json({ error: 'bad_image' }, 400);
  const id = newId();
  await bucket.put(imageKey(id), buf.buffer as ArrayBuffer, {
    httpMetadata: { contentType: 'image/jpeg' },
    customMetadata: { rank: rank.key, created: new Date().toISOString() },
  });
  return json({ id, url: `${new URL(request.url).origin}/r/${id}` });
}
