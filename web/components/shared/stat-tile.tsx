import { useId, type ReactNode } from "react"
import { TrendingUp, TrendingDown } from "lucide-react"
import { statTile, statTileLabel, statTileValue } from "@/lib/ui-classes"
import { cn } from "@/lib/utils"

export type SparklineColor = "blue" | "emerald" | "amber" | "rose" | "indigo" | "teal"

export interface StatTileTrend {
  value: string
  isPositive?: boolean
  label?: string
}

export type StatTileVisual = "sparkline" | "bars" | "gauge" | "icon"

export interface StatTileProps {
  label: string
  value: ReactNode
  description?: string
  icon?: React.ComponentType<{ className?: string }>
  iconClassName?: string
  visual?: StatTileVisual
  sparklineColor?: SparklineColor
  sparklineBadge?: string
  sparklineData?: number[]
  gaugeValue?: number
  gaugeLabel?: string
  trend?: StatTileTrend
  className?: string
  valueClassName?: string
  labelClassName?: string
}

const COLOR_MAP: Record<SparklineColor, { stroke: string; gradientStart: string }> = {
  blue: { stroke: "#3B82F6", gradientStart: "#3B82F6" },
  emerald: { stroke: "#10B981", gradientStart: "#10B981" },
  amber: { stroke: "#F59E0B", gradientStart: "#F59E0B" },
  rose: { stroke: "#EF4444", gradientStart: "#EF4444" },
  indigo: { stroke: "#6366F1", gradientStart: "#6366F1" },
  teal: { stroke: "#06B6D4", gradientStart: "#06B6D4" },
}

