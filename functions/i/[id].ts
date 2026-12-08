/** GET /i/<id>  共有された横の結果画像 */
import { ID_RE, imageKey, type Ctx } from '../_lib/share';

export async function onRequestGet({ env, params }: Ctx): Promise<Response> {
  const id = String(params.id ?? '');
  if (!ID_RE.test(id) || !env.SHARE_BUCKET) return new Response('Not found', { status: 404 });
  const obj = await env.SHARE_BUCKET.get(imageKey(id));
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
}
