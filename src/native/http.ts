import { CapacitorHttp } from '@capacitor/core';
import { PhotoError } from '../photos/image';

const MAX_DOWNLOAD = 15 * 1024 * 1024;

/** Native HTTP in the Android app: not subject to the browser's cross-site rules. */
export async function nativeFetchImage(url: string): Promise<Blob> {
  let res;
  try {
    res = await CapacitorHttp.get({ url, responseType: 'blob', connectTimeout: 15000, readTimeout: 30000 });
  } catch {
    throw new PhotoError('The picture couldn’t be downloaded. Check your connection.');
  }
  if (res.status < 200 || res.status >= 300) throw new PhotoError(`The picture couldn’t be downloaded (${res.status}).`);
  const header = Object.entries(res.headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
  const type = header.split(';')[0]!.trim();
  if (type && !type.startsWith('image/')) throw new PhotoError('That link isn’t a picture. Open the image itself and copy its address.');
  // with responseType 'blob' the plugin hands back base64
  const b64 = typeof res.data === 'string' ? res.data : '';
  const bin = atob(b64);
  if (bin.length > MAX_DOWNLOAD) throw new PhotoError('That picture is too large.');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: type || 'image/jpeg' });
}
