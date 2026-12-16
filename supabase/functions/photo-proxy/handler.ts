/**
 * Image relay for the Sillage website. Fragrantica's image host (fimgs.net) doesn't let other
 * sites read its pictures (no CORS header), so a browser can show them but can't cut out the
 * background or save them. This relays a picture from that host only, adding the header. It's
 * not an open proxy: any other host, any non-image and anything over 15 MB is refused.
 *
 * Plain web-standard code (Request/Response/fetch), so it runs in Supabase Edge Functions (Deno)
 * and is tested in Node.
 */
export const ALLOWED_HOSTS = ['fimgs.net'];
export const MAX_BYTES = 15 * 1024 * 1024;

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, authorization, x-client-info',
  'Access-Control-Max-Age': '86400',
};

const fail = (status: number, message: string) =>
  new Response(JSON.stringify({ error: message }), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export function allowed(raw: string | null): URL | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  return ALLOWED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? url : null;
}

export async function handle(req: Request, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'GET') return fail(405, 'Only GET is supported.');
  const target = allowed(new URL(req.url).searchParams.get('url'));
  if (!target) return fail(400, `Only https pictures from ${ALLOWED_HOSTS.join(', ')} are relayed.`);

  let upstream: Response;
  try {
    upstream = await fetchImpl(target.href, {
      redirect: 'follow',
      headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*' },
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    return fail(502, `The picture couldn’t be fetched (${e instanceof Error ? e.message : String(e)}).`);
  }
  // a redirect must not lead somewhere else
  if (upstream.url && !allowed(upstream.url)) return fail(502, 'The picture redirected to another site.');
  if (!upstream.ok) return fail(502, `The picture host answered ${upstream.status}.`);
  const type = upstream.headers.get('content-type') ?? '';
  if (!/^image\/[\w.+-]+$/i.test(type.split(';')[0]!.trim())) return fail(502, 'That address isn’t a picture.');
  if (Number(upstream.headers.get('content-length') ?? 0) > MAX_BYTES) return fail(413, 'That picture is too large.');
  const body = await upstream.arrayBuffer();
  if (body.byteLength > MAX_BYTES) return fail(413, 'That picture is too large.');
  return new Response(body, {
    status: 200,
    headers: { ...CORS, 'Content-Type': type, 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff' },
  });
}
