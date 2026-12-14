// Refunds, deposits (Kaution), PayPal pay-later, installments and debts.
import { useMemo, useState } from 'react';
import type { Db, Obligation } from '../../shared/types';
import { forecast } from '../../shared/analytics';
import { buildLedger } from '../../shared/ledger';
import { dateDe, diffDays, money, todayISO, uid } from '../../shared/util';
import { Icon } from '../components/Icon';
import { Empty, Field, Modal, MoneyInput, OwnerSelect, PageHead, Progress, Seg, ask, ownerInfo } from '../components/ui';
import { op, useApp } from '../state';
import { t as tr } from '../../shared/i18n';

const KINDS: Record<Obligation['kind'], { label: string; icon: string; dir: 1 | -1 }> = {
  refund: { label: 'Возврат', icon: 'arrow-down-left', dir: 1 },
  deposit: { label: 'Залог (Kaution)', icon: 'shield', dir: 1 },
  loan: { label: 'Дали в долг', icon: 'handshake', dir: 1 },
  paylater: { label: 'PayPal «Позже»', icon: 'clock', dir: -1 },
  installment: { label: 'Рассрочка', icon: 'calendar', dir: -1 },
  debt: { label: 'Наш долг', icon: 'landmark', dir: -1 },
};

export function Obligations({ db }: { db: Db }) {
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [edit, setEdit] = useState<Obligation | null>(null);
  const [settle, setSettle] = useState<Obligation | null>(null);
  const f = useMemo(() => forecast(db, buildLedger(db)), [db]);
  const list = db.obligations.filter((o) => (tab === 'open' ? o.status === 'open' : o.status !== 'open')).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
  const today = todayISO();
  const blank = (kind: Obligation['kind']): Obligation => ({ id: uid('ob-'), kind, title: '', counterparty: '', amount: 0, settled: 0, created: today, owner: 'unknown', settlements: [], status: 'open', auto: false });

  return (
    <div className="page">
      <PageHead title={tr('Возвраты и обязательства')} sub={tr('Ожидаемые возвраты, залоги, оплата PayPal «позже», рассрочки и долги. Поступления сопоставляются автоматически.')}>
        <select className="select" value="" onChange={(e) => e.target.value && setEdit(blank(e.target.value as any))}>
          <option value="">{tr('+ Добавить…')}</option>
          {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{tr(v.label)}</option>)}
        </select>
      </PageHead>
      <div className="kpis">
        <div className="kpi hero"><div className="lbl">{tr('Реально доступно')}</div><div className="val money">{money(f.available)}</div><div className="sub">{tr('остаток − платежи месяца − долги')}{f.reserve ? tr(' − резерв') : ''}</div></div>
        <div className="kpi"><div className="lbl">{tr('Ждём поступлений')}</div><div className="val money pos">{money(f.expectedIn)}</div></div>
        <div className="kpi"><div className="lbl">{tr('Должны оплатить')}</div><div className="val money neg">{money(f.obligationsOut)}</div></div>
        <div className="kpi"><div className="lbl">{tr('С учётом возвратов')}</div><div className="val money">{money(f.available + f.expectedIn)}</div><div className="sub">{tr('если всё вернут')}</div></div>
      </div>
      <div className="row" style={{ marginBottom: 12 }}><Seg value={tab} onChange={setTab} options={[['open', tr('Открытые ({length})', { length: db.obligations.filter((o) => o.status === 'open').length })], ['done', tr('Закрытые')]]} /></div>
      {list.length === 0 && <div className="card"><Empty icon="handshake" title={tab === 'open' ? tr('Открытых обязательств нет') : tr('Закрытых пока нет')}>{tr('Отметьте покупку «Жду возврат» в карточке операции, или добавьте залог/долг кнопкой выше.')}</Empty></div>}
      <div className="cards" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))' }}>
        {list.map((o) => {
          const k = KINDS[o.kind];
          const left = o.amount - o.settled;
          const days = o.due ? diffDays(today, o.due) : null;
          const ratio = o.amount ? o.settled / o.amount : 0;
          return (
            <div className="card" key={o.id}>
              <div className="row">
                <span className="cat-ico" style={{ background: k.dir > 0 ? 'rgba(19,153,111,.12)' : 'rgba(217,58,74,.1)', color: k.dir > 0 ? 'var(--pos)' : 'var(--neg)' }}><Icon name={k.icon} /></span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <b className="ell1" style={{ display: 'block' }}>{o.title}</b>
                  <div className="small muted">{tr(k.label)} · {ownerInfo(db, o.owner).name}{o.counterparty ? ' · ' + o.counterparty : ''}</div>
                </div>
                <div style={{ textAlign: 'right' }}><b className={'money ' + (o.amount > 0 ? 'pos' : 'neg')} style={{ fontSize: 16 }}>{money(left, { sign: true })}</b><div className="small muted">{tr('из')}{' '}{money(Math.abs(o.amount))}</div></div>
              </div>
              <div style={{ margin: '10px 0 8px' }}><Progress ratio={Math.abs(ratio)} /></div>
              <div className="row wrap small" style={{ gap: 6 }}>
                {o.due && <span className="chip" style={{ color: days != null && days < 0 && o.status === 'open' ? 'var(--neg)' : days != null && days <= 3 ? 'var(--warn)' : undefined }}><Icon name="calendar" size={12} />{days != null && days < 0 && o.status === 'open' ? tr('просрочено ') : tr('до ')}{dateDe(o.due)}</span>}
                {o.installments && <span className="chip">{o.installments.paid}/{o.installments.count}{' '}{tr('платежей')}</span>}
                {o.linkedTxn && <button className="chip" onClick={() => useApp.setState({ editTxn: o.linkedTxn! })}><Icon name="link" size={12} />{tr('покупка')}</button>}
                {o.settlements.length > 0 && <span className="chip">{o.settlements.length}{' '}{tr('поступл.')}</span>}
                <div className="grow" />
                {o.status === 'open' && <button className="btn sm" onClick={() => setSettle(o)}><Icon name="check" />{tr('Учесть платёж')}</button>}
                <button className="btn sm ghost icon" onClick={() => setEdit({ ...o })}><Icon name="edit" /></button>
              </div>
              {o.note && <div className="small text-2" style={{ marginTop: 8 }}>{o.note}</div>}
            </div>
          );
        })}
      </div>
      {edit && <ObEditor db={db} o={edit} close={() => setEdit(null)} />}
      {settle && <Settle db={db} o={settle} close={() => setSettle(null)} />}
    </div>
  );
}

