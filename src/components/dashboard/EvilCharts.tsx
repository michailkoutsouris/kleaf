/**
 * Evil Charts SVG pattern primitives.
 *
 * These are low-level SVG helpers used inside existing dashboard chart
 * components to apply the Evil Charts visual style (hatched bars, animated
 * hatched area fills, rounded pie) without replacing the dashboard's
 * card/layout/data structure.
 *
 * @see https://evilcharts.com
 */

import type { ChartConfig } from "@/components/ui/chart";

// ─── Hatched bar shape ──────────────────────────────────────────────

export const HatchedBarShape = (
  props: React.SVGProps<SVGRectElement> & { dataKey?: string; patternPrefix?: string },
) => {
  const { fill, x, y, width, height, dataKey, patternPrefix = "evil-hatched-bar" } = props;
  const patternId = `${patternPrefix}-${dataKey}`;
  return (
    <>
      <rect
        rx={4}
        x={x}
        y={y}
        width={width}
        height={height}
        stroke="none"
        fill={`url(#${patternId})`}
      />
      <defs>
        <pattern
          key={patternId}
          id={patternId}
          x="0"
          y="0"
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-45)"
        >
          <rect width="10" height="10" opacity={0.5} fill={fill} />
          <rect width="1" height="10" fill={fill} />
        </pattern>
      </defs>
    </>
  );
};

// ─── Glow filter for glowing bar charts ─────────────────────────────

export const GlowFilter = ({ id = "evil-glow" }: { id?: string }) => (
  <filter id={id} x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
    <feColorMatrix in="blur" type="saturate" values="2" result="saturated" />
    <feMerge>
      <feMergeNode in="saturated" />
      <feMergeNode in="SourceGraphic" />
    </feMerge>
  </filter>
);

export const GlowingBarShape = (
  props: React.SVGProps<SVGRectElement> & { glow?: boolean; filterId?: string },
) => {
  const { fill, x, y, width, height, glow, filterId = "evil-glow" } = props;
  return (
    <rect
      rx={4}
      x={x}
      y={y}
      width={width}
      height={height}
      fill={fill}
      opacity={glow ? 1 : 0.35}
      filter={glow ? `url(#${filterId})` : undefined}
      style={{ transition: "opacity 0.3s ease, filter 0.3s ease" }}
    />
  );
};

// ─── Animated hatched pattern for area charts ───────────────────────

export const AnimatedHatchedPattern = ({
  config,
  prefix = "evil-hatched-area",
}: {
  config: ChartConfig;
  prefix?: string;
}) => {
  const items = Object.fromEntries(
    Object.entries(config).map(([key, value]) => [key, value.color]),
  );
  return (
    <>
      {Object.entries(items).map(([key, value]) => (
        <pattern
          key={key}
          id={`${prefix}-${key}`}
          x="0"
          y="0"
          width="6.81"
          height="6.81"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-45)"
          overflow="visible"
        >
          <g overflow="visible" className="will-change-transform">
            <animateTransform
              attributeName="transform"
              type="translate"
              from="0 0"
              to="6 0"
              dur="1s"
              repeatCount="indefinite"
            />
            <rect width="10" height="10" opacity={0.05} fill={value} />
            <rect width="1" height="10" fill={value} />
          </g>
        </pattern>
      ))}
    </>
  );
};
