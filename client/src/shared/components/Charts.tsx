// shared/components/Graficos.tsx — gráficos simples em SVG (sem bibliotecas): barras verticais e horizontais.
import { useState } from 'react';
import { money, moneyShort } from '@/shared/utils/formatting';

interface Series {
    name: string;
    color: string;
}
interface Point {
    label: string;
    hint?: string;
    values: number[];
}

/** Barras verticais agrupadas (ex.: faturação e ganho por dia). */
export function Bars({
    points,
    series,
    height = 200,
    labelsEach = 1,
}: {
    points: Point[];
    series: Series[];
    height?: number;
    labelsEach?: number;
}) {
    const [focus, setFocus] = useState<number | null>(null);
    const L = 640,
        left = 44,
        base = height - 22,
        top = 8;
    const max = Math.max(1, ...points.flatMap((p) => p.values));
    const step = niceMax(max);
    const larg = (L - left) / Math.max(1, points.length);
    const bar = Math.max(2, Math.min(26, (larg * 0.72) / series.length));
    const y = (v: number) => base - (v / step) * (base - top);
    const lines = [0, 0.25, 0.5, 0.75, 1].map((f) => f * step);
    const p = focus !== null ? points[focus] : null;
    return (
        <div className="grafico">
            <svg viewBox={`0 0 ${L} ${height}`} onMouseLeave={() => setFocus(null)}>
                {lines.map((v) => (
                    <g key={v}>
                        <line className="grelha" x1={left} x2={L} y1={y(v)} y2={y(v)} />
                        <text className="eixo" x={left - 6} y={y(v) + 3} textAnchor="end">
                            {moneyShort(v)}
                        </text>
                    </g>
                ))}
                {points.map((pt, i) => {
                    const x0 = left + i * larg + (larg - bar * series.length) / 2;
                    return (
                        <g key={i} onMouseEnter={() => setFocus(i)}>
                            <rect
                                x={left + i * larg}
                                y={top}
                                width={larg}
                                height={base - top}
                                fill={focus === i ? 'rgba(0,0,0,.035)' : 'transparent'}
                            />
                            {pt.values.map((v, s) => (
                                <rect
                                    key={s}
                                    x={x0 + s * bar}
                                    y={y(Math.max(v, 0))}
                                    width={bar - 1}
                                    height={Math.max(0, base - y(Math.max(v, 0)))}
                                    rx={Math.min(3, bar / 3)}
                                    fill={series[s].color}
                                />
                            ))}
                            {i % labelsEach === 0 && (
                                <text className="eixo" x={left + i * larg + larg / 2} y={height - 6} textAnchor="middle">
                                    {pt.label}
                                </text>
                            )}
                        </g>
                    );
                })}
            </svg>
            <div className="linha entre" style={{ minHeight: 22, marginTop: 4 }}>
                <div className="legenda">
                    {series.map((s) => (
                        <span key={s.name}>
                            <i style={{ background: s.color }} />
                            {s.name}
                        </span>
                    ))}
                </div>
                {p && (
                    <div className="fraco num">
                        {p.hint || p.label}: {series.map((s, k) => `${s.name} ${money(p.values[k])}`).join(' · ')}
                    </div>
                )}
            </div>
        </div>
    );
}

/** Barras horizontais com nome, barra e valor (top produtos, formas de pagamento…). */
export function BarsH({
    items,
    formatting = money,
}: {
    items: { name: string; value: number; color?: string; extra?: string }[];
    formatting?: (n: number) => string;
}) {
    const max = Math.max(1, ...items.map((i) => i.value));
    return (
        <div>
            {items.map((i, k) => (
                <div className="barrah" key={k}>
                    <span className="nome" title={i.name}>
                        {i.name}
                        {i.extra && <span className="fraco"> · {i.extra}</span>}
                    </span>
                    <span className="trilho">
                        <span className="enchimento" style={{ width: `${(i.value / max) * 100}%`, background: i.color }} />
                    </span>
                    <b className="num">{formatting(i.value)}</b>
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
