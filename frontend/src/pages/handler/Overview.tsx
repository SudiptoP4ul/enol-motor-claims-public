import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { currentLiability, LIABILITY_LABEL, type HandlerClaim, type Liability } from "../../lib/api";
import { formatMoney, STATUS_TEXT } from "./format";

interface Slice {
  key: string;
  label: string;
  value: number;
}

/** The side panel: headline numbers, liability and status mix, arrivals by hour, top causes and areas. */
export function Overview({ claims }: { claims: HandlerClaim[] }) {
  const open = claims.filter((c) => c.status !== "decided");
  const openValue = open.reduce((sum, c) => sum + Number(c.estimated_repair_cost_gbp ?? 0), 0);

  const metrics = [
    { key: "high", label: "High priority", value: open.filter((c) => c.priority_band === "High").length },
    { key: "uncertain", label: "Uncertain", value: open.filter((c) => c.uncertain).length },
    { key: "decided", label: "Decided", value: claims.length - open.length },
  ];

  const liability: Slice[] = (["fault", "nonfault", "split"] as Liability[]).map((l) => ({
    key: l,
    label: LIABILITY_LABEL[l],
    value: claims.filter((c) => currentLiability(c) === l).length,
  }));
  const status: Slice[] = (["new", "in_review", "decided"] as const).map((s) => ({
    key: s,
    label: STATUS_TEXT[s],
    value: claims.filter((c) => c.status === s).length,
  }));

  return (
    <div className="overview widgets">
      <Widget size="wide" title="Workload">
        <div className="overview-hero">
          <span className="hero-number">{open.length}</span>
          <span className="hero-text">
            <strong>open claims</strong>
            <span className="muted">{formatMoney(String(openValue))} estimated repair</span>
          </span>
        </div>
      </Widget>

      {metrics.map((m) => (
        <Widget key={m.key} size="mini">
          <strong className="mini-value">{m.value}</strong>
          <small className="muted">{m.label}</small>
        </Widget>
      ))}

      <Widget size="small" title="Liability">
        <Donut slices={liability} palette="liability" />
      </Widget>
      <Widget size="small" title="Status">
        <Donut slices={status} palette="status" />
      </Widget>

      <Widget size="wide" title="Arrivals by hour">
        <ArrivalsChart claims={claims} />
      </Widget>
      <Widget size="wide" title="Top causes">
        <BarList rows={countBy(claims, (c) => c.decision?.cause_code ?? c.recommendation?.cause_code ?? "Not assessed")} />
      </Widget>
      <Widget size="wide" title="Hotspots">
        <BarList rows={countBy(claims, (c) => c.area)} />
      </Widget>
    </div>
  );
}

/** Tilt at most this many degrees towards the pointer. */
const TILT_DEG = 10;

/**
 * An Apple-style widget card. With a mouse it tilts gently towards the pointer,
 * with a light sheen that follows it (see .widget in Handler.css). Touch screens
 * and "reduce motion" get a still card.
 */
function Widget({ size, title, children }: { size: "mini" | "small" | "wide"; title?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  const tilt = (event: PointerEvent<HTMLElement>) => {
    const card = ref.current;
    if (event.pointerType !== "mouse" || !card) return;
    const box = card.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width; // 0..1 across
    const y = (event.clientY - box.top) / box.height; // 0..1 down
    card.style.setProperty("--tilt-x", `${(0.5 - y) * TILT_DEG}deg`);
    card.style.setProperty("--tilt-y", `${(x - 0.5) * TILT_DEG}deg`);
    card.style.setProperty("--glare-x", `${x * 100}%`);
    card.style.setProperty("--glare-y", `${y * 100}%`);
  };
  const settle = () => {
    ["--tilt-x", "--tilt-y", "--glare-x", "--glare-y"].forEach((name) => ref.current?.style.removeProperty(name));
  };

  return (
    <section ref={ref} className={`widget widget-${size}`} onPointerMove={tilt} onPointerLeave={settle}>
      {title && <h3>{title}</h3>}
      {children}
    </section>
  );
}

/** Counts per group, largest first, top five. */
function countBy(claims: HandlerClaim[], key: (c: HandlerClaim) => string): Slice[] {
  const counts = new Map<string, number>();
  claims.forEach((c) => counts.set(key(c), (counts.get(key(c)) ?? 0) + 1));
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([label, value]) => ({ key: label, label, value }));
}

