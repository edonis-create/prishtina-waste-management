import {
  AreaChart,
  Area,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  BarChart,
  Bar,
} from "recharts";
import type { State } from "../types";
import { clock, colors, fillStatus, fmt } from "../types";
export function Analytics({ s }: { s: State }) {
  const areas = s.areas.map((area) => {
    const bins = s.bins.filter((b) => b.area === area);
    return {
      name: area,
      value: Math.round(bins.reduce((n, b) => n + b.fill, 0) / bins.length),
    };
  });
  const statuses = Object.keys(colors)
    .reverse()
    .map((name) => ({
      name,
      n: s.bins.filter((b) => fillStatus(b) === name).length,
      c: colors[name],
    }));
  const trend = s.trend.map((t) => ({ ...t, label: clock(t.ts) }));
  return (
    <div className="analytics-grid">
      <section className="card">
        <div className="card-head">
          <h2>Fill distribution</h2>
          <span className="muted">Containers</span>
        </div>
        <div className="card-pad">
          <div className="distribution">
            {statuses.map((d) => (
              <span
                key={d.name}
                style={{
                  width: (d.n / s.bins.length) * 100 + "%",
                  background: d.c,
                }}
              />
            ))}
          </div>
          {statuses.map((d) => (
            <div className="metric-line" key={d.name}>
              <span>
                <i className="swatch" style={{ background: d.c }} />
                {d.name}
              </span>
              <strong>{d.n}</strong>
            </div>
          ))}
        </div>
      </section>
      <section className="card">
        <div className="card-head">
          <h2>Neighborhood fill</h2>
          <span className="muted">Average %</span>
        </div>
        <div className="chart">
          <ResponsiveContainer>
            <BarChart
              layout="vertical"
              data={areas}
              margin={{ left: 0, right: 15 }}
            >
              <XAxis type="number" domain={[0, 100]} hide />
              <YAxis
                type="category"
                dataKey="name"
                width={98}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11 }}
              />
              <Tooltip />
              <Bar
                dataKey="value"
                name="Average fill %"
                fill="#47a48c"
                radius={[0, 4, 4, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section className="card">
        <div className="card-head">
          <h2>Collection activity</h2>
          <span className="muted">Simulated hours</span>
        </div>
        <div className="chart">
          <ResponsiveContainer>
            <AreaChart data={trend} margin={{ left: -24, right: 14 }}>
              <CartesianGrid strokeDasharray="3 4" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Area
                type="monotone"
                dataKey="collections"
                name="Collections"
                stroke="#22876c"
                fill="#d3eadf"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
export function LatencyChart({
  data,
  a = "4G-like",
  b = "5G-like",
}: {
  data: Record<string, number | null>[];
  a?: string;
  b?: string;
}) {
  return (
    <div className="chart">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ left: -10, right: 16 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 4" />
          <XAxis dataKey="index" tick={{ fontSize: 11 }} />
          <YAxis unit="ms" tick={{ fontSize: 11 }} />
          <Tooltip formatter={(v) => fmt(Number(v)) + " ms"} />
          <Line
            type="linear"
            dataKey={a}
            stroke="#7c70b3"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
          <Line
            type="linear"
            dataKey={b}
            stroke="#17896d"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
