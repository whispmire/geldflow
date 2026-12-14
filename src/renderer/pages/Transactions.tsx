// All transactions: search, filters, bulk edit; also the review queue.
import { useEffect, useMemo, useState } from 'react';
import type { Db } from '../../shared/types';
import { dateDe, money, monthLabel, monthOf, sum, words } from '../../shared/util';
import { Icon } from '../components/Icon';
import { AccountSelect, CategorySelect, Empty, Owner, OwnerSelect, PageHead, ask, catOf } from '../components/ui';
import { op, useApp } from '../state';
import { t as tr } from '../../shared/i18n';

export function Transactions({ db, review }: { db: Db; review?: boolean }) {
  const f = useApp((s) => s.filter);
  const setFilter = useApp((s) => s.setFilter);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(300);
  useEffect(() => { setSel(new Set()); setLimit(300); }, [f, review]);
  const months = useMemo(() => [...new Set(db.txns.map((t) => monthOf(t.date)))].sort().reverse(), [db.txns]);

  const list = useMemo(() => {
    const w = words(f.q);
    const num = f.q.replace(',', '.').match(/^-?\d+(\.\d+)?$/) ? Math.round(Math.abs(parseFloat(f.q.replace(',', '.'))) * 100) : null;
    return db.txns.filter((t) => {
      if (review) return !!t.review && !t.excluded;
      if (f.month !== 'all' && monthOf(t.date) !== f.month) return false;
      if (f.category && t.category !== f.category && !t.splits?.some((s) => s.category === f.category)) return false;
      if (f.owner && t.owner !== f.owner && !t.splits?.some((s) => s.owner === f.owner)) return false;
      if (f.account && t.account !== f.account) return false;
      if (f.kind === 'in' && t.amount <= 0) return false;
      if (f.kind === 'out' && t.amount >= 0) return false;
      if (f.kind === 'review' && !t.review) return false;
      if (f.kind === 'excluded' && !t.excluded) return false;
      if (f.kind === 'unknown' && t.owner !== 'unknown') return false;
      if (w) {
        if (num != null) { if (Math.abs(t.amount) !== num) return false; }
        else if (!words(`${t.payee} ${t.memo} ${t.note || ''} ${catOf(db, t.category).name}`).includes(w)) return false;
      }
      return true;
    }).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [db, f, review]);

  const total = sum(list.filter((t) => !t.excluded), (t) => t.amount);
  const ids = [...sel];
  const bulk = async (patch: any) => { await op('updateTxns', ids, patch, { learn: true }); setSel(new Set()); };
  const toggle = (id: string) => { const s = new Set(sel); if (s.has(id)) s.delete(id); else s.add(id); setSel(s); };
  const shown = list.slice(0, limit);

  return (
    <div className="page">
      <PageHead title={review ? tr('Проверка') : tr('Операции')} sub={review ? tr('Операции, где GeldFlow не уверен в категории или владельце. Исправьте — и правило запомнится.') : tr('{length} операций · итог {1}', { length: list.length, '1': money(total, { sign: true }) })}>
        {review && list.length > 0 && <button className="btn primary" onClick={() => op('reviewed', list.map((t) => t.id))}><Icon name="check" />{tr('Всё верно (')}{list.length})</button>}
        {!review && <button className="btn primary" onClick={() => useApp.setState({ newTxn: {} })}><Icon name="plus" />{tr('Операция')}</button>}
      </PageHead>
      {!review && (
        <div className="row wrap" style={{ marginBottom: 12 }}>
          <div style={{ position: 'relative' }} className="grow">
            <input className="input" style={{ width: '100%', paddingLeft: 34 }} placeholder={tr('Поиск: магазин, назначение, сумма…')} value={f.q} onChange={(e) => setFilter({ q: e.target.value })} />
            <Icon name="search" size={16} className="muted" style={{ position: 'absolute', left: 11, top: 9 }} />
          </div>
          <select className="select" value={f.month} onChange={(e) => setFilter({ month: e.target.value })}>
            <option value="all">{tr('Все месяцы')}</option>
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
          <CategorySelect db={db} value={f.category} onChange={(v) => setFilter({ category: v })} includeAll={tr('Все категории')} />
          <OwnerSelect db={db} value={f.owner} onChange={(v) => setFilter({ owner: v })} includeAll={tr('Все люди')} />
          <AccountSelect db={db} value={f.account} onChange={(v) => setFilter({ account: v })} includeAll={tr('Все счета')} />
          <select className="select" value={f.kind} onChange={(e) => setFilter({ kind: e.target.value as any })}>
            <option value="all">{tr('Все типы')}</option><option value="out">{tr('Расходы')}</option><option value="in">{tr('Поступления')}</option>
            <option value="review">{tr('На проверку')}</option><option value="unknown">{tr('Без владельца')}</option><option value="excluded">{tr('Не учитываются')}</option>
          </select>
          {(f.q || f.month !== 'all' || f.category || f.owner || f.account || f.kind !== 'all') && <button className="btn ghost" onClick={() => setFilter({ q: '', month: 'all', category: '', owner: '', account: '', kind: 'all' })}><Icon name="x" />{tr('Сбросить')}</button>}
        </div>
      )}
      {sel.size > 0 && (
        <div className="card flat row wrap" style={{ marginBottom: 12, padding: '10px 14px', background: 'var(--brand-softer)' }}>
          <b>{tr('Выбрано:')}{' '}{sel.size}</b>
          <span className="small muted">{money(sum(list.filter((t) => sel.has(t.id)), (t) => t.amount))}</span>
          <div className="grow" />
          <CategorySelect db={db} value="" onChange={(v) => v && bulk({ category: v })} includeAll={tr('Категория…')} className="sm" />
          <OwnerSelect db={db} value="" onChange={(v) => v && bulk({ owner: v })} includeAll={tr('Владелец…')} className="sm" />
          <button className="btn sm" onClick={() => bulk({ excluded: true, excludeReason: 'manual' })}><Icon name="eye-off" />{tr('Не учитывать')}</button>
          <button className="btn sm" onClick={() => bulk({ excluded: false, excludeReason: undefined })}><Icon name="eye" />{tr('Учитывать')}</button>
          {review && <button className="btn sm" onClick={async () => { await op('reviewed', ids); setSel(new Set()); }}><Icon name="check" />{tr('Проверено')}</button>}
          <button className="btn sm danger" onClick={async () => { if (await ask(tr('Удалить {length} операций? Действие можно отменить (Ctrl+Z).', { length: ids.length }), tr('Удалить'), true)) { await op('deleteTxns', ids); setSel(new Set()); } }}><Icon name="trash" /></button>
        </div>
      )}
      {list.length === 0 ? (
        <div className="card"><Empty icon={review ? 'check' : 'search'} title={review ? tr('Всё проверено') : tr('Ничего не найдено')}>{review ? tr('Новые сомнительные операции появятся здесь после импорта.') : tr('Измените фильтры или поиск.')}</Empty></div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 34 }}><input type="checkbox" checked={sel.size === shown.length && shown.length > 0} onChange={(e) => setSel(e.target.checked ? new Set(shown.map((t) => t.id)) : new Set())} /></th>
                <th style={{ width: 96 }}>{tr('Дата')}</th>
                <th>{tr('Получатель')}</th>
                <th style={{ width: 190 }}>{tr('Категория')}</th>
                <th style={{ width: 150 }}>{tr('Чей')}</th>
                <th style={{ width: 100 }}>{tr('Счёт')}</th>
                <th className="r" style={{ width: 120 }}>{tr('Сумма')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((t) => {
                const c = catOf(db, t.category);
                return (
                  <tr key={t.id} className={(sel.has(t.id) ? 'sel ' : '') + (t.excluded ? 'excluded' : '')}>
                    <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.has(t.id)} onChange={() => toggle(t.id)} /></td>
                    <td className="num nowrap" onClick={() => useApp.setState({ editTxn: t.id })} style={{ cursor: 'pointer' }}>{dateDe(t.date)}</td>
                    <td className="ell" onClick={() => useApp.setState({ editTxn: t.id })} style={{ cursor: 'pointer' }}>
                      <div className="payee ell1" style={{ fontWeight: 560 }}>{t.payee || '—'}
                        {t.splits?.length ? <span className="chip" style={{ marginLeft: 6 }}><Icon name="split" size={11} />{t.splits.length}</span> : null}
                        {t.refundOf ? <span className="chip on" style={{ marginLeft: 6 }}>{tr('возврат')}</span> : null}
                        {t.status === 'pending' ? <span className="chip" style={{ marginLeft: 6 }}>{tr('в обработке')}</span> : null}
                        {t.excluded ? <span className="chip" style={{ marginLeft: 6 }}>{t.excludeReason === 'duplicate' ? tr('дубликат') : t.excludeReason === 'paylater' ? tr('PayPal позже') : tr('не учитывается')}</span> : null}
                      </div>
                      <div className="small muted ell1">{t.review ? <span style={{ color: 'var(--warn)' }}>⚠ {t.review} · </span> : null}{t.memo || t.note || ''}</div>
                    </td>
                    <td>{t.splits?.length ? <span className="muted small">{tr('несколько')}</span> : (
                      <select className="select sm" style={{ width: '100%', borderColor: 'transparent', background: c.color + '14' }} value={t.category} onChange={(e) => op('updateTxns', [t.id], { category: e.target.value }, { learn: true })}>
                        {db.categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>)}
                    </td>
                    <td>{t.splits?.length ? <span className="row" style={{ gap: 2 }}>{t.splits.map((s, i) => <Owner key={i} db={db} id={s.owner} sm />)}</span> : (
                      <div className="row" style={{ gap: 6 }}><Owner db={db} id={t.owner} sm />
                        <OwnerSelect db={db} value={t.owner} onChange={(v) => op('updateTxns', [t.id], { owner: v }, { learn: true })} className="sm" />
                      </div>)}
                    </td>
                    <td className="small text-2">{db.accounts.find((a) => a.id === t.account)?.name || t.account}</td>
                    <td className={'r money nowrap ' + (t.amount > 0 ? 'pos' : '')} style={{ fontWeight: 600 }}>{money(t.amount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {list.length > limit && <div style={{ padding: 12, textAlign: 'center' }}><button className="btn" onClick={() => setLimit(limit + 500)}>{tr('Показать ещё (')}{list.length - limit})</button></div>}
        </div>
      )}
    </div>
  );
}
