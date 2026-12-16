import { isNative } from '../platform';
import { PhotoError } from './image';
import { perfumeDbConfig } from './perfumeDb';

const MAX_DOWNLOAD = 15 * 1024 * 1024;

/** Hosts whose pictures the website can only read through the relay on your Supabase project. */
const RELAYED = /^https:\/\/([a-z0-9-]+\.)*fimgs\.net\//i;

/** The relay address for a picture that needs it, when the build has Supabase. */
export function relayUrl(url: string): string | null {
  if (!perfumeDbConfig || !RELAYED.test(url)) return null;
  return `${perfumeDbConfig.url}/functions/v1/photo-proxy?${new URLSearchParams({ url })}`;
}

/**
 * Downloads an image from the web. In a browser this only works for sites that allow other
 * sites to load their images (CORS). Fragrantica's image host doesn't, so its pictures go through
 * the photo-proxy function on your Supabase project; many shops don't either. The Android
 * app isn't bound by that and fetches through the native HTTP client.
 */
export async function fetchImage(url: string, signal?: AbortSignal): Promise<Blob> {
  if (!/^https?:\/\/\S+$/i.test(url)) throw new PhotoError('That doesn’t look like a web address.');
  if (isNative) return (await import('../native/http')).nativeFetchImage(url);
  const relay = relayUrl(url);
  let res: Response;
  try {
    res = await fetch(relay ?? url, {
      mode: 'cors',
      credentials: 'omit',
      signal,
      headers: relay ? { apikey: perfumeDbConfig!.key } : undefined,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new PhotoError(
      relay
        ? 'Fragrantica’s pictures reach the website through the “photo-proxy” function on your Supabase project, and it didn’t answer. Deploy it (see the README), or use the Android app, which doesn’t need it.'
        : 'That site doesn’t let other apps load its pictures. Save the picture to your device, then use “Choose a photo”.',
    );
  }
  if (relay && res.status === 404)
    throw new PhotoError(
      'The “photo-proxy” function isn’t deployed on your Supabase project yet (see the README). The Android app doesn’t need it.',
    );
  if (!res.ok) throw new PhotoError(`The picture couldn’t be downloaded (${res.status}).`);
  const type = res.headers.get('content-type') ?? '';
  if (type && !type.startsWith('image/')) throw new PhotoError('That link isn’t a picture. Open the image itself and copy its address.');
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_DOWNLOAD) throw new PhotoError('That picture is too large.');
  const blob = await res.blob();
  if (blob.size > MAX_DOWNLOAD) throw new PhotoError('That picture is too large.');
  return blob;
}
