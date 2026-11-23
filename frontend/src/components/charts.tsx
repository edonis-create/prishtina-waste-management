import type { ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const axis = { fontSize: 11, fill: "var(--muted)" };
const grid = <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 4" />;
const tip = {
  contentStyle: {
    borderRadius: 8,
    border: "1px solid var(--line)",
    boxShadow: "0 6px 20px rgba(15,40,45,.12)",
    fontSize: 12,
  },
};

export interface Series {
  key: string;
  name: string;
  color: string;
  type?: "line" | "bar" | "area";
  axis?: "left" | "right";
}

export function TimeChart({
  data,
  series,
  x = "label",
  height = 240,
  unit,
  rightUnit,
  format,
  legend = true,
  domain,
}: {
  data: Record<string, unknown>[];
  series: Series[];
  x?: string;
  height?: number;
  unit?: string;
  rightUnit?: string;
  format?: (v: number, key: string) => ReactNode;
  legend?: boolean;
  domain?: [number, number];
}) {
  const right = series.some((s) => s.axis === "right");
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 8, right: right ? 0 : 12, left: -8, bottom: 0 }}>
          {grid}
          <XAxis dataKey={x} tick={axis} tickLine={false} axisLine={false} minTickGap={18} />
          <YAxis yAxisId="left" tick={axis} tickLine={false} axisLine={false} unit={unit} domain={domain} width={52} />
          {right && (
            <YAxis yAxisId="right" orientation="right" tick={axis} tickLine={false} axisLine={false} unit={rightUnit} width={52} />
          )}
          <Tooltip
            {...tip}
            formatter={(v, name, item) =>
              format && typeof v === "number" ? format(v, String(item.dataKey)) : (v as ReactNode)
            }
          />
          {legend && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s) =>
            s.type === "bar" ? (
              <Bar key={s.key} yAxisId={s.axis ?? "left"} dataKey={s.key} name={s.name} fill={s.color} radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            ) : s.type === "area" ? (
              <Area key={s.key} yAxisId={s.axis ?? "left"} dataKey={s.key} name={s.name} stroke={s.color} fill={s.color} fillOpacity={0.12} strokeWidth={2} type="monotone" isAnimationActive={false} connectNulls />
            ) : (
              <Line key={s.key} yAxisId={s.axis ?? "left"} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} type="monotone" isAnimationActive={false} connectNulls />
            ),
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Sparkline({
  data,
  dataKey,
  color = "var(--brand)",
  height = 44,
}: {
  data: Record<string, unknown>[];
  dataKey: string;
  color?: string;
  height?: number;
}) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
          <Area dataKey={dataKey} stroke={color} fill={color} fillOpacity={0.15} strokeWidth={1.8} type="monotone" dot={false} isAnimationActive={false} connectNulls />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function HBar({
  data,
  dataKey,
  nameKey,
  color = "var(--brand)",
  height = 240,
  unit,
}: {
  data: Record<string, unknown>[];
  dataKey: string;
  nameKey: string;
  color?: string;
  height?: number;
  unit?: string;
}) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
          <XAxis type="number" hide unit={unit} />
          <YAxis type="category" dataKey={nameKey} tick={axis} tickLine={false} axisLine={false} width={118} />
          <Tooltip {...tip} cursor={{ fill: "var(--hover)" }} />
          <Bar dataKey={dataKey} fill={color} radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LineSeries({
  data,
  series,
  height = 220,
  x = "index",
}: {
  data: Record<string, unknown>[];
  series: Series[];
  height?: number;
  x?: string;
}) {
  // Values in milliseconds; a log axis keeps fast and slow profiles readable together.
  const values = data.flatMap((d) => series.map((s) => d[s.key])).filter((v): v is number => typeof v === "number" && v > 0);
  const log = values.length > 0 && Math.max(...values) / Math.min(...values) > 30;
  const tick = (v: number) => (v >= 1000 ? +(v / 1000).toFixed(1) + " s" : +v.toFixed(1) + " ms");
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
          {grid}
          <XAxis dataKey={x} tick={axis} tickLine={false} axisLine={false} />
          <YAxis
            tick={axis}
            tickLine={false}
            axisLine={false}
            width={60}
            scale={log ? "log" : "auto"}
            domain={log ? ["auto", "auto"] : [0, "auto"]}
            allowDataOverflow={log}
            tickFormatter={tick}
          />
          <Tooltip {...tip} formatter={(v) => (typeof v === "number" ? tick(v) : (v as ReactNode))} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
          {series.map((s) => (
            <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={1.8} dot={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
