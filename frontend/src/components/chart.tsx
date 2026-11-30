/**
 * A small line chart of scores over time (on a 0–10 scale), drawn as inline SVG: no chart
 * library to load for one line. The numbers are also given as a table for screen readers.
 */
import { useId } from 'react';

export interface ChartPoint {
  /** Short label under the point, e.g. "12/11". */
  label: string;
  /** Full text for the accessible table, e.g. "Bài 3 (12/11/2026)". */
  title: string;
  value: number;
}

export function ScoreChart({
  points,
  max = 10,
  caption,
}: {
  points: ChartPoint[];
  max?: number;
  caption: string;
}) {
  const id = useId().replace(/:/g, '');
  if (points.length === 0) return null;
  const W = 560;
  const H = 200;
  const pad = { l: 32, r: 16, t: 16, b: 30 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const x = (i: number) => pad.l + (points.length === 1 ? iw / 2 : (i * iw) / (points.length - 1));
  const y = (v: number) => pad.t + ih - (Math.max(0, Math.min(max, v)) / max) * ih;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join(' ');
  const area = `${line} L${x(points.length - 1)},${pad.t + ih} L${x(0)},${pad.t + ih} Z`;
  const ticks = [0, max / 2, max];
  // Show at most ~8 labels so they never overlap on a phone.
  const every = Math.max(1, Math.ceil(points.length / 8));
  return (
    <figure className="chart-figure">
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${id}-cap`}>
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--primary)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--primary)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        <path d={area} fill={`url(#${id}-fill)`} />
        <path className="line" d={line} />
        {points.map((p, i) => (
          <g key={i}>
            <circle className="pt" cx={x(i)} cy={y(p.value)} r={4.5}>
              <title>{`${p.title}: ${p.value}`}</title>
            </circle>
            {i % every === 0 && (
              <text x={x(i)} y={H - 8} textAnchor="middle">
                {p.label}
              </text>
            )}
          </g>
        ))}
      </svg>
      <figcaption id={`${id}-cap`} className="hint">
        {caption}
      </figcaption>
      {/* A table sizes to its content whatever its width: the clipping box is a wrapper. */}
      <div className="sr-only">
        <table>
          <caption>{caption}</caption>
          <tbody>
            {points.map((p, i) => (
              <tr key={i}>
                <th scope="row">{p.title}</th>
                <td>{p.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
