/**
 * GET /r/<id>  結果の共有リンク。X・LINE などが読むカード（OGP）にその人の横画像を出し、人が開いたらゲームのトップへ移る。
 * 画像が無い（期限切れなど）ときは、通常のトップのカードのまま移る。
 */
import { ID_RE, SITE_DESC, SITE_TITLE, escapeHtml, imageKey, rankOf, type Ctx } from '../_lib/share';

export async function onRequestGet({ request, env, params }: Ctx): Promise<Response> {
  const origin = new URL(request.url).origin;
  const id = String(params.id ?? '');
  const head = ID_RE.test(id) && env.SHARE_BUCKET ? await env.SHARE_BUCKET.head(imageKey(id)) : null;
  const rank = rankOf(head?.customMetadata?.rank);
  const title = rank ? `GMランク${rank.grade}「${rank.title}」｜${SITE_TITLE}` : SITE_TITLE;
  const image = head ? `${origin}/i/${id}` : `${origin}/ogp.jpg`;
  const [w, h] = head ? [1200, 675] : [1200, 630];
  const t = escapeHtml(title), d = escapeHtml(SITE_DESC), img = escapeHtml(image), url = escapeHtml(`${origin}/r/${id}`), top = escapeHtml(`${origin}/`);
  const html = `<!doctype html>
<html lang="ja"><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${t}</title>
<meta name="description" content="${d}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="${escapeHtml(SITE_TITLE)}" />
<meta property="og:title" content="${t}" />
<meta property="og:description" content="${d}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${img}" />
<meta property="og:image:width" content="${w}" />
<meta property="og:image:height" content="${h}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${t}" />
<meta name="twitter:description" content="${d}" />
<meta name="twitter:image" content="${img}" />
<meta http-equiv="refresh" content="0;url=${top}" />
</head><body style="background:#0a1428;color:#fff;font-family:sans-serif;text-align:center;padding:40px 16px">
<p><a href="${top}" style="color:#ffd54a">「${escapeHtml(SITE_TITLE)}」で遊ぶ</a></p>
<script>location.replace(${JSON.stringify(`${origin}/`)});</script>
</body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}
