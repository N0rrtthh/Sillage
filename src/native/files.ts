import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export async function shareTextFile(filename: string, text: string): Promise<boolean> {
  const { uri } = await Filesystem.writeFile({ path: filename, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
  try {
    await Share.share({ title: filename, files: [uri] });
    return true;
  } catch (e) {
    // The plugin rejects with "Share canceled" when the sheet is dismissed; that isn't a failure.
    if (e instanceof Error && /cancel/i.test(e.message)) return false;
    throw e;
  }
}