/** A ring chart with a 2px gap between parts; the centre shows the total or the hovered part. */
function Donut({ slices, palette }: { slices: Slice[]; palette: "liability" | "status" }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const gap = slices.filter((s) => s.value > 0).length > 1 ? 2 : 0;
  const focus = slices.find((s) => s.key === hovered);

  let offset = 0;
  const arcs = slices.map((s) => {
    const length = total ? (s.value / total) * circumference : 0;
    const arc = { ...s, length, start: offset };
    offset += length;
    return arc;
  });

  return (
    <div className="donut">
      <svg viewBox="0 0 100 100" role="img" aria-label={slices.map((s) => `${s.label} ${s.value}`).join(", ")}>
        <circle cx="50" cy="50" r={radius} className="donut-track" />
        {arcs.filter((a) => a.value > 0).map((a) => (
          <circle
            key={a.key}
            cx="50"
            cy="50"
            r={radius}
            className={`donut-arc fill-${palette}-${a.key}${hovered && hovered !== a.key ? " is-dim" : ""}`}
            strokeDasharray={`${Math.max(0.5, a.length - gap)} ${circumference}`}
            strokeDashoffset={-a.start}
            onMouseEnter={() => setHovered(a.key)}
            onMouseLeave={() => setHovered(null)}
          />
        ))}
        <text x="50" y="49" textAnchor="middle" className="donut-value">{focus ? focus.value : total}</text>
        <text x="50" y="62" textAnchor="middle" className="donut-label">{focus ? focus.label : "claims"}</text>
      </svg>
      <ul className="legend">
        {slices.map((s) => (
          <li key={s.key} onMouseEnter={() => setHovered(s.key)} onMouseLeave={() => setHovered(null)}>
            <span className={`swatch fill-${palette}-${s.key}`} aria-hidden="true" />
            <span>{s.label}</span>
            <strong>{s.value}</strong>
            <small className="muted">{total ? Math.round((s.value / total) * 100) : 0}%</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Horizontal bars, one hue, each labelled with its count. */
function BarList({ rows }: { rows: Slice[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="bar-list">
      {rows.map((r) => (
        <li key={r.key} title={`${r.label}: ${r.value}`}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <strong className="bar-value">{r.value}</strong>
        </li>
      ))}
    </ul>
  );
}

/** Column chart of arrivals per hour (local time), with a hover tooltip and a hidden table. */
function ArrivalsChart({ claims }: { claims: HandlerClaim[] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const counts = new Array(24).fill(0) as number[];
  claims.forEach((c) => (counts[new Date(c.enol_timestamp).getHours()] += 1));

  const used = counts.map((n, hour) => ({ hour, n })).filter((h) => h.n > 0);
  const first = used.length ? Math.max(0, used[0].hour - 1) : 8;
  const last = used.length ? Math.min(23, used[used.length - 1].hour + 1) : 18;
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const max = Math.max(1, ...counts);

  const width = 320;
  const height = 120;
  const plotTop = 8;
  const plotBottom = height - 20;
  const slot = width / hours.length;
  const barWidth = Math.max(4, slot - 4);

  return (
    <div className="arrivals">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Claims received per hour of the day">
        <line x1="0" x2={width} y1={plotBottom} y2={plotBottom} className="chart-axis" />
        {hours.map((hour, i) => {
          const n = counts[hour];
          const barHeight = ((plotBottom - plotTop) * n) / max;
          const x = i * slot + (slot - barWidth) / 2;
          const r = Math.min(4, barWidth / 2, barHeight);
          return (
            <g key={hour} onMouseEnter={() => setHovered(hour)} onMouseLeave={() => setHovered(null)}>
              <rect x={i * slot} y={0} width={slot} height={height} fill="transparent" />
              {n > 0 && (
                <path
                  className={`chart-bar${hovered === hour ? " is-hovered" : ""}`}
                  d={`M${x},${plotBottom} V${plotBottom - barHeight + r} q0,-${r} ${r},-${r} h${barWidth - 2 * r} q${r},0 ${r},${r} V${plotBottom} Z`}
                />
              )}
              {i % 3 === 0 && (
                <text x={i * slot + slot / 2} y={height - 5} textAnchor="middle" className="chart-label">
                  {String(hour).padStart(2, "0")}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hovered !== null && (
        <div className="chart-tooltip" role="status">
          {String(hovered).padStart(2, "0")}:00 · <strong>{counts[hovered]}</strong>
        </div>
      )}
      <table className="visually-hidden">
        <caption>Claims received per hour</caption>
        <tbody>
          {hours.map((h) => (
            <tr key={h}>
              <th>{h}:00</th>
              <td>{counts[h]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
