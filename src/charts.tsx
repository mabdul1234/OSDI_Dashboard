// Dashboard charts, drawn as plain SVG so no charting library has to load, in the Navy Blueprint data-viz and status tokens.
// They take counts the database already added up, so they cost the same for 50 proposals or 500,000.
// Each chart carries a visually hidden table of its numbers for screen readers.
import { dashed } from "./logic";
import { useEffect, useRef, useState } from "react";
import { SFAS, STATUSES, STATUS_TONES, TONES } from "./config";
import { stageLabels } from "./workflow-rules";
import { Stats } from "./store";

const INK = "var(--ink)";
const MUTED = "var(--ink2)";
const STAGE_BAR = "var(--info-solid)";   // the same blue as Active work in the Status Summary (these are all active)
const statusColor = (s: string) => TONES[STATUS_TONES[s]].solid;

/** Width of an element, kept up to date as the window resizes. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Donut of Active / Future Potential / Rejected with the total in the middle.
 * Angles: 0 = 12 o'clock, clockwise, in radians. Slices in POP_OUT are pushed outward. */
export function StatusDonut({ counts, total }: { counts: Record<string, number>; total: number }) {
  const size = 280, middle = size / 2, inner = 78, outer = 128, pad = 0.03;
  const POP_OUT: Record<string, number> = {};
  const point = (cx: number, cy: number, r: number, a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  let start = 0;
  const pieces = STATUSES.filter((s) => counts[s]).map((status) => {
    const sweep = (2 * Math.PI * counts[status]) / total;
    const halfway = start + sweep / 2;
    const push = POP_OUT[status] ?? 0;
    const piece = { status, n: counts[status], start, end: start + sweep,
      x: middle + push * Math.sin(halfway), y: middle - push * Math.cos(halfway) };
    start += sweep;
    return piece;
  });
  // Keep the biggest slice centered and move the rest by the same amount, so the total sits in the hole.
  const biggest = pieces.reduce((a, b) => (b.n > a.n ? b : a), pieces[0]);
  const shiftX = biggest ? biggest.x - middle : 0, shiftY = biggest ? biggest.y - middle : 0;

  const arc = (cx: number, cy: number, a0: number, a1: number) => {
    const full = pieces.length === 1;
    const s = full ? a0 : a0 + pad / 2, e = full ? a1 - 0.0001 : a1 - pad / 2;
    const large = e - s > Math.PI ? 1 : 0;
    const [x0, y0] = point(cx, cy, outer, s), [x1, y1] = point(cx, cy, outer, e);
    const [x2, y2] = point(cx, cy, inner, e), [x3, y3] = point(cx, cy, inner, s);
    return `M${x0},${y0} A${outer},${outer} 0 ${large} 1 ${x1},${y1} L${x2},${y2} A${inner},${inner} 0 ${large} 0 ${x3},${y3} Z`;
  };
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="donut" role="img" aria-label={`Status summary: ${STATUSES.map((s) => `${s} ${counts[s] ?? 0}`).join(", ")}`}>
      {pieces.map((p) => (
        <path key={p.status} d={arc(p.x - shiftX, p.y - shiftY, p.start, p.end)} style={{ fill: statusColor(p.status), stroke: statusColor(p.status) }} strokeWidth={1} strokeLinejoin="round">
          <title>{`${p.status}: ${p.n.toLocaleString()}`}</title>
        </path>
      ))}
      <text x={middle} y={middle - 10} textAnchor="middle" dominantBaseline="middle" fontSize={total >= 10000 ? 36 : 44} fontWeight={700} style={{ fill: INK }}>{total.toLocaleString()}</text>
      <text x={middle} y={middle + 26} textAnchor="middle" dominantBaseline="middle" fontSize={15} fontWeight={700} style={{ fill: MUTED }}>Work Items</text>
    </svg>
  );
}

