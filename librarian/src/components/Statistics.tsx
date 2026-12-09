import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useI18n } from '../../../shared/i18n';
import type { Message } from '../../../shared/i18n';
import { libraryToday } from '../../../shared/dates';
import { notify } from '../../../shared/notifications';
import type { Book } from '../../../shared/library-api';
import type { Statistics, StatisticsBook, StatisticsPoint } from '../../../shared/statistics';
import { readAPI } from './api';
import SearchableSelectAsync from './SearchableSelectAsync';
import './statistics.css';

export interface StatisticsFilters { from: string; to: string; interval: string; role: string; bookId: string; bookLabel: string }
const number = (value?: number) => value ?? 0;
const shift = (date: string, days: number) => { const value = new Date(date + 'T00:00:00Z'); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0, 10); };
const intervals = { day: 'Daily', week: 'Weekly', month: 'Monthly', quarter: 'Quarterly', year: 'Yearly' } as const;
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const percent = (part?: number, total?: number) => total ? number(part) * 100 / total : 0;

function Metric({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return <article className="statistics-metric"><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</article>;
}
function TrendChart({ series }: { series: StatisticsPoint[] }) {
  const { locale, t } = useI18n();
  const container = useRef<HTMLDivElement>(null);
  const [chartWidth, setChartWidth] = useState(1000);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(entries => setChartWidth(Math.max(250, entries[0].contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const max = Math.max(1, ...series.map(p => Math.max(number(p.checkouts), number(p.returns))));
  const w = chartWidth, h = 270, left = 40, width = w - 55, height = 180;
  const step = width / Math.max(1, series.length);
  const y = (value: number) => 215 - value / max * height;
  const label = (date: string) => new Date(date).toLocaleDateString(locale, { timeZone: 'UTC', month: 'short', day: 'numeric', year: '2-digit' });
  return <div ref={container}>
    <div className="statistics-legend">{[['Student', '#1675bb'], ['Teacher', '#173d67'], ['Returns', '#18835b']].map(([key, color]) =>
      <span key={key}><b aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: color, marginRight: 5 }} />{t(key as Message)}</span>)}</div>
    <svg className="statistics-chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={t('Borrowing and return trend')}>
      {[0, .5, 1].map(r => <g key={r}><line x1={left} x2={w - 15} y1={y(max * r)} y2={y(max * r)} stroke="#e6eef5" /><text x={left - 7} y={y(max * r) + 4} textAnchor="end">{new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(max * r)}</text></g>)}
      {series.map((p, i) => {
        const students = number(p.student_checkouts), teachers = number(p.teacher_checkouts), x = left + i * step + step * .15;
        const description = `${label(p.period)}: ${t('Checkouts')} ${number(p.checkouts)}, ${t('Student')} ${students}, ${t('Teacher')} ${teachers}, ${t('Returns')} ${number(p.returns)}`;
        return <g key={p.period}><title>{description}</title>
          <rect x={x} y={y(students)} width={Math.max(.7, step * .7)} height={215 - y(students)} fill="#1675bb" />
          <rect x={x} y={y(students + teachers)} width={Math.max(.7, step * .7)} height={y(students) - y(students + teachers)} fill="#173d67" />
          {(i === 0 || i === series.length - 1 || (w >= 450 && i % Math.max(1, Math.ceil(series.length / 5)) === 0)) && <text x={x} y={245} textAnchor={i === series.length - 1 && i > 0 ? 'end' : 'start'}>{label(p.period)}</text>}
        </g>;
      })}
      <polyline points={series.map((p, i) => `${left + (i + .5) * step},${y(number(p.returns))}`).join(' ')} fill="none" stroke="#18835b" strokeWidth="3" />
      {series.length <= 60 && series.map((p, i) => <circle key={p.period} cx={left + (i + .5) * step} cy={y(number(p.returns))} r="3" fill="#18835b"><title>{label(p.period)}: {t('Returns')} {number(p.returns)}</title></circle>)}
    </svg>
  </div>;
}
function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const { locale } = useI18n(); const max = Math.max(1, ...rows.map(row => row.value));
  return <div className="statistics-bars">{rows.map(row => <div key={row.label}><div className="statistics-bar-label"><span>{row.label}</span><strong>{row.value.toLocaleString(locale)}</strong></div>
    <div className="statistics-track" aria-hidden="true"><i style={{ width: `${row.value / max * 100}%` }} /></div></div>)}</div>;
}

export default function StatisticsSection({ savedData, onDataChange }: { savedData?: StatisticsFilters; onDataChange: (data: StatisticsFilters) => void }) {
  const { locale, t } = useI18n();
  const today = libraryToday();
  const initial = savedData ?? { from: shift(today, -29), to: today, interval: 'day', role: '', bookId: '', bookLabel: '' };
  const [draft, setDraft] = useState<StatisticsFilters>(initial);
  const bookLabels = useRef(new Map(initial.bookId ? [[initial.bookId, initial.bookLabel]] : []));
  const [applied, setApplied] = useState<StatisticsFilters>(initial);
  const [data, setData] = useState<Statistics | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(false); const [revision, setRevision] = useState(0);
  const fmt = (value?: number, decimals = 0) => number(value).toLocaleString(locale, { maximumFractionDigits: decimals });
  const date = (value: string) => value ? new Date(value).toLocaleDateString(locale, { timeZone: 'UTC' }) : '—';
  const ratio = (part?: number, total?: number) => total ? `${fmt(percent(part, total), 1)}%` : '—';
  const update = (next: StatisticsFilters) => { setDraft(next); onDataChange(next); };
  const apply = (next: StatisticsFilters) => { update(next); setApplied(next); };
  const fetchBooks = useCallback(async (search: string, signal?: AbortSignal) => {
    const result = await readAPI<{ books?: Book[] }>('/books?' + new URLSearchParams({ search, limit: '50' }), { signal });
    (result.books ?? []).forEach(book => bookLabels.current.set(book.id, book.title));
    return (result.books ?? []).map(book => ({ id: book.id, label: book.title, subtitle: book.isbn ?? '' }));
  }, []);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError(false);
    const query = new URLSearchParams({ from_date: applied.from, to_date: applied.to, interval: applied.interval, role: applied.role, book_id: applied.bookId });
    readAPI<Statistics>('/statistics?' + query, { signal: controller.signal }).then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(err => { if (!controller.signal.aborted) { setError(true); notify.failure(err, 'Could not load statistics. Please try again.'); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [applied, revision]);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.from || !draft.to || draft.from > draft.to || draft.to > today || draft.from < '1900-01-01') { notify.error('Choose a valid date range ending on or before today.'); return; }
    const span = (Date.parse(draft.to) - Date.parse(draft.from)) / 86400000;
    const maximum = new Date(draft.from + 'T00:00:00Z'); maximum.setUTCFullYear(maximum.getUTCFullYear() + 5);
    if (Date.parse(draft.to) > maximum.getTime()) { notify.error('Statistics support a maximum range of five years.'); return; }
    if (draft.interval === 'day' && span >= 366) { notify.error('For more than 366 days, choose weekly or larger intervals.'); return; }
    apply({ ...draft });
  }
  function preset(length: number | 'year') {
    const from = length === 'year' ? today.slice(0, 4) + '-01-01' : shift(today, 1 - length);
    apply({ ...draft, from, to: today, interval: length === 'year' ? 'month' : length > 90 ? 'week' : 'day' });
  }
  function drill(book: StatisticsBook) { apply({ ...applied, bookId: book.id, bookLabel: book.title }); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  function comparison(current?: number, previous?: number) {
    if (!previous) return current ? t('New activity') : t('No change');
    const change = (number(current) - previous) / previous * 100;
    return t('{change}% vs previous period', { change: (change > 0 ? '+' : '') + fmt(change, 1) });
  }
  function exportCSV() {
    if (!data) return;
    const rows: (string | number)[][] = [
      [t('Statistics'), data.from_date, data.to_date], [t('Borrower type'), applied.role ? t(applied.role === 'student' ? 'Student' : 'Teacher') : t('All borrower types')],
      [t('Book'), data.book?.title ?? t('All Books')], [t('Checkouts'), number(data.summary.checkouts)], [t('Returns'), number(data.summary.returns)],
      [t('Active borrowers'), number(data.summary.active_borrowers)], [t('Overdue now'), number(data.summary.overdue_now)], [],
      [t('Eligible borrowers'), number(data.summary.eligible_borrowers)], [t('Repeat borrowers'), number(data.summary.repeat_borrowers)],
      [t('On-time returns'), number(data.summary.on_time_returns)], [t('Median loan duration'), data.summary.returns ? number(data.summary.median_loan_days) : ''],
      [t('Average late return delay'), data.summary.late_returns ? number(data.summary.average_late_days) : ''],
      [t('Borrowed now'), number(data.summary.borrowed_now)], [t('Lost now'), number(data.summary.lost_now)], [t('Due within 7 days'), number(data.summary.due_soon)],
      [t('Current inventory (all borrower types)'), data.today], [t('Physical copies'), number(data.inventory.copies)], [t('Available copies'), number(data.inventory.available)], [],
      [t('Period'), t('Checkouts'), t('Returns'), t('Active borrowers'), t('Student'), t('Teacher'), t('New borrowers')],
      ...(data.series ?? []).map(p => [p.period, number(p.checkouts), number(p.returns), number(p.borrowers), number(p.student_checkouts), number(p.teacher_checkouts), number(p.new_borrowers)]), [],
      [t('Popular books'), t('Checkouts'), t('Active borrowers'), t('Available')],
      ...(data.popular_books ?? []).map(b => [b.title, number(b.checkouts), number(b.borrowers), number(b.available)]),
      [], [t('Titles with no loans in this period'), t('Last borrowed')], ...(data.quiet_books ?? []).map(b => [b.title, b.last_checkout ?? '']),
      [], [t('Borrower type'), t('Eligible borrowers'), t('Active borrowers'), t('Checkouts'), t('Returns'), t('Overdue now')],
      ...(data.roles ?? []).map(r => [t(r.role === 'student' ? 'Student' : 'Teacher'), number(r.registered), number(r.active_borrowers), number(r.checkouts), number(r.returns), number(r.overdue)]),
      [], [t('Group'), t('Eligible borrowers'), t('Active borrowers'), t('Checkouts')], ...(data.groups ?? []).map(g => [g.name || t('No Group'), number(g.registered), number(g.borrowers), number(g.checkouts)]),
      [], [t('Popular categories'), t('Checkouts'), t('Active borrowers')], ...(data.categories ?? []).map(c => [c.name, number(c.checkouts), number(c.borrowers)]),
      [], [t('Overdue now'), t('Borrowed now')], ...(data.overdue_age ?? []).map(a => [t('{count} days overdue', { count: a.band }), number(a.count)]),
      [], [t('Loan activity by weekday'), t('Checkouts')], ...(data.weekdays ?? []).map(d => [t(days[d.day - 1]), number(d.checkouts)]),
    ];
    if (data.book) rows.push([], [t('Book statistics'), data.book.title], [t('Lifetime checkouts'), number(data.book.checkouts)], [t('Lifetime borrowers'), number(data.book.borrowers)], [t('First borrowed'), data.book.first_checkout ?? ''], [t('Last borrowed'), data.book.last_checkout ?? '']);
    const cell = (value: string | number) => { let text = String(value); if (typeof value === 'string' && (/^\s*[=+@-]/.test(text) || /^[\t\r\n]/.test(text))) text = "'" + text; return '"' + text.replaceAll('"', '""') + '"'; };
    const url = URL.createObjectURL(new Blob(['\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `library-statistics-${data.from_date}-${data.to_date}.csv`; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify.success('Statistics exported.');
  }
  function booksTable(books: StatisticsBook[], quiet = false) {
    if (!books.length) return <p className="text-muted">{t('No activity for these filters.')}</p>;
    return <div className="statistics-table-wrap"><table className="statistics-table"><thead><tr><th>{t('Book')}</th><th>{quiet ? t('Last borrowed') : t('Checkouts')}</th><th>{t('Available')}</th>{!quiet && <th>{t('Active borrowers')}</th>}</tr></thead><tbody>
      {books.map(book => <tr key={book.id}><td><button className="statistics-book-button" onClick={() => drill(book)}>{book.title}</button></td><td>{quiet ? date(book.last_checkout ?? '') : fmt(book.checkouts)}</td><td>{fmt(book.available)}/{fmt(book.copies)}</td>{!quiet && <td>{fmt(book.borrowers)}</td>}</tr>)}
    </tbody></table></div>;
  }
  const s = data?.summary ?? {}, inventory = data?.inventory ?? {};
  const lendable = number(inventory.copies) - number(inventory.reference_copies);
  return <section className="statistics-page" aria-labelledby="statistics-title">
    <div className="statistics-heading"><div><h1 id="statistics-title">{t('Statistics')}</h1><p>{t('Understand borrowing patterns, reader participation, and collection use.')}</p></div>
      <div className="statistics-actions"><button className="btn btn-outline-primary" disabled={loading} onClick={() => setRevision(x => x + 1)}>{t('Refresh')}</button><button className="btn btn-primary" disabled={loading || !data || error} onClick={exportCSV}>{t('Export CSV')}</button></div></div>
    <form className="statistics-filters" onSubmit={submit} aria-label={t('Statistics filters')}>
      <div className="statistics-presets">{([7, 30, 90, 365, 'year'] as const).map(length => <button key={length} type="button" className="btn btn-sm btn-outline-primary" onClick={() => preset(length)}>{length === 'year' ? t('This year') : t('Last {count} days', { count: length })}</button>)}</div>
      <div className="statistics-filter-grid">
        <div><label htmlFor="stats-from">{t('From date')}</label><input id="stats-from" type="date" className="form-control" required min="1900-01-01" max={draft.to || today} value={draft.from} onChange={e => update({ ...draft, from: e.target.value })} /></div>
        <div><label htmlFor="stats-to">{t('To date')}</label><input id="stats-to" type="date" className="form-control" required min={draft.from} max={today} value={draft.to} onChange={e => update({ ...draft, to: e.target.value })} /></div>
        <div><label htmlFor="stats-interval">{t('Group by')}</label><select id="stats-interval" className="form-select" value={draft.interval} onChange={e => update({ ...draft, interval: e.target.value })}>{Object.entries(intervals).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select></div>
        <div><label htmlFor="stats-role">{t('Borrower type')}</label><select id="stats-role" className="form-select" value={draft.role} onChange={e => update({ ...draft, role: e.target.value })}><option value="">{t('All borrower types')}</option><option value="student">{t('Student')}</option><option value="teacher">{t('Teacher')}</option></select></div>
        <div className="statistics-book-filter"><SearchableSelectAsync label={t('Book')} placeholder={t('All books or search for one…')} multiple={false} value={draft.bookId}
          initialOptions={draft.bookId ? [{ id: draft.bookId, label: draft.bookLabel }] : []} fetchOptions={fetchBooks}
          onChange={id => update({ ...draft, bookId: id as string, bookLabel: bookLabels.current.get(id as string) ?? '' })} /></div>
      </div>
      <div className="statistics-actions"><button className="btn btn-primary" disabled={loading}>{t('Apply filters')}</button>{draft.bookId && <button type="button" className="btn btn-outline-secondary" onClick={() => apply({ ...draft, bookId: '', bookLabel: '' })}>{t('All Books')}</button>}
        {JSON.stringify(draft) !== JSON.stringify(applied) && <small className="text-muted">{t('Apply filters to update the report.')}</small>}</div>
    </form>
    {loading && <p role="status">{t('Loading statistics…')}</p>}
    {error && <div className="alert alert-danger" role="alert">{t('Could not load statistics. Please try again.')} <button className="btn btn-sm btn-outline-danger" onClick={() => setRevision(x => x + 1)}>{t('Retry')}</button></div>}
    {data && !error && <div aria-busy={loading} className={loading ? 'statistics-busy' : ''}>
      <p className="statistics-caption">{date(data.from_date)} — {date(data.to_date)} · {t('Compared with')} {date(data.previous_from_date)} — {date(data.previous_to_date)} · {applied.role ? t(applied.role === 'student' ? 'Student' : 'Teacher') : t('All borrower types')}</p>
      {data.book && <div className="statistics-book-summary"><p className="small mb-1">{t('Book statistics')}</p><h2 className="h4">{data.book.title}</h2>{data.book.isbn && <p>ISBN: {data.book.isbn}</p>}
        <div className="statistics-lifetime"><div>{t('Lifetime checkouts')}<strong>{fmt(data.book.checkouts)}</strong></div><div>{t('Lifetime borrowers')}<strong>{fmt(data.book.borrowers)}</strong></div><div>{t('First borrowed')}<strong>{date(data.book.first_checkout ?? '')}</strong></div><div>{t('Last borrowed')}<strong>{date(data.book.last_checkout ?? '')}</strong></div></div></div>}
      <div className="statistics-metrics">
        <Metric label={t('Checkouts')} value={fmt(s.checkouts)} detail={comparison(s.checkouts, s.previous_checkouts)} />
        <Metric label={t('Returns')} value={fmt(s.returns)} detail={comparison(s.returns, s.previous_returns)} />
        <Metric label={t('Active borrowers')} value={fmt(s.active_borrowers)} detail={comparison(s.active_borrowers, s.previous_active_borrowers)} />
        <Metric label={t('Unique titles borrowed')} value={fmt(s.unique_titles)} detail={t('Distinct titles in the selected period')} />
        <Metric label={t('Borrower participation')} value={ratio(s.active_borrowers, s.eligible_borrowers)} detail={t('{count} eligible borrowers', { count: fmt(s.eligible_borrowers) })} />
        <Metric label={t('Repeat borrowers')} value={ratio(s.repeat_borrowers, s.active_borrowers)} detail={t('{count} borrowed at least twice', { count: fmt(s.repeat_borrowers) })} />
        <Metric label={t('On-time returns')} value={ratio(s.on_time_returns, s.returns)} detail={t('{count} late returns', { count: fmt(s.late_returns) })} />
        <Metric label={t('Median loan duration')} value={number(s.returns) ? t('{count} days', { count: fmt(s.median_loan_days, 1) }) : '—'} detail={number(s.returns) ? t('Average: {count} days', { count: fmt(s.average_loan_days, 1) }) : t('No completed returns in this period.')} />
        <Metric label={t('New borrowers')} value={fmt(s.new_borrowers)} detail={t('Registrations in the selected period')} />
        <Metric label={t('Loans per active borrower')} value={s.active_borrowers ? fmt(number(s.checkouts) / s.active_borrowers, 2) : '—'} />
        <Metric label={t('Average late return delay')} value={s.late_returns ? t('{count} days', { count: fmt(s.average_late_days, 1) }) : '—'} />
        <Metric label={t('Titles with no loans in this period')} value={fmt(s.quiet_titles)} />
      </div>
      {!s.checkouts && !s.returns && <p className="statistics-caption">{t('No activity for these filters.')}</p>}
      <div className="statistics-panel"><h2>{t('Borrowing and return trend')}</h2><p className="statistics-caption">{t('Checkouts and returns are counted on their own dates. Empty periods show zero.')}</p><p className="statistics-caption">{t('Weeks start on Monday. First and last intervals can be partial.')}</p><TrendChart series={data.series ?? []} />
        <details><summary>{t('View trend data')}</summary><div className="statistics-table-wrap"><table className="statistics-table"><thead><tr><th>{t('Period')}</th><th>{t('Checkouts')}</th><th>{t('Returns')}</th><th>{t('Active borrowers')}</th><th>{t('New borrowers')}</th></tr></thead><tbody>{(data.series ?? []).map(p => <tr key={p.period}><td>{date(p.period)}</td><td>{fmt(p.checkouts)}</td><td>{fmt(p.returns)}</td><td>{fmt(p.borrowers)}</td><td>{fmt(p.new_borrowers)}</td></tr>)}</tbody></table></div></details></div>
      <div className="statistics-columns"><div className="statistics-panel"><h2>{t('Student and teacher comparison')}</h2><div className="statistics-table-wrap"><table className="statistics-table"><thead><tr>{(['Borrower type', 'Eligible borrowers', 'Active borrowers', 'Checkouts', 'Returns', 'Overdue now'] as const).map(key => <th key={key}>{t(key)}</th>)}</tr></thead><tbody>{(data.roles ?? []).map(role => <tr key={role.role}><td>{t(role.role === 'student' ? 'Student' : 'Teacher')}</td><td>{fmt(role.registered)}</td><td>{fmt(role.active_borrowers)}</td><td>{fmt(role.checkouts)}</td><td>{fmt(role.returns)}</td><td>{fmt(role.overdue)}</td></tr>)}</tbody></table></div></div>
        <div className="statistics-panel"><h2>{t('Loan activity by weekday')}</h2><Bars rows={(data.weekdays ?? []).map(d => ({ label: t(days[d.day - 1]), value: number(d.checkouts) }))} /></div></div>
      <div className="statistics-panel"><h2>{t('Current lending status')}</h2><p className="statistics-caption">{t('Current status uses today, independently of the reporting dates.')}</p><div className="statistics-metrics">
        <Metric label={t('Borrowed now')} value={fmt(s.borrowed_now)} /><Metric label={t('Overdue now')} value={fmt(s.overdue_now)} detail={t('Longest delay: {count} days', { count: fmt(s.longest_overdue_days) })} />
        <Metric label={t('Due within 7 days')} value={fmt(s.due_soon)} /><Metric label={t('Lost now')} value={fmt(s.lost_now)} />
      </div><Bars rows={['1-7', '8-30', '31-90', '91+'].map(band => ({ label: t('{count} days overdue', { count: band }), value: number((data.overdue_age ?? []).find(a => a.band === band)?.count) }))} /></div>
      <div className="statistics-columns"><div className="statistics-panel"><h2>{t('Popular books')}</h2><p className="statistics-caption">{t('Top 10 titles. Select a title to open its statistics.')}</p>{booksTable(data.popular_books ?? [])}</div>
        <div className="statistics-panel"><h2>{t('Titles with no loans in this period')}</h2><p className="statistics-caption">{t('{count} titles; showing up to 10. Reference-only and newer titles are excluded.', { count: fmt(s.quiet_titles) })}</p>{booksTable(data.quiet_books ?? [], true)}</div></div>
      <div className="statistics-columns"><div className="statistics-panel"><h2>{t('Activity by group')}</h2>{(data.groups ?? []).length ? <div className="statistics-table-wrap"><table className="statistics-table"><thead><tr><th>{t('Group')}</th><th>{t('Checkouts')}</th><th>{t('Active borrowers')}</th><th>{t('Borrower participation')}</th></tr></thead><tbody>{(data.groups ?? []).map(g => <tr key={g.name ?? ''}><td>{g.name || t('No Group')}</td><td>{fmt(g.checkouts)}</td><td>{fmt(g.borrowers)}</td><td>{ratio(g.borrowers, g.registered)}</td></tr>)}</tbody></table></div> : <p>{t('No activity for these filters.')}</p>}</div>
        <div className="statistics-panel"><h2>{t('Popular categories')}</h2><p className="statistics-caption">{t('A book can belong to several categories; category totals may overlap.')}</p>{(data.categories ?? []).length ? <Bars rows={(data.categories ?? []).map(c => ({ label: c.name, value: number(c.checkouts) }))} /> : <p>{t('No activity for these filters.')}</p>}</div></div>
      <div className="statistics-panel"><h2>{t('Current inventory (all borrower types)')}</h2><p className="statistics-caption">{t('Inventory follows the selected book but includes all borrower types.')}</p><div className="statistics-metrics">
        <Metric label={t('Titles')} value={fmt(inventory.titles)} /><Metric label={t('Physical copies')} value={fmt(inventory.copies)} /><Metric label={t('Available copies')} value={fmt(inventory.available)} /><Metric label={t('Reference-only copies')} value={fmt(inventory.reference_copies)} />
        <Metric label={t('Copies currently on loan')} value={ratio(inventory.borrowed, inventory.copies)} detail={`${fmt(inventory.copies)} ${t('Physical copies')}`} /><Metric label={t('Loans per lendable copy')} value={lendable ? fmt(number(s.checkouts) / lendable, 2) : '—'} /><Metric label={t('Unavailable titles')} value={fmt(inventory.unavailable_titles)} /><Metric label={t('Lost now')} value={fmt(inventory.lost)} />
      </div></div>
      {number(s.undated_returns) > 0 && <p className="alert alert-warning">{t('{count} historical returns have no return date and are excluded from return timing metrics.', { count: fmt(s.undated_returns) })}</p>}
      <p className="statistics-footnote">{t('Statistics measure recorded borrowing, not actual reading time or completion. Role and group breakdowns use current borrower profiles.')}</p>
      <p className="statistics-footnote">{t('Participation includes borrowers registered by the period end or with earlier loan records. Book lifetime figures follow the selected borrower type. Inventory is current, not a historical stock snapshot.')}</p>
      <p className="statistics-footnote">{t('New registrations follow date and borrower-type filters, independently of book selection.')}</p>
    </div>}
  </section>;
}