function ObEditor({ db, o: o0, close }: { db: Db; o: Obligation; close: () => void }) {
  const [o, setO] = useState(o0);
  const k = KINDS[o.kind];
  const set = (p: Partial<Obligation>) => setO({ ...o, ...p });
  const isNew = !db.obligations.some((x) => x.id === o.id);
  const save = async () => {
    const amount = Math.abs(o.amount) * k.dir;
    await op('putItem', 'obligations', { ...o, amount, title: o.title || tr(k.label) + (o.counterparty ? ' · ' + o.counterparty : '') }, `${tr(k.label)}: ${o.title || o.counterparty}`);
    close();
  };
  return (
    <Modal title={(isNew ? tr('Новое: ') : '') + tr(k.label)} onClose={close} footer={<>
      {!isNew && <button className="btn ghost danger" onClick={async () => { if (await ask(tr('Удалить запись?'), tr('Удалить'), true)) { await op('removeItem', 'obligations', o.id, tr('обязательство удалено')); close(); } }}><Icon name="trash" /></button>}
      {!isNew && o.status === 'open' && <button className="btn ghost" onClick={async () => { await op('putItem', 'obligations', { ...o, status: 'done' }, tr('закрыто')); close(); }}>{tr('Закрыть')}</button>}
      {!isNew && o.status !== 'open' && <button className="btn ghost" onClick={async () => { await op('putItem', 'obligations', { ...o, status: 'open' }, tr('открыто снова')); close(); }}>{tr('Открыть снова')}</button>}
      <div className="grow" />
      <button className="btn" onClick={close}>{tr('Отмена')}</button>
      <button className="btn primary" onClick={save} disabled={!o.amount}>{tr('Сохранить')}</button>
    </>}>
      <div className="grid2">
        <Field label={tr('Название')}><input className="input" value={o.title} autoFocus onChange={(e) => set({ title: e.target.value })} placeholder={o.kind === 'deposit' ? 'freenet Kaution' : ''} /></Field>
        <Field label={tr('Кто / где')}><input className="input" value={o.counterparty} onChange={(e) => set({ counterparty: e.target.value })} /></Field>
      </div>
      <div className="grid3">
        <Field label={k.dir > 0 ? tr('Сумма к получению, €') : tr('Сумма к оплате, €')}><MoneyInput value={Math.abs(o.amount)} onChange={(v) => set({ amount: Math.abs(v || 0) * k.dir })} /></Field>
        <Field label={tr('Срок')}><input className="input" type="date" value={o.due || ''} onChange={(e) => set({ due: e.target.value || undefined })} /></Field>
        <Field label={tr('Чьё')}><OwnerSelect db={db} value={o.owner} onChange={(v) => set({ owner: v })} /></Field>
      </div>
      {o.kind === 'installment' && (
        <div className="grid3">
          <Field label={tr('Платежей всего')}><input className="input" type="number" min={1} value={o.installments?.count || 3} onChange={(e) => set({ installments: { count: +e.target.value || 1, paid: o.installments?.paid || 0, every: 'month' } })} /></Field>
          <Field label={tr('Уже оплачено')}><input className="input" type="number" min={0} value={o.installments?.paid || 0} onChange={(e) => set({ installments: { count: o.installments?.count || 3, paid: +e.target.value || 0, every: 'month' } })} /></Field>
        </div>
      )}
      <Field label={tr('Заметка')}><textarea className="input" rows={2} value={o.note || ''} onChange={(e) => set({ note: e.target.value || undefined })} /></Field>
    </Modal>
  );
}