/** Horizontal stacked bars: one bar per SFA, split into Active / Future Potential / Rejected. */
export function SfaStatusChart({ cells }: { cells: Stats["bySfaStatus"] }) {
  const [ref, width] = useWidth();
  const n = (sfa: string, status?: string) =>
    cells.filter((c) => c.sfa === sfa && (!status || c.status === status)).reduce((sum, c) => sum + c.n, 0);
  const shown = SFAS.filter((sfa) => n(sfa) > 0);
  const totals = shown.map((sfa) => n(sfa));
  const max = Math.max(1, ...totals) * 1.15; // room for the total at each bar's end
  const labelW = 90, rowH = 52, top = 30;
  const barW = Math.max(0, width - labelW - 8);
  const x = (v: number) => labelW + (v / max) * barW;
  return (
    <div ref={ref} className="chart">
      <div className="legend">
        {STATUSES.map((s) => <span key={s}><i style={{ background: statusColor(s) }} />{s}</span>)}
      </div>
      <table className="sr-only">
        <caption>Status of work per SFA</caption>
        <thead><tr><th scope="col">SFA</th>{STATUSES.map((s) => <th key={s} scope="col">{s}</th>)}<th scope="col">Total</th></tr></thead>
        <tbody>{shown.map((sfa, i) => (
          <tr key={sfa}><th scope="row">{sfa}</th>{STATUSES.map((s) => <td key={s}>{n(sfa, s)}</td>)}<td>{totals[i]}</td></tr>
        ))}</tbody>
      </table>
      {width > 0 && (
        <svg width={width} height={top - 30 + rowH * shown.length} aria-hidden="true">
          {shown.map((sfa, i) => {
            const y = top - 30 + i * rowH + rowH / 2;
            let start = 0;
            return (
              <g key={sfa}>
                <text x={labelW - 16} y={y} textAnchor="end" dominantBaseline="middle" fontSize={14} fontWeight={600} style={{ fill: MUTED }}>{sfa}</text>
                {STATUSES.map((s) => {
                  const count = n(sfa, s);
                  const x0 = x(start);
                  start += count;
                  return count ? (
                    <rect key={s} x={x0} y={y - 15} width={x(start) - x0} height={30} style={{ fill: statusColor(s), stroke: "var(--surface)" }} strokeWidth={2}>
                      <title>{`${sfa} · ${s}: ${count.toLocaleString()}`}</title>
                    </rect>
                  ) : null;
                })}
                <text x={x(totals[i]) + 8} y={y} dominantBaseline="middle" fontSize={16} fontWeight={700} style={{ fill: INK }}>{totals[i].toLocaleString()}</text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

/** Horizontal bars: how many active proposals sit at each stage. */
export function StageChart({ byStage }: { byStage: Stats["activeByStage"] }) {
  const [ref, width] = useWidth();
  const labels = stageLabels();
  const counts = labels.map((s) => byStage.find((b) => b.stage === s)?.n ?? 0);
  const max = Math.max(1, ...counts) * 1.15;
  const labelW = 210, rowH = 34;
  const barW = Math.max(0, width - labelW - 16);
  return (
    <div ref={ref} className="chart">
      <table className="sr-only">
        <caption>Active work by stage</caption>
        <tbody>{labels.map((stage, i) => <tr key={stage}><th scope="row">{dashed(stage)}</th><td>{counts[i]}</td></tr>)}</tbody>
      </table>
      {width > 0 && (
        <svg width={width} height={rowH * labels.length + 4} aria-hidden="true">
          {labels.map((stage, i) => {
            const y = i * rowH + rowH / 2 + 2;
            const w = (counts[i] / max) * barW;
            return (
              <g key={stage}>
                <text x={labelW - 16} y={y} textAnchor="end" dominantBaseline="middle" fontSize={13} style={{ fill: MUTED }}>{dashed(stage)}</text>
                {counts[i] > 0 && (
                  <rect x={labelW} y={y - 11} width={Math.max(w, 0)} height={22} rx={3} style={{ fill: STAGE_BAR }}>
                    <title>{`${dashed(stage)}: ${counts[i].toLocaleString()}`}</title>
                  </rect>
                )}
                <text x={labelW + w + 6} y={y} dominantBaseline="middle" fontSize={14} fontWeight={600} style={{ fill: INK }}>{counts[i].toLocaleString()}</text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
