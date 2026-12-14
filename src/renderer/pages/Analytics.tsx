// Analytics: trends, categories, merchants, people, fixed vs optional, anomalies.
import { useMemo, useState } from 'react';
import type { Db } from '../../shared/types';
import { anomalies, monthStats, topPayees } from '../../shared/analytics';
import { addMonths, dateDe, money, monthLabel, monthOf, monthRange, monthShortNames, todayISO } from '../../shared/util';
import { Icon } from '../components/Icon';
import { BarChart, Donut } from '../components/Charts';
import { OwnerSelect, PageHead, Seg, catOf } from '../components/ui';
import { gf, run, useApp } from '../state';
import { t as tr } from '../../shared/i18n';

type Period = '3' | '6' | '12' | 'year' | 'prevyear' | 'all';

export function Analytics({ db }: { db: Db }) {
  const today = todayISO();
  const cur = monthOf(today);
  const [period, setPeriod] = useState<Period>('6');
  const [owner, setOwner] = useState('');
  const first = useMemo(() => db.txns.reduce((m, t) => (t.date < m ? t.date : m), today).slice(0, 7), [db.txns, today]);
  const months = useMemo(() => {
    if (period === 'year') return monthRange(cur.slice(0, 4) + '-01', cur);
    if (period === 'prevyear') { const y = +cur.slice(0, 4) - 1; return monthRange(`${y}-01`, `${y}-12`); }
    if (period === 'all') return monthRange(first, cur);
    return monthRange(addMonths(cur, -(+period - 1)), cur);
  }, [period, cur, first]);
  const prevMonths = useMemo(() => months.map((m) => addMonths(m, -months.length)), [months]);
  const filter = owner ? { owner } : {};
  const stats = useMemo(() => monthStats(db, months, filter), [db, months, owner]);
  const prevStats = useMemo(() => monthStats(db, prevMonths, filter), [db, prevMonths, owner]);
  const yoy = useMemo(() => monthStats(db, months.map((m) => addMonths(m, -12)), filter), [db, months, owner]);
  const payees = useMemo(() => topPayees(db, months, filter, 12), [db, months, owner]);
  const anom = useMemo(() => anomalies(db, months), [db, months]);
  const sumBy = (arr: typeof stats, k: 'income' | 'expense' | 'fixed' | 'optional' | 'savings') => arr.reduce((a, x) => a + x[k], 0);
  const inc = sumBy(stats, 'income'), exp = sumBy(stats, 'expense'), fixed = sumBy(stats, 'fixed'), optional = sumBy(stats, 'optional');
  const pExp = sumBy(prevStats, 'expense');
  const cats = db.categories.filter((c) => c.kind !== 'income' && c.kind !== 'savings').map((c) => {
    const v = stats.reduce((a, s) => a + (s.byCat.get(c.id) || 0), 0);
    const p = prevStats.reduce((a, s) => a + (s.byCat.get(c.id) || 0), 0);
    return { c, v, p };
  }).filter((x) => x.v || x.p).sort((a, b) => b.v - a.v);
  const people = useMemo(() => db.people.map((p) => ({ p, s: monthStats(db, months, { owner: p.id }) })), [db, months]);
  const go = useApp((s) => s.go);
  const setFilter = useApp((s) => s.setFilter);
  const n = months.length || 1;

  return (
    <div className="page">
      <PageHead title={tr('Аналитика')} sub={`${monthLabel(months[0])} — ${monthLabel(months[months.length - 1])}`}>
        <OwnerSelect db={db} value={owner} onChange={setOwner} includeAll={tr('Вся семья')} />
        <Seg value={period} onChange={setPeriod} options={[['3', tr('3 мес')], ['6', tr('6 мес')], ['12', tr('12 мес')], ['year', tr('Этот год')], ['prevyear', tr('Прошлый год')], ['all', tr('Всё время')]]} />
        <button className="btn" onClick={() => run(gf().exportExcel(months[0], months[months.length - 1]), tr('Отчёт Excel сохранён'))}><Icon name="download" />Excel</button>
        <button className="btn" onClick={() => run(gf().exportPdf(months[0], months[months.length - 1]), tr('Отчёт PDF сохранён'))}><Icon name="file" />PDF</button>
      </PageHead>
      <div className="kpis">
        <div className="kpi"><div className="lbl">{tr('Доходы')}</div><div className="val money pos">{money(inc)}</div><div className="sub">≈ {money(Math.round(inc / n))}{' '}{tr('в месяц')}</div></div>
        <div className="kpi"><div className="lbl">{tr('Расходы')}</div><div className="val money neg">{money(exp)}</div><div className="sub">{pExp ? tr('{0} {1}% к предыдущему периоду', { '0': exp > pExp ? '▲' : '▼', '1': Math.abs(Math.round((exp / pExp - 1) * 100)) }) : tr('≈ {0} в месяц', { '0': money(Math.round(exp / n)) })}</div></div>
        <div className="kpi"><div className="lbl">{tr('Сбережения')}</div><div className={'val money ' + (inc - exp >= 0 ? 'pos' : 'neg')}>{money(inc - exp, { sign: true })}</div><div className="sub">{inc ? Math.round(((inc - exp) / inc) * 100) + tr('% дохода') : ''}</div></div>
        <div className="kpi"><div className="lbl">{tr('Обязательные / необязательные')}</div><div className="val">{exp ? Math.round((fixed / exp) * 100) : 0}% <span className="muted" style={{ fontSize: 14 }}>/ {exp ? Math.round((optional / exp) * 100) : 0}%</span></div><div className="sub money">{money(fixed)} / {money(optional)}</div></div>
      </div>
      <div className="cards" style={{ gridTemplateColumns: 'minmax(0,1.5fr) minmax(320px,1fr)' }}>
        <div className="card">
          <h3>{tr('Доходы и расходы по месяцам')}<span className="aside legend"><span><i style={{ background: '#2fc79a' }} />{tr('доходы')}</span><span><i style={{ background: '#8b6cff' }} />{tr('расходы')}</span><span><i style={{ background: '#c9bfff' }} />{tr('год назад')}</span></span></h3>
          <BarChart data={stats.map((s, i) => ({ ...s, yoy: yoy[i]?.expense || 0 }))} series={[{ key: 'income', label: tr('Доходы'), color: '#2fc79a' }, { key: 'expense', label: tr('Расходы'), color: '#8b6cff' }, { key: 'yoy', label: tr('Расходы год назад'), color: '#c9bfff' }]}
            labelOf={(r) => monthShortNames()[+r.month.slice(5) - 1] + (months.length > 12 ? ' ' + r.month.slice(2, 4) : '')} onPick={(r) => { useApp.setState({ month: r.month }); go('month'); }} height={240} />
        </div>
        <div className="card">
          <h3>{tr('Структура расходов')}</h3>
          <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
            <Donut items={cats.filter((x) => x.v > 0).map((x) => ({ id: x.c.id, label: x.c.name, value: x.v, color: x.c.color }))} center={<div><div className="small muted">{tr('Всего')}</div><b className="money">{money(exp)}</b></div>}
              onPick={(id) => { setFilter({ category: id, month: 'all', q: '' }); go('transactions'); }} />
            <div className="grow list">
              {cats.slice(0, 8).map((x) => (
                <div key={x.c.id} className="row small" style={{ padding: '3px 0' }}><span className="dot" style={{ width: 8, height: 8, borderRadius: 3, background: x.c.color, display: 'inline-block' }} /><span className="grow ell1">{x.c.name}</span><span className="money">{money(x.v)}</span></div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="cards" style={{ gridTemplateColumns: 'minmax(0,1.3fr) minmax(0,1fr)', marginTop: 14 }}>
        <div className="card">
          <h3>{tr('Категории: сравнение с предыдущим периодом')}</h3>
          <table className="table">
            <thead><tr><th>{tr('Категория')}</th><th className="r">{tr('Сейчас')}</th><th className="r">{tr('В месяц')}</th><th className="r">{tr('Раньше')}</th><th className="r">{tr('Изменение')}</th></tr></thead>
            <tbody>
              {cats.map((x) => {
                const d = x.p ? (x.v / x.p - 1) * 100 : 0;
                return (
                  <tr key={x.c.id} style={{ cursor: 'pointer' }} onClick={() => { setFilter({ category: x.c.id, month: 'all', q: '' }); go('transactions'); }}>
                    <td><span className="row" style={{ gap: 8 }}><span style={{ width: 8, height: 8, borderRadius: 3, background: x.c.color }} />{x.c.name}{x.c.optional && <span className="chip">{tr('необяз.')}</span>}</span></td>
                    <td className="r money">{money(x.v)}</td>
                    <td className="r money muted">{money(Math.round(x.v / n))}</td>
                    <td className="r money muted">{money(x.p)}</td>
                    <td className={'r ' + (d > 10 ? 'neg' : d < -10 ? 'pos' : 'muted')}>{x.p ? (d > 0 ? '+' : '') + Math.round(d) + '%' : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="cards">
          <div className="card">
            <h3>{tr('Где тратим больше всего')}</h3>
            {payees.map((p, i) => (
              <div className="li click" key={i} onClick={() => { setFilter({ q: p.name, month: 'all', category: '' }); go('transactions'); }}>
                <span className="muted num" style={{ width: 18 }}>{i + 1}</span>
                <div className="grow"><div className="t">{p.name}</div><div className="s">{p.count}{' '}{tr('покупок · в среднем')}{' '}{money(Math.round(p.total / p.count))}</div></div>
                <span className="r money">{money(p.total)}</span>
              </div>
            ))}
          </div>
          {!owner && (
            <div className="card">
              <h3>{tr('По людям')}</h3>
              {people.map(({ p, s }) => {
                const e = s.reduce((a, x) => a + x.expense, 0), i = s.reduce((a, x) => a + x.income, 0);
                return (
                  <div className="li" key={p.id}>
                    <span className="owner" style={{ background: p.color }}>{p.short}</span>
                    <div className="grow"><div className="t">{p.name}</div><div className="s">{tr('доход')}{' '}{money(i)}{' '}{tr('· включая половину общих «пополам»')}</div></div>
                    <b className="r money">{money(e)}</b>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3><Icon name="zap" size={16} />{tr('Необычные расходы')}<span className="aside">{anom.length}</span></h3>
        {anom.length === 0 && <div className="empty small">{tr('Ничего необычного за период')}</div>}
        {anom.map((a) => (
          <div className="li click" key={a.txn.id} onClick={() => useApp.setState({ editTxn: a.txn.id })}>
            <span className="cat-ico" style={{ background: 'rgba(214,137,16,.13)', color: 'var(--warn)' }}><Icon name="alert" /></span>
            <div className="grow"><div className="t">{a.txn.payee} · {catOf(db, a.txn.category).name}</div><div className="s">{dateDe(a.txn.date)} — {a.reason}</div></div>
            <span className="r money neg">{money(a.txn.amount)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
