import { isNative } from '../platform';
import { PhotoError } from './image';

const MAX_DOWNLOAD = 15 * 1024 * 1024;

/**
 * Downloads an image from the web. In a browser this only works for sites that allow other
 * sites to load their images (CORS) — Open Beauty Facts does; many shops don't. The Android
 * app isn't bound by that and fetches through the native HTTP client.
 */
export async function fetchImage(url: string, signal?: AbortSignal): Promise<Blob> {
  if (!/^https?:\/\/\S+$/i.test(url)) throw new PhotoError('That doesn’t look like a web address.');
  if (isNative) return (await import('../native/http')).nativeFetchImage(url);
  let res: Response;
  try {
    res = await fetch(url, { mode: 'cors', credentials: 'omit', signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new PhotoError('That site doesn’t let other apps load its pictures. Save the picture to your device, then use “Choose a photo”.');
  }
  if (!res.ok) throw new PhotoError(`The picture couldn’t be downloaded (${res.status}).`);
  const type = res.headers.get('content-type') ?? '';
  if (type && !type.startsWith('image/')) throw new PhotoError('That link isn’t a picture. Open the image itself and copy its address.');
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_DOWNLOAD) throw new PhotoError('That picture is too large.');
  const blob = await res.blob();
  if (blob.size > MAX_DOWNLOAD) throw new PhotoError('That picture is too large.');
  return blob;
}
