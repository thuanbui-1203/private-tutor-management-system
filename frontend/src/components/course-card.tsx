/** A Moodle-like class card: a night-sky cover tinted per Class, the name, and a few facts. */
import Link from 'next/link';

const HUES = ['#4b2fbf', '#7c3aed', '#3b4fd8', '#9333ea', '#5b21b6', '#2563eb'];

/** The same Class always gets the same tint. */
export const hueOf = (id: string) =>
  HUES[[...id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % HUES.length];

export function CourseCard({
  id,
  href,
  title,
  subtitle,
  children,
}: {
  id: string;
  href: string;
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="course-card"
      aria-label={title}
      style={{ ['--hue' as string]: hueOf(id) } as React.CSSProperties}
    >
      <span className="cover" aria-hidden="true" />
      <span className="body">
        <h3>{title}</h3>
        {subtitle && <span className="hint">{subtitle}</span>}
        {children}
      </span>
    </Link>
  );
}
