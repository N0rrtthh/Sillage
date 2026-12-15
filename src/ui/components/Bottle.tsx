import { useId } from 'react';
import { FAMILY_COLOR } from '../../domain/labels';
import type { Concentration, Family } from '../../domain/types';

/**
 * A drawn perfume bottle standing in for a photo. The glass takes the colour
 * of the scent family; the silhouette changes with the concentration, so each
 * fragrance on the shelf reads differently at a glance.
 */
export function Bottle({
  family,
  concentration,
  size = 44,
  className,
  label,
}: {
  family: Family | null;
  concentration: Concentration;
  size?: number;
  className?: string;
  label?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const color = FAMILY_COLOR[family ?? 'none'];
  const shape = SHAPES[concentration] ?? SHAPES.edp;
  return (
    <svg
      className={className ? `bottle ${className}` : 'bottle'}
      viewBox="0 0 100 140"
      width={size}
      height={(size * 140) / 100}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        <linearGradient id={`g${uid}`} x1="0" x2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.95" />
          <stop offset="1" stopColor={color} stopOpacity="0.62" />
        </linearGradient>
        <linearGradient id={`c${uid}`} x1="0" x2="1">
          <stop offset="0" stopColor="#3a2a22" />
          <stop offset="1" stopColor="#6d5a4c" />
        </linearGradient>
        <clipPath id={`k${uid}`}>
          <path d={shape.body} />
        </clipPath>
      </defs>
      <ellipse cx="50" cy="136" rx="34" ry="4" fill="#000" opacity="0.12" />
      <path d={shape.cap} fill={`url(#c${uid})`} />
      <rect x="44" y={shape.neckY} width="12" height="8" rx="1.5" fill="#cbb89a" />
      <path d={shape.body} fill={`url(#g${uid})`} />
      <g clipPath={`url(#k${uid})`}>
        {/* shadow plane on the right, light edge on the left */}
        <rect x="64" y="0" width="40" height="140" fill="#000" opacity="0.14" />
        <rect x="18" y="0" width="6" height="140" fill="#fff" opacity="0.35" />
        {/* liquid line */}
        <rect x="0" y={shape.liquidY} width="100" height="2" fill="#fff" opacity="0.25" />
      </g>
      <rect x="34" y={shape.labelY} width="32" height="18" rx="2" fill="#fbf6ef" opacity="0.92" />
      <rect x="39" y={shape.labelY + 6} width="22" height="2" rx="1" fill={color} opacity="0.8" />
      <rect x="42" y={shape.labelY + 11} width="16" height="1.6" rx="0.8" fill="#6d5a4c" opacity="0.6" />
    </svg>
  );
}

interface Shape {
  body: string;
  cap: string;
  neckY: number;
  labelY: number;
  liquidY: number;
}

const SHAPES: Record<Concentration, Shape> = {
  // tall rectangle, square cap
  edt: {
    body: 'M24 48 Q24 42 30 42 H70 Q76 42 76 48 V126 Q76 132 70 132 H30 Q24 132 24 126 Z',
    cap: 'M38 12 H62 V36 H38 Z',
    neckY: 35,
    labelY: 84,
    liquidY: 56,
  },
  // rounded shoulders, tall cylindrical cap
  edp: {
    body: 'M22 62 Q22 44 40 44 H60 Q78 44 78 62 V124 Q78 132 70 132 H30 Q22 132 22 124 Z',
    cap: 'M40 8 Q40 4 44 4 H56 Q60 4 60 8 V36 H40 Z',
    neckY: 36,
    labelY: 88,
    liquidY: 60,
  },
  // squat, heavy, faceted stopper
  extrait: {
    body: 'M18 74 Q18 56 34 56 H66 Q82 56 82 74 V122 Q82 132 72 132 H28 Q18 132 18 122 Z',
    cap: 'M50 6 L68 26 L60 48 H40 L32 26 Z',
    neckY: 48,
    labelY: 94,
    liquidY: 70,
  },
  parfum: {
    body: 'M20 70 Q20 54 36 54 H64 Q80 54 80 70 V122 Q80 132 70 132 H30 Q20 132 20 122 Z',
    cap: 'M34 22 Q50 2 66 22 Q66 46 50 46 Q34 46 34 22 Z',
    neckY: 46,
    labelY: 92,
    liquidY: 66,
  },
  // flask
  edc: {
    body: 'M28 50 H72 L80 124 Q80 132 72 132 H28 Q20 132 20 124 Z',
    cap: 'M42 18 H58 V42 H42 Z',
    neckY: 42,
    labelY: 86,
    liquidY: 60,
  },
  // small roller vial
  oil: {
    body: 'M36 48 Q36 44 40 44 H60 Q64 44 64 48 V128 Q64 132 60 132 H40 Q36 132 36 128 Z',
    cap: 'M40 10 H60 V38 H40 Z',
    neckY: 37,
    labelY: 90,
    liquidY: 58,
  },
  other: {
    body: 'M22 62 Q22 44 40 44 H60 Q78 44 78 62 V124 Q78 132 70 132 H30 Q22 132 22 124 Z',
    cap: 'M40 14 H60 V36 H40 Z',
    neckY: 36,
    labelY: 88,
    liquidY: 60,
  },
};
