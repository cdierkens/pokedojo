import type { ReactElement } from "react";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RadarChartAxis {
  /** Axis identifier */
  readonly axis: string;
  /** Human-readable label */
  readonly label: string;
  /** Score 0-10 */
  readonly score: number;
}

export interface RadarChartProps {
  /** Primary data polygon */
  readonly axes: readonly RadarChartAxis[];
  /** CSS class for the root SVG */
  readonly className?: string;
  /** Optional overlay polygon (e.g. archetype reference) */
  readonly overlay?: readonly RadarChartAxis[];
  /** SVG viewBox size (default 300) */
  readonly size?: number;
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

const FULL_TURN = 2 * Math.PI;
const OFFSET = -Math.PI / 2; // start at top

function buildPolygonPoints(
  axes: readonly RadarChartAxis[],
  cx: number,
  cy: number,
  maxRadius: number,
  maxScore: number,
): string {
  return axes
    .map((a, i) => {
      const r = (a.score / maxScore) * maxRadius;
      const { x, y } = polarToCartesian(cx, cy, r, i, axes.length);
      return `${String(x)},${String(y)}`;
    })
    .join(" ");
}

function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  index: number,
  total: number,
): { x: number; y: number } {
  const angle = OFFSET + (index / total) * FULL_TURN;
  return {
    x: cx + radius * Math.cos(angle),
    y: cy + radius * Math.sin(angle),
  };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const MAX_SCORE = 10;
const RING_COUNT = 5;

export function RadarChart({
  axes,
  className,
  overlay,
  size = 300,
}: RadarChartProps): ReactElement {
  const cx = size / 2;
  const cy = size / 2;
  const maxRadius = size * 0.38; // leave room for labels
  const labelRadius = size * 0.46;
  const n = axes.length;

  return (
    <svg
      className={className}
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Background rings */}
      {Array.from({ length: RING_COUNT }, (_, ring) => {
        const r = ((ring + 1) / RING_COUNT) * maxRadius;
        const points = Array.from({ length: n }, (__, i) => {
          const { x, y } = polarToCartesian(cx, cy, r, i, n);
          return `${String(x)},${String(y)}`;
        }).join(" ");
        return (
          <polygon
            className="fill-none stroke-current opacity-10"
            key={ring}
            points={points}
            strokeWidth="1"
          />
        );
      })}

      {/* Axis lines */}
      {axes.map((_, i) => {
        const { x, y } = polarToCartesian(cx, cy, maxRadius, i, n);
        return (
          <line
            className="stroke-current opacity-20"
            key={i}
            strokeWidth="1"
            x1={cx}
            x2={x}
            y1={cy}
            y2={y}
          />
        );
      })}

      {/* Overlay polygon */}
      {overlay?.length === n && (
        <polygon
          className="fill-current stroke-current [fill-opacity:0.1] [stroke-opacity:0.3]"
          points={buildPolygonPoints(overlay, cx, cy, maxRadius, MAX_SCORE)}
          strokeDasharray="4 2"
          strokeWidth="1.5"
        />
      )}

      {/* Primary data polygon */}
      <polygon
        className="fill-brand/20 stroke-brand"
        points={buildPolygonPoints(axes, cx, cy, maxRadius, MAX_SCORE)}
        strokeLinejoin="round"
        strokeWidth="2"
      />

      {/* Data points */}
      {axes.map((a, i) => {
        const r = (a.score / MAX_SCORE) * maxRadius;
        const { x, y } = polarToCartesian(cx, cy, r, i, n);
        return (
          <circle
            className="fill-brand"
            cx={x}
            cy={y}
            key={a.axis}
            r="3"
          />
        );
      })}

      {/* Axis labels */}
      {axes.map((a, i) => {
        const { x, y } = polarToCartesian(cx, cy, labelRadius, i, n);
        const textAnchor = x < cx - 5 ? "end" : x > cx + 5 ? "start" : "middle";
        return (
          <text
            className="fill-current text-[10px] opacity-70"
            dominantBaseline="central"
            key={a.axis}
            textAnchor={textAnchor}
            x={x}
            y={y}
          >
            {a.label}
          </text>
        );
      })}
    </svg>
  );
}
