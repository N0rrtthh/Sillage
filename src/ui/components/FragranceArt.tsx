import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { Fragrance } from '../../domain/types';
import { Bottle } from './Bottle';

/** An object URL for a stored photo, released when the photo changes or the component goes. */
export function usePhotoUrl(photoId: string | null | undefined): string | null {
  const photo = useLiveQuery(() => (photoId ? db.photos.get(photoId) : undefined), [photoId]);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!photo) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(new Blob([photo.bytes], { type: photo.type }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);
  return url;
}

/**
 * The fragrance's photo when it has one on this device, otherwise the drawn bottle. Takes the
 * bottle's box (size wide, 1.4 × size tall) so layouts don't shift when a photo loads.
 */
export function FragranceArt({
  fragrance,
  size = 44,
  className,
  label,
}: {
  fragrance: Pick<Fragrance, 'family' | 'concentration' | 'photo_id' | 'name'>;
  size?: number;
  className?: string;
  label?: string;
}) {
  const url = usePhotoUrl(fragrance.photo_id);
  if (!url)
    return <Bottle family={fragrance.family} concentration={fragrance.concentration} size={size} className={className} label={label} />;
  return (
    <img
      className={className ? `bottle photo ${className}` : 'bottle photo'}
      src={url}
      width={size}
      height={Math.round((size * 140) / 100)}
      alt={label ?? ''}
      aria-hidden={label ? undefined : true}
      decoding="async"
      draggable={false}
    />
  );
}
