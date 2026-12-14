// Edit / create a transaction, split it across people and categories, mark refunds.
import { useMemo, useState } from 'react';
import type { Db, Split, Txn } from '../../shared/types';
import { dateDe, money, todayISO } from '../../shared/util';
import { AccountSelect, ask, CategorySelect, Field, Modal, MoneyInput, Owner, OwnerSelect, Switch, catOf, ownerInfo } from './ui';
import { Icon } from './Icon';
import { op, useApp } from '../state';
import { t as tr } from '../../shared/i18n';

export function TxnEditor({ db }: { db: Db }) {
  const id = useApp((s) => s.editTxn);
  const prefill = useApp((s) => s.newTxn);
  const close = () => useApp.setState({ editTxn: null, newTxn: null });
  const orig = id ? db.txns.find((t) => t.id === id) : undefined;
  if (!orig && !prefill) return null;
  return <Editor key={id || 'new'} db={db} orig={orig} prefill={prefill || undefined} close={close} />;
}

function Editor({ db, orig, prefill, close }: { db: Db; orig?: Txn; prefill?: { date?: string; category?: string; amount?: number }; close: () => void }) {
  const isNew = !orig;
  const [t, setT] = useState<Partial<Txn>>(() => orig ? { ...orig } : {
    date: prefill?.date || todayISO(), amount: prefill?.amount ?? null as any, payee: '', memo: '', category: prefill?.category || '', owner: '', account: 'cash',
  });
  const [sign, setSign] = useState<1 | -1>(() => (orig ? (orig.amount >= 0 ? 1 : -1) : prefill?.category && catOf(db, prefill.category).kind === 'income' ? 1 : -1));
  const [abs, setAbs] = useState<number | null>(orig ? Math.abs(orig.amount) : prefill?.amount != null ? Math.abs(prefill.amount) : null);
  const [learn, setLearn] = useState(true);
  const [splitMode, setSplitMode] = useState(!!orig?.splits?.length);
  const [splits, setSplits] = useState<Split[]>(() => orig?.splits?.length ? orig.splits.map((s) => ({ ...s })) : []);
  const [refund, setRefund] = useState<number | null>(null);
  const amount = abs == null ? null : abs * sign;
  const set = (p: Partial<Txn>) => setT({ ...t, ...p });

  const splitSum = splits.reduce((a, s) => a + s.amount, 0);
  const splitOk = !splitMode || (amount != null && splitSum === amount && splits.length >= 2);
  const related = useMemo(() => {
    if (!orig) return [];
    return db.txns.filter((x) => x.refundOf === orig.id || x.id === orig.refundOf || x.duplicateOf === orig.id || x.id === orig.duplicateOf);
  }, [db, orig]);
  const obligation = orig ? db.obligations.find((o) => o.linkedTxn === orig.id) : undefined;

  const startSplit = () => {
    const a = amount || 0;
    const half = Math.round(a / 2);
    setSplits([
      { amount: half, category: t.category || 'personal', owner: db.people[0]?.id || 'unknown' },
      { amount: a - half, category: t.category || 'personal', owner: db.people[1]?.id || 'unknown' },
    ]);
    setSplitMode(true);
  };

  const save = async () => {
    if (amount == null || !t.date) return;
    if (isNew) {
      await op('addTxn', { date: t.date, amount, payee: t.payee || '', memo: t.memo || '', category: t.category || undefined, owner: t.owner || undefined, account: t.account, note: t.note });
      close();
      return;
    }
    const patch: any = {};
    for (const k of ['date', 'payee', 'memo', 'category', 'owner', 'account', 'note', 'excluded'] as const) if ((t as any)[k] !== (orig as any)[k]) patch[k] = (t as any)[k];
    if (amount !== orig!.amount) patch.amount = amount;
    if (patch.excluded === false) patch.excludeReason = undefined;
    if (patch.excluded === true) patch.excludeReason = 'manual';
    if (Object.keys(patch).length) await op('updateTxns', [orig!.id], patch, { learn: learn && ('category' in patch || 'owner' in patch) });
    const before = JSON.stringify(orig!.splits || []);
    const after = JSON.stringify(splitMode ? splits : []);
    if (before !== after) await op('splitTxn', orig!.id, splitMode ? splits : []);
    if (refund) await op('expectRefund', orig!.id, refund);
    close();
  };

  const del = async () => {
    if (await ask(tr('Удалить операцию «{payee}» на {1}?\nЕё можно будет вернуть кнопкой «Отменить».', { payee: orig!.payee, '1': money(orig!.amount) }), tr('Удалить'), true)) {
      await op('deleteTxns', [orig!.id]);
      close();
    }
  };

  return (
    <Modal title={isNew ? tr('Новая операция') : tr('Операция')} onClose={close} size="wide" footer={<>
      {!isNew && <button className="btn ghost danger" onClick={del}><Icon name="trash" />{tr('Удалить')}</button>}
      <div className="grow" />
      <button className="btn" onClick={close}>{tr('Отмена')}</button>
      <button className="btn primary" onClick={save} disabled={amount == null || !splitOk}><Icon name="check" />{tr('Сохранить')}</button>
    </>}>
      <div className="row">
        <div className="seg">
          <button className={sign < 0 ? 'on' : ''} onClick={() => setSign(-1)}>{tr('Расход')}</button>
          <button className={sign > 0 ? 'on' : ''} onClick={() => setSign(1)}>{tr('Доход / возврат')}</button>
        </div>
        {orig?.source && <span className="chip">{{ import: tr('Импорт'), manual: tr('Вручную'), migration: tr('Из GeldFlow 3'), auto: tr('Авто') }[orig.source]}{orig.file ? ' · ' + orig.file : ''}</span>}
        {orig?.status === 'pending' && <span className="chip">{tr('в обработке')}</span>}
      </div>
      <div className="grid3">
        <Field label={tr('Сумма, €')}><MoneyInput value={abs} onChange={(v) => setAbs(v == null ? null : Math.abs(v))} autoFocus={isNew} onEnter={save} /></Field>
        <Field label={tr('Дата')}><input className="input" type="date" value={t.date} onChange={(e) => set({ date: e.target.value })} /></Field>
        <Field label={tr('Счёт')}><AccountSelect db={db} value={t.account || 'cash'} onChange={(v) => set({ account: v })} /></Field>
      </div>
      <div className="grid2">
        <Field label={tr('Получатель / магазин')}><input className="input" value={t.payee || ''} onChange={(e) => set({ payee: e.target.value })} placeholder={tr('Например, Lidl')} /></Field>
        <Field label={tr('Комментарий')}><input className="input" value={t.note || ''} onChange={(e) => set({ note: e.target.value })} placeholder={tr('Заметка для себя')} /></Field>
      </div>
      {!splitMode && (
        <div className="grid2">
          <Field label={tr('Категория')} hint={isNew && !t.category ? tr('Пусто — определит автоматически') : undefined}>
            <CategorySelect db={db} value={t.category || ''} onChange={(v) => set({ category: v })} includeAll={isNew ? tr('Автоматически') : undefined} />
          </Field>
          <Field label={tr('Чей расход')} hint={isNew && !t.owner ? tr('Пусто — по правилам (карта, магазин)') : undefined}>
            <OwnerSelect db={db} value={t.owner || ''} onChange={(v) => set({ owner: v })} includeAll={isNew ? tr('Автоматически') : undefined} />
          </Field>
        </div>
      )}
      {!isNew && !splitMode && (t.category !== orig!.category || t.owner !== orig!.owner) && (
        <label className="row small" style={{ cursor: 'pointer' }}>
          <Switch on={learn} onChange={setLearn} />
          {tr('Запомнить для «')}{orig!.payee}{tr('» — так же распределять будущие операции')}
        </label>
      )}
      {t.memo && <Field label={tr('Назначение платежа')}><div className="small text-2" style={{ userSelect: 'text', whiteSpace: 'pre-wrap', background: 'var(--bg-2)', padding: '8px 10px', borderRadius: 9 }}>{t.memo}</div></Field>}
      {orig?.why && <div className="small muted"><Icon name="wand" size={13} /> {orig.why}</div>}

      {!isNew && (
        <>
          <div className="sep" />
          <div className="row">
            <b>{tr('Разделить покупку')}</b>
            <span className="small muted">{tr('между людьми и категориями')}</span>
            <div className="grow" />
            {splitMode ? <button className="btn sm ghost" onClick={() => { setSplitMode(false); setSplits([]); }}>{tr('Не делить')}</button> : <button className="btn sm" onClick={startSplit}><Icon name="split" />{tr('Разделить')}</button>}
          </div>
          {splitMode && (
            <div className="list" style={{ gap: 6 }}>
              {splits.map((s, i) => (
                <div className="split-row" key={i}>
                  <MoneyInput value={s.amount} onChange={(v) => setSplits(splits.map((x, j) => (j === i ? { ...x, amount: v ?? 0 } : x)))} className="sm" />
                  <CategorySelect db={db} value={s.category} onChange={(v) => setSplits(splits.map((x, j) => (j === i ? { ...x, category: v } : x)))} className="sm" />
                  <OwnerSelect db={db} value={s.owner} onChange={(v) => setSplits(splits.map((x, j) => (j === i ? { ...x, owner: v } : x)))} className="sm" />
                  <button className="btn ghost icon sm" onClick={() => setSplits(splits.filter((_, j) => j !== i))}><Icon name="x" /></button>
                </div>
              ))}
              <div className="row small">
                <button className="btn sm ghost" onClick={() => setSplits([...splits, { amount: (amount || 0) - splitSum, category: t.category || 'personal', owner: 'unknown' }])}><Icon name="plus" />{tr('Часть')}</button>
                <div className="grow" />
                <span className={splitSum === amount ? 'pos' : 'neg'}>{tr('Распределено')}{' '}{money(splitSum)}{' '}{tr('из')}{' '}{money(amount || 0)}</span>
              </div>
            </div>
          )}
          <div className="sep" />
          <div className="row wrap">
            <label className="row small" style={{ cursor: 'pointer' }}>
              <Switch on={!!t.excluded} onChange={(v) => set({ excluded: v })} />
              {tr('Не учитывать в бюджете')}{' '}{orig!.excludeReason && orig!.excluded ? `(${{ duplicate: tr('дубликат'), transfer: tr('перевод'), manual: tr('вручную'), paylater: tr('PayPal «позже»') }[orig!.excludeReason]})` : ''}
            </label>
            <div className="grow" />
            {orig!.amount < 0 && !obligation && (refund == null
              ? <button className="btn sm" onClick={() => setRefund(Math.abs(orig!.amount))}><Icon name="arrow-down-left" />{tr('Жду возврат')}</button>
              : <div className="row small">{tr('Возврат:')}{' '}<MoneyInput value={refund} onChange={(v) => setRefund(v == null ? null : Math.abs(v))} className="sm" /><button className="btn ghost icon sm" onClick={() => setRefund(null)}><Icon name="x" /></button></div>)}
            {obligation && <span className="chip on"><Icon name="clock" size={12} />{obligation.title}: {money(obligation.amount - obligation.settled)}</span>}
          </div>
          {related.length > 0 && (
            <div>
              <div className="small muted" style={{ marginBottom: 4 }}>{tr('Связанные операции')}</div>
              {related.map((r) => (
                <div key={r.id} className="li click" onClick={() => useApp.setState({ editTxn: r.id })}>
                  <Owner db={db} id={r.owner} sm />
                  <span className="t">{r.payee}</span>
                  <span className="s">{dateDe(r.date)} · {r.id === orig!.refundOf ? tr('исходная покупка') : r.refundOf === orig!.id ? tr('возврат') : tr('дубликат')}</span>
                  <span className="r money">{money(r.amount)}</span>
                </div>
              ))}
            </div>
          )}
          {orig!.splits?.length ? null : <div className="small muted">{tr('Владелец:')}{' '}{ownerInfo(db, orig!.owner).name}</div>}
        </>
      )}
    </Modal>
  );
}