function Settle({ db, o, close }: { db: Db; o: Obligation; close: () => void }) {
  const left = o.amount - o.settled;
  const cands = useMemo(() => db.txns
    .filter((t) => !o.settlements.includes(t.id) && t.id !== o.linkedTxn && Math.sign(t.amount) === Math.sign(left) && t.date >= o.created)
    .map((t) => ({ t, score: Math.abs(Math.abs(t.amount) - Math.abs(left)) / Math.max(1, Math.abs(left)) + Math.abs(diffDays(o.created, t.date)) / 400 }))
    .sort((a, b) => a.score - b.score).slice(0, 15), [db, o, left]);
  return (
    <Modal title={tr('Учесть платёж: {title}', { title: o.title })} onClose={close}>
      <div className="small muted">{tr('Выберите поступление или списание, которым закрывается обязательство (осталось')}{' '}{money(left, { sign: true })}).</div>
      {cands.length === 0 && <Empty title={tr('Подходящих операций нет')}>{tr('Загрузите свежую выписку.')}</Empty>}
      {cands.map(({ t }) => (
        <div key={t.id} className="li click" onClick={async () => { await op('settleObligation', o.id, t.id); close(); }}>
          <span className="num small">{dateDe(t.date)}</span>
          <div className="grow"><div className="t">{t.payee}</div><div className="s">{t.memo}</div></div>
          <span className={'r money ' + (t.amount > 0 ? 'pos' : '')}>{money(t.amount)}</span>
        </div>
      ))}
    </Modal>
  );
}
