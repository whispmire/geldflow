// Subscriptions and contracts: cost, owner, next charge, price history, deadlines.
import { useMemo, useState } from 'react';
import type { Db, Subscription } from '../../shared/types';
import { KNOWN_SERVICES } from '../../shared/defaults';
import { chargesOf, monthlyCost, monthSubscriptions, nextCharge, subscriptionTotals } from '../../shared/subscriptions';
import { dateDe, diffDays, money, monthOf, todayISO, uid } from '../../shared/util';
import { Icon } from '../components/Icon';
import { Spark } from '../components/Charts';
import { CategorySelect, Empty, Field, Modal, MoneyInput, Owner, OwnerSelect, PageHead, Seg, Switch, ask, ownerInfo } from '../components/ui';
import { gf, op, useApp } from '../state';
import { t as tr } from '../../shared/i18n';

const CYCLE: Record<Subscription['cycle'], string> = { week: 'неделя', month: 'месяц', quarter: 'квартал', year: 'год' };

export function Subscriptions({ db }: { db: Db }) {
  const today = todayISO();
  const [tab, setTab] = useState<'active' | 'all'>('active');
  const [edit, setEdit] = useState<Subscription | null>(null);
  const totals = useMemo(() => subscriptionTotals(db.subscriptions), [db.subscriptions]);
  const states = useMemo(() => new Map(monthSubscriptions(db, monthOf(today), today).map((x) => [x.sub.id, x])), [db, today]);
  const list = db.subscriptions.filter((s) => tab === 'all' || s.active).sort((a, b) => Number(b.active) - Number(a.active) || monthlyCost(b) - monthlyCost(a));
  const byOwner = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of db.subscriptions.filter((s) => s.active)) m.set(s.owner, (m.get(s.owner) || 0) + monthlyCost(s));
    return [...m];
  }, [db.subscriptions]);
  const paid = [...states.values()].filter((x) => x.state === 'paid').reduce((a, x) => a + (x.lastAmount || 0), 0);
  const upcoming = [...states.values()].filter((x) => x.state === 'upcoming' || x.state === 'overdue').reduce((a, x) => a + x.sub.amount, 0);

  const newSub = (): Subscription => ({ id: uid('sub-'), name: '', match: '', amount: 0, cycle: 'month', day: 1, owner: 'unknown', category: 'fixed', active: true, history: [], auto: false, confirmed: true });

  return (
    <div className="page">
      <PageHead title={tr('Подписки и договоры')} sub={tr('Находятся автоматически по регулярным списаниям. Цены и даты обновляются после каждого импорта.')}>
        <button className="btn" onClick={() => op('detectSubscriptions')}><Icon name="refresh" />{tr('Найти новые')}</button>
        <button className="btn primary" onClick={() => setEdit(newSub())}><Icon name="plus" />{tr('Добавить')}</button>
      </PageHead>
      <div className="kpis">
        <div className="kpi hero"><div className="lbl">{tr('В месяц')}</div><div className="val money">{money(totals.month)}</div><div className="sub">{totals.count}{' '}{tr('активных')}</div></div>
        <div className="kpi"><div className="lbl">{tr('В год')}</div><div className="val money">{money(totals.year)}</div></div>
        <div className="kpi"><div className="lbl">{tr('Уже оплачено в этом месяце')}</div><div className="val money pos">{money(paid)}</div></div>
        <div className="kpi"><div className="lbl">{tr('Ещё предстоит')}</div><div className="val money">{money(upcoming)}</div></div>
        <div className="kpi"><div className="lbl">{tr('По людям')}</div><div className="row wrap" style={{ marginTop: 6 }}>{byOwner.map(([o, v]) => <span key={o} className="chip"><Owner db={db} id={o} sm />{money(v)}</span>)}</div></div>
      </div>
      <div className="row" style={{ marginBottom: 12 }}><Seg value={tab} onChange={setTab} options={[['active', tr('Активные')], ['all', tr('Все, включая завершённые')]]} /></div>
      {list.length === 0 && <div className="card"><Empty icon="repeat" title={tr('Подписок пока нет')}>{tr('Нажмите «Найти новые» после импорта выписок.')}</Empty></div>}
      <div className="cards" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))' }}>
        {list.map((s) => {
          const st = states.get(s.id);
          const next = s.active ? nextCharge(db, s, today) : undefined;
          const hist = s.history;
          const inc = hist.length >= 2 && hist[hist.length - 1].amount > hist[hist.length - 2].amount;
          const deadline = s.cancelBy ? diffDays(today, s.cancelBy) : null;
          const known = KNOWN_SERVICES.find((k) => k.name === s.name);
          const url = s.url || known?.url;
          return (
            <div className="card" key={s.id} style={{ opacity: s.active ? 1 : 0.6, cursor: 'pointer' }} onClick={() => setEdit({ ...s })}>
              <div className="row">
                <span className="cat-ico" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}><Icon name="repeat" /></span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}><b className="ell1">{s.name}</b>{!s.confirmed && s.auto && <span className="chip">{tr('найдено авто')}</span>}</div>
                  <div className="small muted">{ownerInfo(db, s.owner).name}{' '}{tr('· каждый')}{' '}{tr(CYCLE[s.cycle])} · {s.day}{tr('-го')}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <b className="money" style={{ fontSize: 16 }}>{money(s.amount)}</b>
                  {s.cycle !== 'month' && <div className="small muted money">{money(monthlyCost(s))}{tr('/мес')}</div>}
                </div>
              </div>
              <div className="row wrap" style={{ marginTop: 10, gap: 6 }}>
                {st?.state === 'paid' && <span className="chip" style={{ color: 'var(--pos)' }}><Icon name="check" size={12} />{tr('оплачено')}{' '}{dateDe(st.due)}</span>}
                {st?.state === 'upcoming' && <span className="chip on"><Icon name="clock" size={12} />{tr('ожидается')}{' '}{dateDe(st.due)}</span>}
                {st?.state === 'overdue' && <span className="chip" style={{ color: 'var(--warn)' }}><Icon name="alert" size={12} />{tr('не найдено (')}{dateDe(st.due)})</span>}
                {next && st?.state !== 'upcoming' && <span className="chip">{tr('след.')}{' '}{dateDe(next)}</span>}
                {inc && <span className="chip" style={{ color: 'var(--neg)' }}><Icon name="trend" size={12} />+{money(hist[hist.length - 1].amount - hist[hist.length - 2].amount)}</span>}
                {s.end && <span className="chip">{tr('до')}{' '}{dateDe(s.end)}</span>}
                {deadline != null && deadline >= 0 && <span className="chip" style={{ color: deadline <= 14 ? 'var(--warn)' : undefined }}>{tr('отменить до')}{' '}{dateDe(s.cancelBy!)}</span>}
                <div className="grow" />
                {hist.length > 2 && <Spark values={hist.slice(-12).map((h) => h.amount)} />}
              </div>
              {url && <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={(e) => { e.stopPropagation(); gf().openUrl(url); }}><Icon name="external" />{tr('Управлять подпиской')}</button>}
            </div>
          );
        })}
      </div>
      {edit && <SubEditor db={db} s={edit} close={() => setEdit(null)} />}
    </div>
  );
}