function generatePathFromData(data: number[]): { d: string; fillD: string; apex: [number, number] } {
  const n = data.length
  if (n < 2) {
    const v = data[0] ?? 0
    const y = v > 0 ? 22 : 36
    return {
      d: `M 4 ${y} C 34 ${y}, 74 ${y}, 106 ${y}`,
      fillD: `M 4 ${y} C 34 ${y}, 74 ${y}, 106 ${y} L 106 48 L 4 48 Z`,
      apex: [106, y],
    }
  }

  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1

  // Map to SVG coordinates:
  // x: 4 to 106 (width 110)
  // y: 16 (apex room) to 40 (trough)
  const pts = data.map((val, i) => {
    const x = Math.round(4 + (i / (n - 1)) * 102)
    const y = Math.round(40 - ((val - min) / range) * 24)
    return { x, y, val }
  })

  // Find apex (highest value)
  let apexIdx = 0
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].val >= pts[apexIdx].val) {
      apexIdx = i
    }
  }
  const apex: [number, number] = [pts[apexIdx].x, pts[apexIdx].y]

  // Construct smooth bezier spline
  let d = `M ${pts[0].x} ${pts[0].y}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i]
    const p1 = pts[i + 1]
    const mx = Math.round((p0.x + p1.x) / 2)
    d += ` C ${mx} ${p0.y}, ${mx} ${p1.y}, ${p1.x} ${p1.y}`
  }

  const fillD = `${d} L ${pts[pts.length - 1].x} 48 L ${pts[0].x} 48 Z`
  return { d, fillD, apex }
}

function MiniSparkline({
  color = "blue",
  badge,
  data,
}: {
  color: SparklineColor
  badge?: string
  data?: number[]
}) {
  const reactId = useId()
  const gradId = `sparkline-grad-${color}-${reactId.replace(/:/g, "")}`
  const c = COLOR_MAP[color] || COLOR_MAP.blue

  const staticConfigs: Record<SparklineColor, { d: string; fillD: string; apex: [number, number] }> = {
    blue: {
      d: "M 0 32 C 24 32, 36 38, 56 26 C 72 16, 78 14, 88 14 C 96 14, 102 20, 110 18",
      fillD: "M 0 32 C 24 32, 36 38, 56 26 C 72 16, 78 14, 88 14 C 96 14, 102 20, 110 18 L 110 48 L 0 48 Z",
      apex: [88, 14],
    },
    amber: {
      d: "M 0 18 C 24 18, 36 34, 56 32 C 72 30, 78 14, 86 14 C 94 14, 100 22, 110 24",
      fillD: "M 0 18 C 24 18, 36 34, 56 32 C 72 30, 78 14, 86 14 C 94 14, 100 22, 110 24 L 110 48 L 0 48 Z",
      apex: [86, 14],
    },
    emerald: {
      d: "M 0 30 C 22 30, 34 22, 54 26 C 70 30, 76 14, 86 14 C 94 14, 102 18, 110 16",
      fillD: "M 0 30 C 22 30, 34 22, 54 26 C 70 30, 76 14, 86 14 C 94 14, 102 18, 110 16 L 110 48 L 0 48 Z",
      apex: [86, 14],
    },
    rose: {
      d: "M 0 36 C 24 36, 38 28, 58 32 C 74 36, 80 16, 90 16 C 98 16, 104 22, 110 24",
      fillD: "M 0 36 C 24 36, 38 28, 58 32 C 74 36, 80 16, 90 16 C 98 16, 104 22, 110 24 L 110 48 L 0 48 Z",
      apex: [90, 16],
    },
    indigo: {
      d: "M 0 28 C 22 28, 34 18, 54 22 C 70 26, 76 14, 86 14 C 94 14, 102 18, 110 16",
      fillD: "M 0 28 C 22 28, 34 18, 54 22 C 70 26, 76 14, 86 14 C 94 14, 102 18, 110 16 L 110 48 L 0 48 Z",
      apex: [86, 14],
    },
    teal: {
      d: "M 0 34 C 20 34, 32 20, 52 24 C 68 28, 76 14, 86 14 C 94 14, 102 20, 110 18",
      fillD: "M 0 34 C 20 34, 32 20, 52 24 C 68 28, 76 14, 86 14 C 94 14, 102 20, 110 18 L 110 48 L 0 48 Z",
      apex: [86, 14],
    },
  }

  const cfg = data && data.length >= 2 ? generatePathFromData(data) : (staticConfigs[color] || staticConfigs.blue)
  const [apexX, apexY] = cfg.apex

  return (
    <div className="shrink-0 w-[110px] h-[48px] overflow-visible select-none">
      <svg
        width="110"
        height="48"
        viewBox="0 0 110 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={c.gradientStart} stopOpacity="0.28" />
            <stop offset="100%" stopColor={c.gradientStart} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path d={cfg.fillD} fill={`url(#${gradId})`} />
        <path
          d={cfg.d}
          stroke={c.stroke}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={apexX} cy={apexY} r="3.5" fill="#FFFFFF" stroke={c.stroke} strokeWidth="2.25" />
        {badge && (
          <text
            x={apexX}
            y={apexY - 5}
            textAnchor="middle"
            fontSize="10"
            fontWeight="700"
            fill={c.stroke}
            className="font-sans select-none"
          >
            {badge}
          </text>
        )}
      </svg>
    </div>
  )
}

function MiniRadialGauge({
  value = 100,
  label,
  color = "emerald",
}: {
  value: number
  label?: string
  color?: SparklineColor
}) {
  const c = COLOR_MAP[color] || COLOR_MAP.emerald
  const clamped = Math.max(0, Math.min(100, value))
  const radius = 17
  const circ = 2 * Math.PI * radius
  const strokeDashoffset = circ - (clamped / 100) * circ

  return (
    <div className="shrink-0 flex items-center gap-2 select-none">
      <div className="relative w-[44px] h-[44px] flex items-center justify-center">
        <svg width="44" height="44" viewBox="0 0 44 44" className="rotate-[-90deg]">
          <circle
            cx="22"
            cy="22"
            r={radius}
            stroke="currentColor"
            className="text-muted/20"
            strokeWidth="3.5"
            fill="none"
          />
          <circle
            cx="22"
            cy="22"
            r={radius}
            stroke={c.stroke}
            strokeWidth="3.5"
            strokeDasharray={circ}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            fill="none"
          />
        </svg>
        <span className="absolute text-[11px] font-bold font-sans text-foreground">
          {Math.round(clamped)}%
        </span>
      </div>
      {label && (
        <span className="text-[11px] font-medium text-muted-foreground max-w-[50px] leading-tight">
          {label}
        </span>
      )}
    </div>
  )
}

