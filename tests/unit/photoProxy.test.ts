import { describe, expect, it, vi } from 'vitest';
import { allowed, handle, MAX_BYTES } from '../../supabase/functions/photo-proxy/handler';

const IMG = 'https://fimgs.net/mdimg/perfume/375x500.31861.jpg';
const req = (url: string | null, method = 'GET') =>
  new Request(`https://proj.supabase.co/functions/v1/photo-proxy${url === null ? '' : `?url=${encodeURIComponent(url)}`}`, { method });
const upstream = (body: BodyInit, headers: Record<string, string>, status = 200, url = IMG) => {
  const r = new Response(body, { status, headers });
  Object.defineProperty(r, 'url', { value: url });
  return r;
};

describe('photo relay', () => {
  it('only relays https pictures from Fragrantica’s image host', () => {
    expect(allowed(IMG)?.hostname).toBe('fimgs.net');
    expect(allowed('https://img.fimgs.net/x.jpg')).not.toBeNull();
    for (const bad of [
      'http://fimgs.net/x.jpg',
      'https://fimgs.net.evil.com/x.jpg',
      'https://evilfimgs.net/x.jpg',
      'https://user@fimgs.net/x.jpg',
      'https://fimgs.net:8443/x.jpg',
      'https://example.com/?u=fimgs.net',
      'not a url',
    ])
      expect(allowed(bad), bad).toBeNull();
  });

  it('answers the CORS preflight and refuses other methods', async () => {
    const pre = await handle(req(IMG, 'OPTIONS'));
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('*');
    expect((await handle(req(IMG, 'POST'))).status).toBe(405);
  });

  it('relays the picture with CORS and caching headers', async () => {
    const f = vi.fn(async () => upstream(new Uint8Array([1, 2, 3]), { 'content-type': 'image/jpeg' }));
    const r = await handle(req(IMG), f as unknown as typeof fetch);
    expect(r.status).toBe(200);
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    expect(r.headers.get('content-type')).toBe('image/jpeg');
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([1, 2, 3]);
    expect(f).toHaveBeenCalledWith(IMG, expect.objectContaining({ redirect: 'follow' }));
  });

  it('refuses other hosts, redirects away, non-images and oversized files', async () => {
    const never = vi.fn();
    expect((await handle(req('https://example.com/a.jpg'), never as unknown as typeof fetch)).status).toBe(400);
    expect((await handle(req(null), never as unknown as typeof fetch)).status).toBe(400);
    expect(never).not.toHaveBeenCalled();
    const via = (r: Response) => handle(req(IMG), (async () => r) as unknown as typeof fetch);
    expect((await via(upstream('x', { 'content-type': 'image/jpeg' }, 200, 'https://evil.example/a.jpg'))).status).toBe(502);
    expect((await via(upstream('<html>', { 'content-type': 'text/html' }))).status).toBe(502);
    expect((await via(upstream('x', { 'content-type': 'image/jpeg' }, 404))).status).toBe(502);
    expect((await via(upstream(new Uint8Array(MAX_BYTES + 1), { 'content-type': 'image/png' }))).status).toBe(413);
  });

  it('reports an unreachable host', async () => {
    const r = await handle(req(IMG), (async () => {
      throw new TypeError('network down');
    }) as unknown as typeof fetch);
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ error: 'The picture couldn’t be fetched (network down).' });
  });
});
