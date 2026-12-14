// Main screen: Excel-like month table (days × categories) with daily balance.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Db, Txn } from '../../shared/types';
import { buildLedger, dailyBalances, parts } from '../../shared/ledger';
import { monthSubscriptions } from '../../shared/subscriptions';
import { daysInMonth, dateRu, isWeekend, money, monthLabel, pad, todayISO, weekday } from '../../shared/util';
import { Icon } from '../components/Icon';
import { Money, MonthSwitch, Owner, catOf, ownerInfo } from '../components/ui';
import { gf, op, useApp } from '../state';
import { t as tr } from '../../shared/i18n';

interface Cell { total: number; txns: { t: Txn; amount: number; owner: string }[] }

export function MonthGrid({ db }: { db: Db }) {
  const month = useApp((s) => s.month);
  const compact = useApp((s) => s.compact);
  const setMonth = (m: string) => useApp.setState({ month: m });
  const led = useMemo(() => buildLedger(db), [db]);
  const s = led.summaries.get(month);
  const cats = useMemo(() => [...db.categories].filter((c) => !c.hidden).sort((a, b) => (a.kind === 'income' ? -1 : 0) - (b.kind === 'income' ? -1 : 0) || a.order - b.order), [db.categories]);
  const n = daysInMonth(month);
  const today = todayISO();
  const showOwners = db.settings.gridShowOwners;
  const [focus, setFocus] = useState<{ d: number; c: number } | null>(null);
  const [edit, setEdit] = useState<{ d: number; c: number; text: string } | null>(null);
  const [pop, setPop] = useState<{ d: number; c: number; x: number; y: number } | null>(null);
  const [hideEmpty, setHideEmpty] = useState(db.settings.gridHideEmpty);
  const wrap = useRef<HTMLDivElement>(null);

  const grid = useMemo(() => {
    const g: Map<string, Cell> = new Map();
    for (const t of s?.txns || []) {
      if (t.excluded) continue;
      const d = +t.date.slice(8, 10);
      for (const p of parts(t)) {
        const k = d + ':' + p.category;
        const cell = g.get(k) || { total: 0, txns: [] };
        cell.total += p.amount;
        cell.txns.push({ t, amount: p.amount, owner: p.owner });
        g.set(k, cell);
      }
    }
    return g;
  }, [s]);
  const bal = s ? dailyBalances(s) : [];
  const subs = useMemo(() => monthSubscriptions(db, month, today), [db, month, today]);
  const usedCats = cats.filter((c) => !hideEmpty || (s?.byCategory.get(c.id) || 0) !== 0);

  useEffect(() => { setFocus(null); setPop(null); setEdit(null); }, [month]);

  const cellOf = (d: number, ci: number) => grid.get(d + ':' + usedCats[ci]?.id);
  const dateOf = (d: number) => `${month}-${pad(d)}`;

  const commitEdit = async () => {
    if (!edit) return;
    const cat = usedCats[edit.c];
    const raw = edit.text.trim();
    setEdit(null);
    if (!raw) return;
    const val = Math.round(Math.abs(parseFloat(raw.replace(/\s/g, '').replace(',', '.'))) * 100);
    if (!isFinite(val) || !val) return;
    const signed = cat.kind === 'income' ? val : -val;
    const cell = cellOf(edit.d, edit.c);
    if (cell && cell.txns.length === 1 && !cell.txns[0].t.splits?.length && cell.txns[0].t.source !== 'import') {
      await op('updateTxns', [cell.txns[0].t.id], { amount: signed });
    } else {
      await op('addTxn', { date: dateOf(edit.d), amount: signed, category: cat.id, payee: cat.name, account: 'cash' });
    }
  };

  const openPop = (d: number, c: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const x = Math.min(window.innerWidth - 400, Math.max(10, r.left - 120));
    const y = r.bottom + 330 > window.innerHeight ? Math.max(50, r.top - 330) : r.bottom + 4;
    setPop({ d, c, x, y });
  };

  // keyboard navigation like a spreadsheet
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!focus || edit || useApp.getState().editTxn || useApp.getState().palette) return;
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      const mv = (dd: number, dc: number) => { e.preventDefault(); setPop(null); setFocus({ d: Math.min(n, Math.max(1, focus.d + dd)), c: Math.min(usedCats.length - 1, Math.max(0, focus.c + dc)) }); };
      if (e.key === 'ArrowDown') mv(1, 0);
      else if (e.key === 'ArrowUp') mv(-1, 0);
      else if (e.key === 'ArrowLeft' && !e.altKey) mv(0, -1);
      else if (e.key === 'ArrowRight' && !e.altKey) mv(0, 1);
      else if (e.key === 'Tab') mv(0, e.shiftKey ? -1 : 1);
      else if (e.key === 'Enter') {
        e.preventDefault();
        const el = wrap.current?.querySelector(`[data-cell="${focus.d}:${focus.c}"]`) as HTMLElement | null;
        if (el) openPop(focus.d, focus.c, el);
      } else if (e.key === 'Escape') { setPop(null); setFocus(null); }
      else if (/^[0-9,.]$/.test(e.key) && !e.ctrlKey) { e.preventDefault(); setPop(null); setEdit({ ...focus, text: e.key }); }
      else if (e.key === 'F2') { e.preventDefault(); const c = cellOf(focus.d, focus.c); setEdit({ ...focus, text: c ? (Math.abs(c.total) / 100).toFixed(2).replace('.', ',') : '' }); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  useEffect(() => {
    if (!focus) return;
    const el = wrap.current?.querySelector(`[data-cell="${focus.d}:${focus.c}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [focus]);

  useEffect(() => {
    if (!pop) return;
    const h = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.popover,.cellv,.overlay')) setPop(null); };
    window.addEventListener('mousedown', h);
    return () => window.removeEventListener('mousedown', h);
  }, [pop]);

  if (!s) return <div className="page"><MonthSwitch month={month} onChange={setMonth} /><div className="empty">{tr('Нет данных за')}{' '}{monthLabel(month)}</div></div>;
  const change = s.end - s.start;
  const isCurrent = month === today.slice(0, 7);

  return (
    <div className="page flush">
      <div className="mg-top">
        <MonthSwitch month={month} onChange={setMonth} />
        <div className="mg-sum">
          <div className="mg-pill"><div className="l">{tr('Начало')}</div><div className="v"><Money c={s.start} /></div></div>
          <div className="mg-pill"><div className="l">{tr('Доходы')}</div><div className="v pos"><Money c={s.income} /></div></div>
          <div className="mg-pill"><div className="l">{tr('Расходы')}</div><div className="v neg"><Money c={s.expense} /></div></div>
          {s.savings !== 0 && <div className="mg-pill"><div className="l">{tr('В копилку')}</div><div className="v"><Money c={s.savings} /></div></div>}
          <div className="mg-pill"><div className="l">{tr('Изменение')}</div><div className={'v ' + (change >= 0 ? 'pos' : 'neg')}><Money c={change} sign /></div></div>
          <div className="mg-pill hero"><div className="l">{isCurrent ? tr('Сейчас') : tr('Конец месяца')}</div><div className="v"><Money c={isCurrent ? bal[+today.slice(8) - 1] ?? s.end : s.end} /></div></div>
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button className={'btn sm ' + (hideEmpty ? 'primary' : 'ghost')} title={tr('Скрыть пустые категории')} onClick={() => setHideEmpty(!hideEmpty)}><Icon name="filter" /></button>
          <button className={'btn sm ' + (compact ? 'primary' : 'ghost')} title={tr('Компактный режим')} onClick={() => useApp.setState({ compact: !compact })}><Icon name="minimize" /></button>
          <button className="btn sm ghost" title={tr('Полный экран (F11)')} onClick={() => gf().toggleFullscreen()}><Icon name="maximize" /></button>
          <button className="btn sm primary" onClick={() => useApp.setState({ newTxn: { date: isCurrent ? today : `${month}-01` } })}><Icon name="plus" />{tr('Операция')}</button>
        </div>
      </div>
      {!compact && subs.length > 0 && (
        <div className="subs-strip">
          {subs.map((x) => (
            <div key={x.sub.id} className={'sub-chip ' + x.state} title={`${x.sub.name}: ${x.state === 'paid' ? tr('оплачено ') + dateRu(x.due) : x.state === 'upcoming' ? tr('ожидается ') + dateRu(x.due) : x.state === 'overdue' ? tr('не найдено списание (ожидалось ') + dateRu(x.due) + ')' : tr('не в этом месяце')}${x.increase ? tr(' · подорожание +') + money(x.increase) : ''}`}
              onClick={() => (x.paid ? useApp.setState({ editTxn: x.paid.id }) : useApp.getState().go('subscriptions'))}>
              <span className="st"><Icon name={x.state === 'paid' ? 'check' : x.state === 'overdue' ? 'alert' : 'clock'} /></span>
              <b>{x.sub.name}</b>
              <span className="money">{money(x.lastAmount ?? x.sub.amount)}</span>
              {x.increase ? <span className="neg small">▲</span> : null}
              <span className="muted small">{+x.due.slice(8)}.</span>
              <Owner db={db} id={x.sub.owner} sm />
            </div>
          ))}
        </div>
      )}
      <div className="mg-wrap" ref={wrap}>
        <table className="mg">
          <thead>
            <tr>
              <th className="day">{tr('День')}</th>
              {usedCats.map((c) => <th key={c.id} title={c.name}><div className="ch"><i style={{ background: c.color }} />{c.short}</div></th>)}
              <th>{tr('За день')}</th>
              <th>{tr('Остаток')}</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: n }, (_, i) => i + 1).map((d) => {
              const date = dateOf(d);
              const cls = [isWeekend(date) ? 'we' : '', date === today ? 'today' : '', date > today ? 'future' : ''].join(' ');
              const dayChange = s.byDay.get(d) || 0;
              return (
                <tr key={d} className={cls}>
                  <td className="day">{d}<span className="wd">{weekday(date)}</span></td>
                  {usedCats.map((c, ci) => {
                    const cell = grid.get(d + ':' + c.id);
                    const isF = focus?.d === d && focus?.c === ci;
                    if (edit && edit.d === d && edit.c === ci) {
                      return <td key={c.id}><input className="cell-edit" autoFocus value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })}
                        onKeyDown={(e) => { if (e.key === 'Enter') { commitEdit(); setFocus({ d: Math.min(n, d + 1), c: ci }); } if (e.key === 'Escape') setEdit(null); if (e.key === 'Tab') { e.preventDefault(); commitEdit(); setFocus({ d, c: Math.min(usedCats.length - 1, ci + 1) }); } }}
                        onBlur={commitEdit} /></td>;
                    }
                    const owners = cell ? [...new Set(cell.txns.map((x) => x.owner))] : [];
                    return (
                      <td key={c.id}>
                        <div data-cell={`${d}:${ci}`} className={'cellv' + (isF ? ' focus' : '') + (cell && cell.total > 0 ? ' inc' : '')}
                          onClick={(e) => { setFocus({ d, c: ci }); if (cell) openPop(d, ci, e.currentTarget); else setPop(null); }}
                          onDoubleClick={() => { setPop(null); setEdit({ d, c: ci, text: '' }); }}>
                          {cell && showOwners && <span className="owners">{owners.slice(0, 3).map((o) => <Owner key={o} db={db} id={o} sm />)}</span>}
                          {cell && cell.txns.length > 1 && <span className="cnt">{cell.txns.length}×</span>}
                          {cell && <span className="amt">{money(c.kind === 'income' ? cell.total : -cell.total, { cur: false })}</span>}
                        </div>
                      </td>
                    );
                  })}
                  <td className={'chg ' + (dayChange > 0 ? 'pos' : dayChange < 0 ? 'neg' : 'muted')}><span className="amt">{dayChange ? money(dayChange, { sign: true, cur: false }) : '·'}</span></td>
                  <td className={'bal ' + (bal[d - 1] < 0 ? 'neg' : '')}><span className="amt">{money(bal[d - 1], { cur: false })}</span></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="day">{tr('Итого')}</td>
              {usedCats.map((c) => { const v = s.byCategory.get(c.id) || 0; return <td key={c.id} className={c.kind === 'income' ? 'pos' : ''}><span className="amt">{v ? money(c.kind === 'income' ? v : -v, { cur: false }) : '—'}</span></td>; })}
              <td className={change >= 0 ? 'pos' : 'neg'}><span className="amt">{money(change, { sign: true, cur: false })}</span></td>
              <td><span className="amt">{money(s.end, { cur: false })}</span></td>
            </tr>
          </tfoot>
        </table>
      </div>
      {!compact && <div className="mg-hint"><span>{tr('Клик — операции в ячейке')}</span><span>{tr('Двойной клик или цифра — быстро добавить сумму')}</span><span>{tr('Стрелки / Tab — перемещение')}</span><span><span className="kbd">Alt</span>+<span className="kbd">←</span>/<span className="kbd">→</span>{' '}{tr('— месяц')}</span></div>}
      {pop && <CellPopover db={db} cell={cellOf(pop.d, pop.c)} date={dateOf(pop.d)} catId={usedCats[pop.c].id} x={pop.x} y={pop.y} onAdd={() => { setPop(null); setEdit({ d: pop.d, c: pop.c, text: '' }); }} />}
    </div>
  );
}

function CellPopover({ db, cell, date, catId, x, y, onAdd }: { db: Db; cell?: Cell; date: string; catId: string; x: number; y: number; onAdd: () => void }) {
  const cat = catOf(db, catId);
  return (
    <div className="popover" style={{ left: x, top: y }}>
      <h4><span className="chip"><span className="dot" style={{ background: cat.color }} />{cat.name}</span><span className="muted">{dateRu(date)}</span><div className="grow" /><button className="btn sm ghost" onClick={onAdd}><Icon name="plus" />{tr('Добавить')}</button></h4>
      {cell?.txns.map(({ t, amount, owner }, i) => (
        <div key={t.id + i} className="li click" onClick={() => useApp.setState({ editTxn: t.id })}>
          <Owner db={db} id={owner} title={ownerInfo(db, owner).name} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="t">{t.payee || '—'}{t.splits?.length ? <span className="chip" style={{ marginLeft: 6 }}>{tr('часть')}</span> : null}</div>
            <div className="s">{db.accounts.find((a) => a.id === t.account)?.name}{t.memo ? ' · ' + t.memo : ''}{t.note ? ' · ' + t.note : ''}</div>
          </div>
          <span className={'r money ' + (amount > 0 ? 'pos' : '')}>{money(amount)}</span>
        </div>
      ))}
    </div>
  );
}
