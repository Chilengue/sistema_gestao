// shared/components/Charts.tsx — simple SVG charts (no libraries): vertical and horizontal bars.
import { useState } from 'react';
import { money, shortMoney } from '@/shared/utils/format';

interface Series { name: string; color: string }
interface Point { label: string; hint?: string; amounts: number[] }

/** Grouped vertical bars (e.g. revenue and profit per day). */
export function BarChart({ points, series, height = 200, labelsEach = 1 }: { points: Point[]; series: Series[]; height?: number; labelsEach?: number }) {
    const [focus, setFocus] = useState<number | null>(null);
    const L = 640, left = 44, base = height - 22, top = 8;
    const max = Math.max(1, ...points.flatMap((p) => p.amounts));
    const step = niceMax(max);
    const width = (L - left) / Math.max(1, points.length);
    const bar = Math.max(2, Math.min(26, (width * 0.72) / series.length));
    const y = (v: number) => base - (v / step) * (base - top);
    const lines = [0, 0.25, 0.5, 0.75, 1].map((f) => f * step);
    const p = focus !== null ? points[focus] : null;
    return (
        <div className="grafico">
            <svg viewBox={`0 0 ${L} ${height}`} onMouseLeave={() => setFocus(null)}>
                {lines.map((v) => (
                    <g key={v}>
                        <line className="grelha" x1={left} x2={L} y1={y(v)} y2={y(v)} />
                        <text className="eixo" x={left - 6} y={y(v) + 3} textAnchor="end">{shortMoney(v)}</text>
                    </g>
                ))}
                {points.map((pt, i) => {
                    const x0 = left + i * width + (width - bar * series.length) / 2;
                    return (
                        <g key={i} onMouseEnter={() => setFocus(i)}>
                            <rect x={left + i * width} y={top} width={width} height={base - top} fill={focus === i ? 'rgba(0,0,0,.035)' : 'transparent'} />
                            {pt.amounts.map((v, s) => (
                                <rect key={s} x={x0 + s * bar} y={y(Math.max(v, 0))} width={bar - 1} height={Math.max(0, base - y(Math.max(v, 0)))}
                                      rx={Math.min(3, bar / 3)} fill={series[s].color} />
                            ))}
                            {i % labelsEach === 0 && <text className="eixo" x={left + i * width + width / 2} y={height - 6} textAnchor="middle">{pt.label}</text>}
                        </g>
                    );
                })}
            </svg>
            <div className="linha entre" style={{ minHeight: 22, marginTop: 4 }}>
                <div className="legenda">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>
                {p && <div className="fraco num">{p.hint || p.label}: {series.map((s, k) => `${s.name} ${money(p.amounts[k])}`).join(' · ')}</div>}
            </div>
        </div>
    );
}

/** Horizontal bars with name, bar and value (top products, payment methods…). */
export function HorizontalBarChart({ items, format = money }: { items: { name: string; amount: number; color?: string; extra?: string }[]; format?: (n: number) => string }) {
    const max = Math.max(1, ...items.map((i) => i.amount));
    return (
        <div>
            {items.map((i, k) => (
                <div className="barrah" key={k}>
                    <span className="nome" title={i.name}>{i.name}{i.extra && <span className="fraco"> · {i.extra}</span>}</span>
                    <span className="trilho"><span className="enchimento" style={{ width: `${(i.amount / max) * 100}%`, background: i.color }} /></span>
                    <b className="num">{format(i.amount)}</b>
                </div>
            ))}
        </div>
    );
}

function niceMax(v: number) {
    const e = Math.pow(10, Math.floor(Math.log10(v)));
    const f = v / e;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
}
