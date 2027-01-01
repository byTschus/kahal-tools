import { tr } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';

/** Gestapeltes Säulendiagramm (SVG, ohne Abhängigkeiten); die Säulen füllen die verfügbare Breite */
export interface BarSeries {
  key: string;
  label: string;
  color: string;
}

export interface BarDatum {
  label: string;
  /** Zusätzlicher Name im Hinweistext */
  title?: string;
  values: Record<string, number>;
}

const LEFT = 40;
const MIN_SLOT = 10;

export function BarChart({
  data,
  series,
  height = 240,
  selected = -1,
  onSelect,
}: {
  data: BarDatum[];
  series: BarSeries[];
  height?: number;
  selected?: number;
  onSelect?: (index: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  const empty = !data.length;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setAvailable(Math.floor(entry!.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [empty]);

  // Viele Werte und wenig Platz: zum neusten Wert rollen
  useEffect(() => {
    if (box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, [data.length, available]);

  if (empty) return <div className="empty">{tr('Keine Daten im gewählten Zeitraum')}</div>;
  const totals = data.map((d) => series.reduce((s, ser) => s + (d.values[ser.key] ?? 0), 0));
  const maxVal = Math.max(1, ...totals);
  const step = niceStep(maxVal);
  const top = Math.ceil(maxVal / step) * step;
  const slot = Math.max(MIN_SLOT, Math.min(120, (available - LEFT - 8) / data.length));
  const barW = Math.min(56, slot * 0.7);
  const width = Math.max(available, LEFT + data.length * slot + 8);
  // Beschriftungen nur so dicht, wie sie lesbar sind
  const every = Math.max(1, Math.ceil(34 / slot));
  const tilted = slot * every < 62;
  const bottom = tilted ? 46 : 26;
  const plotH = height - bottom - 10;
  const y = (v: number) => 10 + plotH - (v / top) * plotH;
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="chart" ref={box}>
        {available > 0 && (
          <svg width={width} height={height} role="img" aria-label={tr('{value} für {n} Einträge', { value: series.map((s) => s.label).join(', '), n: data.length })}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={LEFT} x2={width} y1={y(t)} y2={y(t)} stroke="var(--border)" />
                <text x={LEFT - 6} y={y(t) + 4} textAnchor="end">
                  {t}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const center = LEFT + 4 + slot * (i + 0.5);
              let acc = 0;
              return (
                <g key={i} className={onSelect ? 'bar clickable' : 'bar'} onClick={() => onSelect?.(i)}>
                  <title>
                    {`${d.label}${d.title ? ` ${d.title}` : ''}: ${series.map((s) => `${s.label} ${d.values[s.key] ?? 0}`).join(', ')} (${tr('Total')} ${totals[i]})`}
                  </title>
                  <rect className={`bar-hit ${i === selected ? 'selected' : ''}`} x={center - slot / 2} y={6} width={slot} height={plotH + 8} rx={4} />
                  {series.map((s) => {
                    const v = d.values[s.key] ?? 0;
                    const y1 = y(acc + v);
                    const h = y(acc) - y1;
                    acc += v;
                    return v > 0 ? <rect key={s.key} x={center - barW / 2} y={y1} width={barW} height={Math.max(0, h - 1)} style={{ fill: s.color }} rx={3} /> : null;
                  })}
                  {(data.length - 1 - i) % every === 0 &&
                    (tilted ? (
                      <text x={center} y={height - bottom + 14} textAnchor="end" transform={`rotate(-40 ${center} ${height - bottom + 14})`}>
                        {d.label}
                      </text>
                    ) : (
                      <text x={center} y={height - bottom + 18} textAnchor="middle">
                        {d.label}
                      </text>
                    ))}
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <div className="legend">
        {series.map((s) => (
          <span key={s.key} style={{ ['--c' as string]: s.color }}>
            {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function niceStep(max: number) {
  const raw = max / 5;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return Math.max(1, (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow);
}
