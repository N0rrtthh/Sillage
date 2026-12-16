import type { Repo } from '../db/repo';
import type { Fragrance } from '../domain/types';
import { bestPhotoMatch, suggest } from './catalog';
import { fetchImage } from './fetch';
import { autoProcess } from './image';
import { perfumeDbSource } from './perfumeDb';

export interface AutofillProgress {
  done: number;
  total: number;
  found: number;
  current: string | null;
}

/** a short pause between searches, to go easy on the database */
const SEARCH_GAP_MS = 250;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });

/**
 * Finds a photo for every fragrance that has none, keeping only confident matches, and cuts out
 * the background when the photo has a plain one. Stops at the first connection problem.
 */
export async function findMissingPhotos(
  repo: Repo,
  fragrances: readonly Fragrance[],
  opts: { signal: AbortSignal; onProgress: (p: AutofillProgress) => void; gapMs?: number },
): Promise<AutofillProgress> {
  const todo = fragrances.filter((f) => !f.deleted_at && !f.photo_id);
  const p: AutofillProgress = { done: 0, total: todo.length, found: 0, current: null };
  opts.onProgress({ ...p });
  for (const [i, f] of todo.entries()) {
    if (i > 0) await sleep(opts.gapMs ?? SEARCH_GAP_MS, opts.signal);
    p.current = f.name;
    opts.onProgress({ ...p });
    const { items } = await suggest(`${f.house} ${f.name}`, { perfumeDb: perfumeDbSource, signal: opts.signal });
    const match = bestPhotoMatch(items, f.name, f.house);
    if (match?.image) {
      try {
        const img = await autoProcess(await fetchImage(match.image, opts.signal));
        // the fragrance may have been given a photo (or deleted) meanwhile
        const now = await repo.db.fragrances.get(f.id);
        if (now && !now.deleted_at && !now.photo_id) {
          await repo.setPhoto(f.id, img.bytes, img.type, match.credit, match.source);
          p.found++;
        }
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') throw e;
        // one unreadable picture shouldn't stop the rest
      }
    }
    p.done++;
    opts.onProgress({ ...p });
  }
  p.current = null;
  return p;
}