function SubEditor({ db, s: s0, close }: { db: Db; s: Subscription; close: () => void }) {
  const [s, setS] = useState<Subscription>(s0);
  const set = (p: Partial<Subscription>) => setS({ ...s, ...p });
  const isNew = !db.subscriptions.some((x) => x.id === s.id);
  const charges = useMemo(() => chargesOf(db, s).slice(-12).reverse(), [db, s]);
  const save = async () => {
    const match = s.match || '/' + s.name.toLowerCase().replace(/[^a-z0-9äöüß ]/gi, '').trim() + '/';
    await op('putSubscription', { ...s, match, confirmed: true });
    close();
  };
  return (
    <Modal title={isNew ? tr('Новая подписка') : s.name} onClose={close} size="wide" footer={<>
      {!isNew && <button className="btn ghost danger" onClick={async () => { if (await ask(tr('Удалить подписку «{name}»? Операции останутся.', { name: s.name }), tr('Удалить'), true)) { await op('removeSubscription', s.id); close(); } }}><Icon name="trash" />{tr('Удалить')}</button>}
      <div className="grow" />
      <button className="btn" onClick={close}>{tr('Отмена')}</button>
      <button className="btn primary" onClick={save} disabled={!s.name || !s.amount}><Icon name="check" />{tr('Сохранить')}</button>
    </>}>
      <div className="grid3">
        <Field label={tr('Название')}><input className="input" value={s.name} onChange={(e) => set({ name: e.target.value })} autoFocus={isNew} /></Field>
        <Field label={tr('Стоимость, €')}><MoneyInput value={s.amount} onChange={(v) => set({ amount: Math.abs(v || 0) })} /></Field>
        <Field label={tr('Период')}>
          <select className="select" value={s.cycle} onChange={(e) => set({ cycle: e.target.value as any })}>
            {Object.entries(CYCLE).map(([k, v]) => <option key={k} value={k}>{tr(v)}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid3">
        <Field label={tr('День списания')}><input className="input" type="number" min={1} max={31} value={s.day} onChange={(e) => set({ day: Math.min(31, Math.max(1, +e.target.value || 1)) })} /></Field>
        <Field label={tr('Чья подписка')}><OwnerSelect db={db} value={s.owner} onChange={(v) => set({ owner: v })} /></Field>
        <Field label={tr('Категория')}><CategorySelect db={db} value={s.category} onChange={(v) => set({ category: v })} /></Field>
      </div>
      <div className="grid3">
        <Field label={tr('Действует до')} hint={tr('Окончание договора')}><input className="input" type="date" value={s.end || ''} onChange={(e) => set({ end: e.target.value || undefined })} /></Field>
        <Field label={tr('Отменить до')} hint={tr('Напомню за 14 дней')}><input className="input" type="date" value={s.cancelBy || ''} onChange={(e) => set({ cancelBy: e.target.value || undefined })} /></Field>
        <Field label={tr('Ссылка для управления')}><input className="input" value={s.url || ''} placeholder="https://…" onChange={(e) => set({ url: e.target.value || undefined })} /></Field>
      </div>
      <Field label={tr('Как узнать в выписке')} hint={tr('Слово из получателя или назначения; /regex/ для сложных случаев')}><input className="input" value={s.match} onChange={(e) => set({ match: e.target.value })} placeholder="/netflix/" /></Field>
      <label className="row"><Switch on={s.active} onChange={(v) => set({ active: v })} />{tr('Активна')}</label>
      <Field label={tr('Заметка')}><textarea className="input" rows={2} value={s.note || ''} onChange={(e) => set({ note: e.target.value || undefined })} /></Field>
      {charges.length > 0 && (
        <div>
          <div className="small muted" style={{ marginBottom: 4 }}>{tr('Последние списания')}</div>
          {charges.map((t) => (
            <div key={t.id} className="li click" onClick={() => { close(); useApp.setState({ editTxn: t.id }); }}>
              <span className="num">{dateDe(t.date)}</span><span className="t grow">{t.payee}</span><span className="r money">{money(t.amount)}</span>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
