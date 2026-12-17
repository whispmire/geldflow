// Report: the family budget report for a period, shown full-size inside the app,
// with print, PDF, Excel and full screen. Opened from the sidebar, the tray, the taskbar
// jump list and the "GeldFlow — report" shortcut on the desktop.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Db } from '../../shared/types';
import { addMonths, monthLabel, monthOf, monthRange, todayISO } from '../../shared/util';
import { Icon } from '../components/Icon';
import { PageHead, Seg } from '../components/ui';
import { gf, run } from '../state';
import { t as tr } from '../../shared/i18n';

type Period = 'month' | 'prev' | '3' | 'year' | 'prevyear' | 'all' | 'custom';

export function Report({ db }: { db: Db }) {
  const cur = monthOf(todayISO());
  const first = useMemo(() => db.txns.reduce((m, t) => (t.date < m ? t.date : m), todayISO()).slice(0, 7), [db.txns]);
  const all = useMemo(() => monthRange(first, cur).reverse(), [first, cur]);
  const [period, setPeriod] = useState<Period>('month');
  const [from, setFrom] = useState(cur);
  const [to, setTo] = useState(cur);
  const [html, setHtml] = useState('');
  const [full, setFull] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  const range = useMemo<[string, string]>(() => {
    const y = cur.slice(0, 4);
    switch (period) {
      case 'month': return [cur, cur];
      case 'prev': return [addMonths(cur, -1), addMonths(cur, -1)];
      case '3': return [addMonths(cur, -2), cur];
      case 'year': return [`${y}-01`, cur];
      case 'prevyear': return [`${+y - 1}-01`, `${+y - 1}-12`];
      case 'all': return [first, cur];
      default: return from <= to ? [from, to] : [to, from];
    }
  }, [period, cur, first, from, to]);

  // rebuild the report when the period or the data changes
  useEffect(() => {
    let live = true;
    gf().reportHtml(range[0], range[1]).then((h: string) => { if (live) setHtml(h); });
    return () => { live = false; };
  }, [range, db]);

  useEffect(() => {
    gf().isFullscreen().then(setFull);
    return gf().onFullscreen(setFull);
  }, []);

  const print = () => run(gf().reportPrint(range[0], range[1]));
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.ctrlKey && e.key.toLowerCase() === 'p') { e.preventDefault(); print(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const sub = range[0] === range[1] ? monthLabel(range[0]) : `${monthLabel(range[0])} — ${monthLabel(range[1])}`;
  return (
    <div className="page report-page">
      <PageHead title={tr('Отчёт')} sub={sub}>
        <Seg value={period} onChange={setPeriod} options={[['month', tr('Этот месяц')], ['prev', tr('Прошлый месяц')], ['3', tr('3 мес')], ['year', tr('Этот год')], ['prevyear', tr('Прошлый год')], ['all', tr('Всё время')], ['custom', tr('Период…')]]} />
        {period === 'custom' && (
          <>
            <select className="input sm" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={tr('С')}>{all.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>
            <span className="muted">—</span>
            <select className="input sm" value={to} onChange={(e) => setTo(e.target.value)} aria-label={tr('По')}>{all.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>
          </>
        )}
      </PageHead>
      <div className="report-bar">
        <button className="btn" onClick={print} title="Ctrl+P"><Icon name="file" />{tr('Печать')}</button>
        <button className="btn" onClick={() => run(gf().exportPdf(range[0], range[1]), tr('Отчёт PDF сохранён'))}><Icon name="download" />PDF</button>
        <button className="btn" onClick={() => run(gf().exportExcel(range[0], range[1]), tr('Отчёт Excel сохранён'))}><Icon name="download" />Excel</button>
        <span className="grow" />
        <button className="btn" onClick={() => gf().toggleFullscreen()} title="F11"><Icon name={full ? 'minimize' : 'maximize'} />{full ? tr('Выйти из полноэкранного режима') : tr('На весь экран')}</button>
      </div>
      <iframe ref={frame} className="report-frame" title={tr('Отчёт')} sandbox="allow-same-origin" srcDoc={html} />
    </div>
  );
}
