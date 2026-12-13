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

      <Widget size="wide" title="Liability">
        <RingGauges slices={liability} palette="liability" />
      </Widget>
      <Widget size="wide" title="Status">
        <RingGauges slices={status} palette="status" />
      </Widget>

      <Widget size="wide" title="Arrivals by hour">
        <ArrivalsChart claims={claims} />
      </Widget>
      <Widget size="wide" title="Top causes">
        <BarList total={claims.length} rows={countBy(claims, (c) => c.decision?.cause_code ?? c.recommendation?.cause_code ?? "Not assessed")} />
      </Widget>
      <Widget size="wide" title="Hotspots">
        <BarList total={claims.length} rows={countBy(claims, (c) => c.area)} />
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

const percent = (value: number, total: number) => (total ? Math.round((value / total) * 100) : 0);

/**
 * Apple Batteries-widget style: one ring per group, filled to its share of all
 * claims, with the count inside and the percentage and name underneath.
 */
function RingGauges({ slices, palette }: { slices: Slice[]; palette: "liability" | "status" }) {
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const radius = 19;
  const circumference = 2 * Math.PI * radius;
  return (
    <ul className="rings" role="img" aria-label={slices.map((s) => `${s.label}: ${s.value}, ${percent(s.value, total)}%`).join("; ")}>
      {slices.map((s) => {
        const share = total ? s.value / total : 0;
        return (
          <li key={s.key} title={`${s.label}: ${s.value} of ${total}`}>
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <circle cx="24" cy="24" r={radius} className="ring-track" />
              {share > 0 && (
                <circle cx="24" cy="24" r={radius} className={`ring-fill fill-${palette}-${s.key}`}
                  strokeDasharray={`${Math.max(0.01, share) * circumference} ${circumference}`} />
              )}
              <text x="24" y="24" className="ring-count">{s.value}</text>
            </svg>
            <strong className="ring-percent">{percent(s.value, total)}%</strong>
            <small className="muted">{s.label}</small>
          </li>
        );
      })}
    </ul>
  );
}

/** Batteries-list style: name and count over a thick rounded "charge" bar, longest first. */
function BarList({ rows, total }: { rows: Slice[]; total: number }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="bar-list">
      {rows.map((r) => (
        <li key={r.key} title={`${r.label}: ${r.value} of ${total} claims`}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-value">
            <strong>{r.value}</strong> <small className="muted">{percent(r.value, total)}%</small>
          </span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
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
          return (
            <g key={hour} onMouseEnter={() => setHovered(hour)} onMouseLeave={() => setHovered(null)}>
              <rect x={i * slot} y={0} width={slot} height={height} fill="transparent" />
              {n > 0 && (
                // Capsule column (rounded at both ends), at least as tall as it is wide.
                <rect
                  className={`chart-bar${hovered === hour ? " is-hovered" : ""}`}
                  x={x} y={plotBottom - Math.max(barHeight, barWidth)} width={barWidth} height={Math.max(barHeight, barWidth)}
                  rx={barWidth / 2}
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
