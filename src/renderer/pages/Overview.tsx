// Dashboard: where the money stands right now and what is coming.
import { useMemo } from 'react';
import type { Db } from '../../shared/types';
import { buildLedger, personTotals } from '../../shared/ledger';
import { forecast, recommendations, monthStats, budgetStates } from '../../shared/analytics';
import { monthSubscriptions } from '../../shared/subscriptions';
import { addMonths, dateDe, dateRu, money, monthLabel, monthOf, todayISO, MONTHS_GEN } from '../../shared/util';
import { Icon } from '../components/Icon';
import { LineChart } from '../components/Charts';
import { Money, Owner, PageHead, Progress, catOf, ownerInfo } from '../components/ui';
import { useApp } from '../state';

export function Overview({ db }: { db: Db }) {
  const today = todayISO();
  const month = monthOf(today);
  const led = useMemo(() => buildLedger(db), [db]);
  const f = useMemo(() => forecast(db, led, today), [db, led, today]);
  const tips = useMemo(() => recommendations(db, today), [db, today]);
  const subs = useMemo(() => monthSubscriptions(db, month, today), [db, month, today]);
  const [cur, prev] = useMemo(() => monthStats(db, [month, addMonths(month, -1)]), [db, month]);
  const people = useMemo(() => personTotals(db, db.txns.filter((t) => monthOf(t.date) === month)), [db, month]);
  const budgets = useMemo(() => budgetStates(db, month, today), [db, month, today]);
  const review = db.txns.filter((t) => t.review && !t.excluded).length;
  const open = db.obligations.filter((o) => o.status === 'open');
  const upcoming = subs.filter((x) => x.state === 'upcoming' || x.state === 'overdue');
  const recent = [...db.txns].filter((t) => t.date <= today).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, 8);
  const go = useApp((s) => s.go);
  const day = +today.slice(8);

  return (
    <div className="page">
      <PageHead title="Обзор" sub={`${day} ${MONTHS_GEN[+month.slice(5) - 1]} · ${monthLabel(month)}`}>
        <button className="btn" onClick={() => go('import')}><Icon name="upload" />Загрузить выписки</button>
        <button className="btn primary" onClick={() => useApp.setState({ newTxn: {} })}><Icon name="plus" />Операция</button>
      </PageHead>
      {review > 0 && (
        <div className="tip warn" style={{ marginBottom: 14, cursor: 'pointer' }} onClick={() => go('review')}>
          <div className="ic"><Icon name="alert" /></div>
          <div className="grow"><b>{review} операций стоит проверить</b><p>Категория или владелец определены с низкой уверенностью. Исправления запоминаются.</p></div>
          <button className="btn sm">Проверить</button>
        </div>
      )}
      <div className="kpis">
        <div className="kpi hero"><div className="lbl"><Icon name="wallet" size={14} />Остаток сейчас</div><div className="val"><Money c={f.balanceNow} /></div><div className="sub">на {dateDe(today)}</div></div>
        <div className="kpi"><div className="lbl"><Icon name="shield" size={14} />Реально доступно</div><div className={'val ' + (f.available < 0 ? 'neg' : '')}><Money c={f.available} /></div><div className="sub">после платежей, долгов{f.reserve ? ' и резерва' : ''}</div></div>
        <div className="kpi"><div className="lbl"><Icon name="trend" size={14} />Прогноз на конец</div><div className={'val ' + (f.endOfMonth < 0 ? 'neg' : '')}><Money c={f.endOfMonth} /></div><div className="sub">≈ {money(f.variablePerDay)} в день на текущие траты</div></div>
        <div className="kpi"><div className="lbl"><Icon name="coins" size={14} />Можно тратить</div><div className="val"><Money c={f.safePerDay} /></div><div className="sub">в день до конца месяца ({f.daysLeft} дн.)</div></div>
      </div>
      <div className="cards" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(300px,1fr)' }}>
        <div className="card">
          <h3>Баланс и прогноз<span className="aside">— факт, ‑ ‑ прогноз</span></h3>
          <LineChart points={f.series.map((p) => ({ x: p.day, label: String(p.day), a: p.actual, f: p.forecast }))} height={220} />
          <div className="row wrap" style={{ marginTop: 10, gap: 18 }}>
            <div><div className="small muted">Доходы</div><b className="pos"><Money c={cur.income} /></b></div>
            <div><div className="small muted">Расходы</div><b className="neg"><Money c={cur.expense} /></b>{prev.expense > 0 && <span className="small muted"> · {Math.round((cur.expense / prev.expense) * 100)}% от прошлого месяца</span>}</div>
            <div><div className="small muted">Предстоит платежей</div><b><Money c={f.remainingFixed} /></b></div>
            <div><div className="small muted">Ждём возвратов</div><b className="pos"><Money c={f.expectedIn} /></b></div>
            <div><div className="small muted">Должны оплатить</div><b className="neg"><Money c={f.obligationsOut} /></b></div>
          </div>
        </div>
        <div className="card">
          <h3>Семья в этом месяце</h3>
          {[...db.people.map((p) => p.id), 'shared', 'unknown'].map((id) => {
            const v = people.get(id) || { spent: 0, income: 0 };
            if (!v.spent && !v.income && db.people.every((p) => p.id !== id)) return null;
            return (
              <div className="li" key={id}>
                <Owner db={db} id={id} />
                <div className="grow"><div className="t">{ownerInfo(db, id).name}</div><div className="s">{v.income ? 'доход ' + money(v.income) : 'без доходов'}</div></div>
                <div className="r"><b className="money">{money(v.spent)}</b><div className="small muted">расходы</div></div>
              </div>
            );
          })}
          <div className="small muted" style={{ marginTop: 6 }}>Траты «пополам» делятся поровну между участниками.</div>
        </div>
      </div>
      <div className="cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', marginTop: 14 }}>
        <div className="card">
          <h3><Icon name="repeat" size={16} />Ближайшие платежи<span className="aside">{upcoming.length ? money(upcoming.reduce((a, x) => a + x.sub.amount, 0)) : ''}</span></h3>
          {upcoming.length === 0 && <div className="empty small">Все регулярные платежи месяца уже прошли</div>}
          {upcoming.slice(0, 7).map((x) => (
            <div className="li click" key={x.sub.id} onClick={() => go('subscriptions')}>
              <span className={'cat-ico'} style={{ background: x.state === 'overdue' ? 'rgba(214,137,16,.14)' : 'var(--brand-soft)', color: x.state === 'overdue' ? 'var(--warn)' : 'var(--brand)' }}><Icon name={x.state === 'overdue' ? 'alert' : 'clock'} /></span>
              <div className="grow"><div className="t">{x.sub.name}</div><div className="s">{x.state === 'overdue' ? 'ожидалось ' : ''}{dateRu(x.due)}</div></div>
              <Owner db={db} id={x.sub.owner} sm />
              <span className="r money">{money(x.sub.amount)}</span>
            </div>
          ))}
        </div>
        <div className="card">
          <h3><Icon name="handshake" size={16} />Возвраты и долги<span className="aside">{open.length || ''}</span></h3>
          {open.length === 0 && <div className="empty small">Нет открытых возвратов и долгов</div>}
          {open.slice(0, 6).map((o) => (
            <div className="li click" key={o.id} onClick={() => go('obligations')}>
              <div className="grow"><div className="t">{o.title}</div><div className="s">{o.due ? 'до ' + dateDe(o.due) : 'без срока'}</div></div>
              <span className={'r money ' + (o.amount > 0 ? 'pos' : 'neg')}>{money(o.amount - o.settled, { sign: true })}</span>
            </div>
          ))}
        </div>
        <div className="card">
          <h3><Icon name="target" size={16} />Бюджеты</h3>
          {budgets.length === 0 && <div className="empty small">Лимиты не заданы.<br /><button className="btn sm" style={{ marginTop: 8 }} onClick={() => go('plans')}>Настроить</button></div>}
          {budgets.slice(0, 6).map((b) => (
            <div key={b.budget.id} style={{ marginBottom: 10 }}>
              <div className="row small"><span>{b.budget.category === '*' ? 'Все расходы' : catOf(db, b.budget.category).name}{b.budget.owner ? ' · ' + ownerInfo(db, b.budget.owner).name : ''}</span><div className="grow" /><span className="money">{money(b.spent)} / {money(b.limit)}</span></div>
              <Progress ratio={b.ratio} />
            </div>
          ))}
        </div>
      </div>
      <div className="cards" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', marginTop: 14 }}>
        <div className="card">
          <h3><Icon name="sparkles" size={16} />Рекомендации</h3>
          <div className="list" style={{ gap: 8 }}>
            {tips.length === 0 && <div className="empty small">Недостаточно данных для советов</div>}
            {tips.map((t, i) => (
              <div key={i} className={'tip ' + t.tone}><div className="ic"><Icon name={t.icon === 'alert' ? 'alert' : t.icon} /></div><div><b>{t.title}</b><p>{t.body}</p></div></div>
            ))}
          </div>
        </div>
        <div className="card">
          <h3><Icon name="list" size={16} />Последние операции<span className="aside"><button className="btn ghost sm" onClick={() => go('transactions')}>Все</button></span></h3>
          {recent.map((t) => (
            <div className="li click" key={t.id} onClick={() => useApp.setState({ editTxn: t.id })} style={{ opacity: t.excluded ? 0.5 : 1 }}>
              <Owner db={db} id={t.owner} sm />
              <div className="grow"><div className="t">{t.payee || '—'}</div><div className="s">{dateRu(t.date)} · {catOf(db, t.category).name}</div></div>
              <span className={'r money ' + (t.amount > 0 ? 'pos' : '')}>{money(t.amount)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
