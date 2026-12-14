// Lightweight interactive SVG charts.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { money, moneyShort } from '../../shared/util';
import { t as tr } from '../../shared/i18n';

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const obs = useMemo(() => new ResizeObserver((e) => setW(Math.max(200, e[0].contentRect.width))), []);
  const set = (el: HTMLDivElement | null) => {
    if (ref.current) obs.unobserve(ref.current);
    (ref as any).current = el;
    if (el) obs.observe(el);
  };
  return [set, w] as const;
}

function niceMax(v: number) {
  if (v <= 0) return 100;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

export interface BarSeries { key: string; label: string; color: string }
export function BarChart({ data, series, height = 220, onPick, labelOf }: { data: Record<string, any>[]; series: BarSeries[]; height?: number; onPick?: (row: any) => void; labelOf: (row: any) => string }) {
  const [ref, w] = useSize();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 54, r: 8, t: 10, b: 26 };
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => Math.abs(d[s.key] || 0)))));
  const iw = w - pad.l - pad.r, ih = height - pad.t - pad.b;
  const gw = iw / Math.max(1, data.length);
  const bw = Math.max(3, Math.min(22, (gw * 0.72) / series.length));
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg width={w} height={height} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={w - pad.r} y1={pad.t + ih * (1 - t)} y2={pad.t + ih * (1 - t)} stroke="var(--line-2)" />
            <text x={pad.l - 8} y={pad.t + ih * (1 - t) + 4} textAnchor="end" fontSize="10.5" fill="var(--muted)">{moneyShort(max * t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x0 = pad.l + gw * i + (gw - bw * series.length - 2 * (series.length - 1)) / 2;
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onClick={() => onPick?.(d)} style={{ cursor: onPick ? 'pointer' : 'default' }}>
              <rect x={pad.l + gw * i} y={pad.t} width={gw} height={ih} fill={hover === i ? 'var(--hover)' : 'transparent'} rx={6} />
              {series.map((s, j) => {
                const v = Math.abs(d[s.key] || 0);
                const h = (v / max) * ih;
                return <rect key={s.key} x={x0 + j * (bw + 2)} y={pad.t + ih - h} width={bw} height={Math.max(0, h)} rx={Math.min(4, bw / 2)} fill={s.color} style={{ transition: 'height .5s, y .5s' }} />;
              })}
              <text x={pad.l + gw * i + gw / 2} y={height - 8} textAnchor="middle" fontSize="10.5" fill="var(--muted)">{labelOf(d)}</text>
            </g>
          );
        })}
      </svg>
      {hover != null && data[hover] && (
        <div className="chart-tip" style={{ left: Math.min(w - 190, pad.l + gw * hover + gw / 2 + 8), top: 6 }}>
          <b>{labelOf(data[hover])}</b>
          {series.map((s) => <div key={s.key}><span style={{ color: s.color }}>●</span> {s.label}: <b className="money">{money(data[hover][s.key] || 0)}</b></div>)}
        </div>
      )}
    </div>
  );
}

