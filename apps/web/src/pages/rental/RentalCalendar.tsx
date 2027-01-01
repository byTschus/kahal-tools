import { locale, tr } from '../../lib/i18n';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Empty, Spinner, Tabs } from '../../components/ui';
import { useApi } from '../../lib/api';
import { lanes, today } from '../../lib/rental';
import { usePref } from '../../lib/usePref';
import { period, type CalendarRental } from './shared';

interface Bar {
  rental: CalendarRental;
  startDate: string;
  endDate: string;
  label: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Monat als Zeitstrahl: pro Material (oder pro Vermietung) eine Zeile, Balken zeigen, wann es weg ist */
export function RentalCalendar({ onOpen }: { /** fehlt ohne Recht auf die Vermietungen */ onOpen?: (id: string) => void }) {
  const now = today();
  const [month, setMonth] = useState(now.slice(0, 7));
  const [by, setBy] = usePref<'material' | 'rental'>('rental.calendar', 'material');
  const [year, m] = month.split('-').map(Number) as [number, number];
  const count = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const first = `${month}-01`;
  const last = `${month}-${pad(count)}`;
  const { data, error, loading } = useApi<CalendarRental[]>(`/api/rental/calendar?from=${first}&to=${last}`);
  const move = (by: number) => setMonth(new Date(Date.UTC(year, m - 1 + by, 1)).toISOString().slice(0, 7));

  // Wo der Monat nicht ganz Platz hat (Handy): zur ersten laufenden oder kommenden Vermietung rollen
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroller.current;
    const next = data?.find((r) => r.endDate >= now) ?? data?.[0];
    const track = box?.querySelector<HTMLElement>('.timeline-track');
    if (!box || !next || !track) return;
    const day = next.startDate < first ? 0 : Number(next.startDate.slice(8)) - 1;
    box.scrollLeft = Math.max(0, day - 1) * (track.offsetWidth / count);
  }, [data, now, first, count]);

  const rows = new Map<string, { label: string; bars: Bar[] }>();
  for (const rental of data ?? []) {
    const { startDate, endDate } = rental;
    if (by === 'rental') rows.set(rental.id, { label: rental.title, bars: [{ rental, startDate, endDate, label: rental.items.map((i) => `${i.quantity} × ${i.name}`).join(', ') || tr('kein Material') }] });
    else
      for (const i of rental.items) {
        const row = rows.get(i.articleId!) ?? { label: i.name, bars: [] };
        row.bars.push({ rental, startDate, endDate, label: `${i.quantity} × ${rental.title}` });
        rows.set(i.articleId!, row);
      }
  }
  const sorted = by === 'material' ? [...rows].sort((a, b) => a[1].label.localeCompare(b[1].label, locale())) : [...rows];
  const dayList = Array.from({ length: count }, (_, i) => {
    const date = `${month}-${pad(i + 1)}`;
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    return { date, n: i + 1, weekend: weekday === 0 || weekday === 6, name: 'SMDMDFS'[weekday] };
  });

  return (
    <Card>
      <div className="row between" style={{ marginBottom: 14 }}>
        <div className="row">
          <Button icon={ChevronLeft} aria-label={tr('Vorheriger Monat')} onClick={() => move(-1)} />
          <h2 className="calendar-month">{new Date(Date.UTC(year, m - 1, 1)).toLocaleDateString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2>
          <Button icon={ChevronRight} aria-label={tr('Nächster Monat')} onClick={() => move(1)} />
          {month !== now.slice(0, 7) && <Button onClick={() => setMonth(now.slice(0, 7))}>{tr('Heute')}</Button>}
        </div>
        <Tabs
          tabs={[
            { key: 'material', label: tr('Nach Material') },
            { key: 'rental', label: tr('Nach Vermietung') },
          ]}
          value={by}
          onChange={setBy}
        />
      </div>
      <Alert>{error?.message}</Alert>
      {!data ? (
        loading && <Spinner />
      ) : !sorted.length ? (
        <Empty icon={CalendarDays} title={tr('In diesem Monat ist nichts vermietet')} />
      ) : (
        <>
          <div className="timeline-wrap" ref={scroller}>
            <div className="timeline" style={{ ['--days' as string]: count }}>
              <div className="timeline-row head">
                <div className="timeline-label" />
                <div className="timeline-track">
                  {dayList.map((d) => (
                    <span key={d.date} className={`timeline-day ${d.weekend ? 'weekend' : ''} ${d.date === now ? 'today' : ''}`}>
                      <small>{d.name}</small>
                      {d.n}
                    </span>
                  ))}
                </div>
              </div>
              {sorted.map(([key, row]) => {
                const lane = lanes(row.bars);
                return (
                  <div key={key} className="timeline-row">
                    <div className="timeline-label" title={row.label}>
                      {row.label}
                    </div>
                    <div className="timeline-track" style={{ gridTemplateRows: `repeat(${Math.max(...lane) + 1}, 26px)` }}>
                      {dayList.map((d) => (
                        <i key={d.date} className={`${d.weekend ? 'weekend' : ''} ${d.date === now ? 'today' : ''}`} style={{ gridColumn: d.n }} />
                      ))}
                      {row.bars.map((b, i) => {
                        const from = b.startDate < first ? 1 : Number(b.startDate.slice(8));
                        const to = b.endDate > last ? count : Number(b.endDate.slice(8));
                        const Tag = onOpen ? 'button' : 'span';
                        return (
                          <Tag
                            key={b.rental.id + i}
                            {...(onOpen ? { type: 'button' as const, onClick: () => onOpen(b.rental.id) } : {})}
                            className={`timeline-bar ${b.rental.status} ${b.startDate < first ? 'cut-start' : ''} ${b.endDate > last ? 'cut-end' : ''}`}
                            style={{ gridColumn: `${from} / ${to + 1}`, gridRow: lane[i]! + 1 }}
                            title={`${b.rental.title}\n${period(b.startDate, b.endDate)}\n${b.label}${b.rental.status === 'offered' ? `\n${tr('Offerte, noch nicht definitiv')}` : ''}`}
                          >
                            <span>{b.label}</span>
                          </Tag>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="timeline-legend">
            <span>
              <i className="timeline-bar confirmed" />{' '}{tr('Definitiv vermietet')}
            </span>
            <span>
              <i className="timeline-bar offered" />{' '}{tr('Offerte, noch offen')}
            </span>
          </div>
        </>
      )}
    </Card>
  );
}
