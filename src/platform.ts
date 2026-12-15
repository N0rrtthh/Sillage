/**
 * The few things that differ between the website and the Android app. VITE_NATIVE is a
 * build-time constant, so the web bundle carries none of the Capacitor code.
 */
export const isNative: boolean = import.meta.env.VITE_NATIVE;

/** Starts the Android integration (back button and so on). A no-op on the web. */
export function startPlatform(): void {
  if (isNative) void import('./native/app').then((m) => m.start());
}

/**
 * Hands a text file to the user. The web downloads it. Android WebViews can't download
 * blobs, so the app writes the file and opens the share sheet (Drive, Files, email…).
 * Resolves to false if the user dismissed the share sheet.
 */
export async function saveTextFile(filename: string, text: string, mime: string): Promise<boolean> {
  if (isNative) return (await import('./native/files')).shareTextFile(filename, text);
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/**
 * Where emailed auth links should open. On the web that's this site's /settings. The app has
 * no public address, so links go to the website (VITE_PUBLIC_URL) when one is configured.
 */
export function authRedirectUrl(): string | undefined {
  if (!isNative) return new URL('settings', window.location.origin + import.meta.env.BASE_URL).href;
  const site = import.meta.env.VITE_PUBLIC_URL;
  return site ? new URL('settings', site.endsWith('/') ? site : `${site}/`).href : undefined;
}