export function LineChart({ points, height = 200, marks, extra }: { points: { x: number; label: string; a?: number; f?: number }[]; height?: number; marks?: { x: number; label: string }[]; extra?: ReactNode }) {
  const [ref, w] = useSize();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 58, r: 10, t: 12, b: 24 };
  const vals = points.flatMap((p) => [p.a, p.f].filter((v): v is number => v != null));
  let min = Math.min(0, ...vals), max = Math.max(1, ...vals);
  const span = niceMax(max - min);
  max = min + span; if (min < 0) { min = -niceMax(-min); }
  const iw = w - pad.l - pad.r, ih = height - pad.t - pad.b;
  const xs = (i: number) => pad.l + (points.length <= 1 ? 0 : (i / (points.length - 1)) * iw);
  const ys = (v: number) => pad.t + ih - ((v - min) / (max - min || 1)) * ih;
  const path = (key: 'a' | 'f') => points.map((p, i) => (p[key] == null ? null : `${xs(i)},${ys(p[key]!)}`)).filter(Boolean).map((s, i) => (i ? 'L' : 'M') + s).join(' ');
  const area = (() => {
    const idx = points.map((p, i) => (p.a != null ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return '';
    return `M${xs(idx[0])},${ys(min > 0 ? min : 0)} ` + idx.map((i) => `L${xs(i)},${ys(points[i].a!)}`).join(' ') + ` L${xs(idx[idx.length - 1])},${ys(min > 0 ? min : 0)} Z`;
  })();
  const ticks = [0, 0.5, 1].map((t) => min + (max - min) * t);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg width={w} height={height} onMouseMove={(e) => {
        const r = (e.currentTarget as SVGElement).getBoundingClientRect();
        const i = Math.round(((e.clientX - r.left - pad.l) / iw) * (points.length - 1));
        setHover(Math.max(0, Math.min(points.length - 1, i)));
      }} onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="gfArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#7c5cff" stopOpacity="0.28" /><stop offset="1" stopColor="#7c5cff" stopOpacity="0" /></linearGradient>
        </defs>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={w - pad.r} y1={ys(t)} y2={ys(t)} stroke="var(--line-2)" />
            <text x={pad.l - 8} y={ys(t) + 4} textAnchor="end" fontSize="10.5" fill="var(--muted)">{moneyShort(t)}</text>
          </g>
        ))}
        {min < 0 && <line x1={pad.l} x2={w - pad.r} y1={ys(0)} y2={ys(0)} stroke="var(--neg)" strokeDasharray="3 3" opacity={0.6} />}
        {area && <path d={area} fill="url(#gfArea)" />}
        <path d={path('a')} fill="none" stroke="#6d4aff" strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
        <path d={path('f')} fill="none" stroke="#6d4aff" strokeWidth={2} strokeDasharray="5 5" opacity={0.6} />
        {marks?.map((m) => <g key={m.x + m.label}><line x1={xs(m.x)} x2={xs(m.x)} y1={pad.t} y2={pad.t + ih} stroke="var(--brand)" opacity={0.35} /><text x={xs(m.x) + 4} y={pad.t + 10} fontSize="10" fill="var(--brand)">{m.label}</text></g>)}
        {points.map((p, i) => (i % Math.ceil(points.length / 10) === 0 || i === points.length - 1) && <text key={i} x={xs(i)} y={height - 6} textAnchor="middle" fontSize="10.5" fill="var(--muted)">{p.label}</text>)}
        {hover != null && <g><line x1={xs(hover)} x2={xs(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--muted)" opacity={0.4} />
          {(points[hover].a ?? points[hover].f) != null && <circle cx={xs(hover)} cy={ys((points[hover].a ?? points[hover].f)!)} r={4.5} fill="#6d4aff" stroke="var(--panel)" strokeWidth={2} />}</g>}
      </svg>
      {hover != null && (
        <div className="chart-tip" style={{ left: Math.min(w - 170, xs(hover) + 10), top: 4 }}>
          <b>{points[hover].label}</b>
          {points[hover].a != null && <div>{tr('Факт:')}{' '}<b className="money">{money(points[hover].a!)}</b></div>}
          {points[hover].f != null && points[hover].a == null && <div>{tr('Прогноз:')}{' '}<b className="money">{money(points[hover].f!)}</b></div>}
        </div>
      )}
      {extra}
    </div>
  );
}

export function Donut({ items, size = 180, center, onPick }: { items: { id: string; label: string; value: number; color: string }[]; size?: number; center?: ReactNode; onPick?: (id: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = items.reduce((a, x) => a + x.value, 0) || 1;
  const r = size / 2 - 12, c = 2 * Math.PI * r;
  let acc = 0;
  const h = items.find((x) => x.id === hover);
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--bg-2)" strokeWidth={18} />
        {items.map((x) => {
          const len = (x.value / total) * c;
          const el = <circle key={x.id} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={x.color} strokeWidth={hover === x.id ? 22 : 18}
            strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={-acc} style={{ transition: 'stroke-width .2s', cursor: onPick ? 'pointer' : 'default' }}
            onMouseEnter={() => setHover(x.id)} onMouseLeave={() => setHover(null)} onClick={() => onPick?.(x.id)} />;
          acc += len;
          return el;
        })}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center', pointerEvents: 'none', padding: 30 }}>
        {h ? <div><div className="small muted ell1" style={{ maxWidth: size - 60 }}>{h.label}</div><b className="money" style={{ fontSize: 16 }}>{money(h.value)}</b><div className="small muted">{Math.round((h.value / total) * 100)}%</div></div> : center}
      </div>
    </div>
  );
}

export function Spark({ values, color = '#6d4aff', w = 90, h = 28 }: { values: number[]; color?: string; w?: number; h?: number }) {
  if (values.length < 2) return null;
  const min = Math.min(...values), max = Math.max(...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 3 - ((v - min) / (max - min || 1)) * (h - 6)}`).join(' ');
  return <svg width={w} height={h}><polyline points={pts} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" /></svg>;
}