function MiniActivityBars({
  data = [40, 65, 30, 85, 60, 95],
  color = "blue",
}: {
  data?: number[]
  color?: SparklineColor
}) {
  const c = COLOR_MAP[color] || COLOR_MAP.blue
  const max = Math.max(...data, 1)

  return (
    <div className="shrink-0 flex items-end gap-1.5 h-[34px] px-1 select-none">
      {data.slice(-6).map((val, i) => {
        const heightPct = Math.max(18, Math.round((val / max) * 100))
        const isPeak = val === max
        return (
          <div
            key={i}
            className="w-[7px] rounded-full transition-all duration-300"
            style={{
              height: `${heightPct}%`,
              backgroundColor: c.stroke,
              opacity: isPeak ? 1 : 0.4 + (i / 12),
            }}
          />
        )
      })}
    </div>
  )
}

export function StatTile({
  label,
  value,
  description,
  icon: Icon,
  iconClassName,
  visual,
  sparklineColor,
  sparklineBadge,
  sparklineData,
  gaugeValue,
  gaugeLabel,
  trend,
  className,
  valueClassName,
  labelClassName,
}: StatTileProps) {
  const resolvedVisual: StatTileVisual =
    visual ||
    (gaugeValue !== undefined
      ? "gauge"
      : sparklineColor || sparklineData
        ? "sparkline"
        : Icon
          ? "icon"
          : "sparkline")

  return (
    <div className={cn(statTile, className)}>
      {/* Top Label */}
      <div className={cn(statTileLabel, labelClassName)}>{label}</div>

      {/* Middle & Bottom: Value, Description/Trend, and Visual */}
      <div className="mt-3 flex items-end justify-between gap-3 w-full">
        <div className="space-y-1.5 min-w-0 flex-1 text-left">
          <div className={cn(statTileValue, valueClassName)}>{value}</div>

          {/* Trend Pill (Only when meaningful extra trend data is provided) */}
          {trend ? (
            <div className="flex items-center gap-1.5 text-xs font-medium truncate pt-0.5">
              <span
                className={cn(
                  "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-semibold border",
                  trend.isPositive !== false
                    ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border-emerald-200/60 dark:border-emerald-800/40"
                    : "bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border-rose-200/60 dark:border-rose-800/40"
                )}
              >
                {trend.isPositive !== false ? (
                  <TrendingUp className="size-3 shrink-0" />
                ) : (
                  <TrendingDown className="size-3 shrink-0" />
                )}
                <span>{trend.value}</span>
              </span>
              {trend.label && (
                <span className="text-[11px] text-muted-foreground truncate">
                  {trend.label}
                </span>
              )}
            </div>
          ) : description ? (
            /* Clean subtle secondary text when no trend pill is needed */
            <div className="text-[11px] text-muted-foreground truncate pt-0.5">
              {description}
            </div>
          ) : null}
        </div>

        {/* Right side Visual */}
        {resolvedVisual === "gauge" && gaugeValue !== undefined ? (
          <MiniRadialGauge
            value={gaugeValue}
            label={gaugeLabel}
            color={sparklineColor || "emerald"}
          />
        ) : resolvedVisual === "bars" ? (
          <MiniActivityBars
            data={sparklineData}
            color={sparklineColor || "blue"}
          />
        ) : resolvedVisual === "sparkline" && sparklineColor ? (
          <MiniSparkline
            color={sparklineColor}
            badge={sparklineBadge}
            data={sparklineData}
          />
        ) : Icon ? (
          <div className="mb-0.5 flex items-center justify-center shrink-0">
            <Icon className={cn("size-6 stroke-[1.75]", iconClassName || "text-primary")} />
          </div>
        ) : null}
      </div>
    </div>
  )
}
