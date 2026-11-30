/**
 * The TimGiaSu mark and wordmark: a four-point star (finding the right tutor) in a night-sky tile,
 * with a small gold planet. Drawn here, not taken from any other brand.
 */
import Link from 'next/link';
import { useId } from 'react';

export function LogoMark({ size = 32 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`tgs-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2a1f6e" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#tgs-${id})`} />
      <rect
        width="63"
        height="63"
        x="0.5"
        y="0.5"
        rx="15.5"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.18"
      />
      <path
        d="M30 12c1.6 9.6 6.4 14.4 16 16-9.6 1.6-14.4 6.4-16 16-1.6-9.6-6.4-14.4-16-16 9.6-1.6 14.4-6.4 16-16z"
        fill="#fff"
      />
      <circle cx="47" cy="45" r="4.5" fill="#f5b83d" />
    </svg>
  );
}

/** The logo as a link home. */
export function Logo({ href = '/', size = 32 }: { href?: string; size?: number }) {
  return (
    <Link href={href} className="brand" aria-label="TimGiaSu, trang chủ">
      <LogoMark size={size} />
      <span aria-hidden="true">TimGiaSu</span>
    </Link>
  );
}
