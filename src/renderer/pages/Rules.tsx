// Distribution rules: system (from GeldFlow 3), learned from corrections, user-made.
import { useMemo, useState } from 'react';
import type { Db, Rule } from '../../shared/types';
import { describeRule, inputOf, ruleMatches } from '../../shared/rules';
import { nowIso, uid } from '../../shared/util';
import { Icon } from '../components/Icon';
import { AccountSelect, CategorySelect, Field, Modal, MoneyInput, OwnerSelect, PageHead, Seg, Switch, ask, catOf, ownerInfo } from '../components/ui';
import { op } from '../state';
import { t as tr } from '../../shared/i18n';

export function Rules({ db }: { db: Db }) {
  const [tab, setTab] = useState<'all' | 'user' | 'learned' | 'system'>('all');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Rule | null>(null);
  const [apply, setApply] = useState(false);
  const list = db.rules.filter((r) => (tab === 'all' || r.origin === tab) && (!q || (r.name + ' ' + r.pattern).toLowerCase().includes(q.toLowerCase()))).sort((a, b) => b.priority - a.priority);
  const desc = (r: Rule) => describeRule(r, (id) => catOf(db, id).name, (id) => ownerInfo(db, id).name);
  const count = (o: Rule['origin']) => db.rules.filter((r) => r.origin === o).length;

  return (
    <div className="page">
      <PageHead title={tr('Правила распределения')} sub={tr('Определяют категорию, владельца и название. Ваши исправления автоматически становятся правилами.')}>
        <button className="btn" onClick={() => setApply(true)}><Icon name="refresh" />{tr('Применить ко всей истории')}</button>
        <button className="btn primary" onClick={() => setEdit({ id: uid('ur-'), name: '', enabled: true, field: 'any', pattern: '', origin: 'user', priority: 1100, createdAt: nowIso() })}><Icon name="plus" />{tr('Правило')}</button>
      </PageHead>
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <Seg value={tab} onChange={setTab} options={[['all', tr('Все ({length})', { length: db.rules.length })], ['user', tr('Мои ({0})', { '0': count('user') })], ['learned', tr('Выученные ({0})', { '0': count('learned') })], ['system', tr('Системные ({0})', { '0': count('system') })]]} />
        <input className="input grow" placeholder={tr('Поиск правил…')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th style={{ width: 50 }}>{tr('Вкл.')}</th><th>{tr('Правило')}</th><th>{tr('Условие → результат')}</th><th style={{ width: 110 }}>{tr('Тип')}</th><th style={{ width: 70 }} className="r">{tr('Приоритет')}</th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} style={{ cursor: 'pointer', opacity: r.enabled ? 1 : 0.5 }} onClick={() => setEdit({ ...r })}>
                <td onClick={(e) => e.stopPropagation()}><Switch on={r.enabled} onChange={(v) => op('putRule', { ...r, enabled: v })} /></td>
                <td style={{ fontWeight: 560 }}>{r.name}</td>
                <td className="small text-2">{desc(r)}</td>
                <td><span className="chip">{{ system: tr('системное'), learned: tr('выученное'), user: tr('моё') }[r.origin]}</span></td>
                <td className="r num muted">{r.priority}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <RuleEditor db={db} r={edit} close={() => setEdit(null)} />}
      {apply && <ApplyDialog close={() => setApply(false)} />}
    </div>
  );
}

function RuleEditor({ db, r: r0, close }: { db: Db; r: Rule; close: () => void }) {
  const [r, setR] = useState(r0);
  const set = (p: Partial<Rule>) => setR({ ...r, ...p });
  const isNew = !db.rules.some((x) => x.id === r.id);
  const matches = useMemo(() => db.txns.filter((t) => ruleMatches({ ...r, enabled: true }, inputOf(t))), [db.txns, r]);
  return (
    <Modal title={isNew ? tr('Новое правило') : r.name} size="wide" onClose={close} footer={<>
      {!isNew && <button className="btn ghost danger" onClick={async () => { if (await ask(tr('Удалить правило «{name}»?', { name: r.name }), tr('Удалить'), true)) { await op('removeRule', r.id); close(); } }}><Icon name="trash" />{tr('Удалить')}</button>}
      <div className="grow" />
      <button className="btn" onClick={close}>{tr('Отмена')}</button>
      <button className="btn primary" disabled={!r.name || (!r.pattern && !r.card && !r.account) || (!r.setCategory && !r.setOwner && !r.setPayee && !r.exclude)} onClick={async () => { await op('putRule', r); close(); }}>{tr('Сохранить')}</button>
    </>}>
      {r.origin === 'system' && <div className="tip info"><div className="ic"><Icon name="info" /></div><div><b>{tr('Системное правило')}</b><p>{tr('Перенесено из GeldFlow 3. Изменения сохранятся; при обновлении приложения оно не будет перезаписано, если вы его выключите.')}</p></div></div>}
      <div className="grid2">
        <Field label={tr('Название')}><input className="input" value={r.name} autoFocus={isNew} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label={tr('Приоритет')} hint={tr('Больше — важнее')}><input className="input" type="number" value={r.priority} onChange={(e) => set({ priority: +e.target.value || 0 })} /></Field>
      </div>
      <b>{tr('Если')}</b>
      <div className="grid3">
        <Field label={tr('Где искать')}>
          <select className="select" value={r.field} onChange={(e) => set({ field: e.target.value as any })}>
            <option value="any">{tr('Получатель и назначение')}</option><option value="payee">{tr('Только получатель')}</option><option value="memo">{tr('Только назначение')}</option>
          </select>
        </Field>
        <Field label={tr('Текст')} hint={tr('Слово или /regex/')}><input className="input" value={r.pattern} onChange={(e) => set({ pattern: e.target.value })} placeholder="lidl" /></Field>
        <Field label={tr('Направление')}>
          <select className="select" value={r.sign || ''} onChange={(e) => set({ sign: (e.target.value || undefined) as any })}>
            <option value="">{tr('Любое')}</option><option value="out">{tr('Списание')}</option><option value="in">{tr('Поступление')}</option>
          </select>
        </Field>
      </div>
      <div className="grid3">
        <Field label={tr('Карта (Debitk.)')}><input className="input" value={r.card || ''} onChange={(e) => set({ card: e.target.value || undefined })} placeholder={tr('например 15')} /></Field>
        <Field label={tr('Счёт')}><AccountSelect db={db} value={r.account || ''} onChange={(v) => set({ account: v || undefined })} includeAll={tr('Любой')} /></Field>
        <div className="row"><Field label={tr('Сумма от')}><MoneyInput value={r.amountMin ?? null} onChange={(v) => set({ amountMin: v == null ? undefined : Math.abs(v) })} /></Field><Field label={tr('до')}><MoneyInput value={r.amountMax ?? null} onChange={(v) => set({ amountMax: v == null ? undefined : Math.abs(v) })} /></Field></div>
      </div>
      <b>{tr('То')}</b>
      <div className="grid3">
        <Field label={tr('Категория')}><CategorySelect db={db} value={r.setCategory || ''} onChange={(v) => set({ setCategory: v || undefined })} includeAll={tr('Не менять')} /></Field>
        <Field label={tr('Владелец')}><OwnerSelect db={db} value={r.setOwner || ''} onChange={(v) => set({ setOwner: v || undefined })} includeAll={tr('Не менять')} /></Field>
        <Field label={tr('Название получателя')}><input className="input" value={r.setPayee || ''} onChange={(e) => set({ setPayee: e.target.value || undefined })} placeholder={tr('Не менять')} /></Field>
      </div>
      <label className="row"><Switch on={!!r.exclude} onChange={(v) => set({ exclude: v || undefined })} />{tr('Не учитывать такие операции (переводы между своими счетами)')}</label>
      <div className="small muted">{tr('Подходит к')}{' '}{matches.length}{' '}{tr('операциям в истории')}{matches.length ? ': ' + matches.slice(0, 5).map((t) => t.payee).join(', ') + (matches.length > 5 ? '…' : '') : ''}</div>
    </Modal>
  );
}

function ApplyDialog({ close }: { close: () => void }) {
  const [o, setO] = useState({ categories: true, owners: true, onlyUnknown: false, from: '' });
  return (
    <Modal title={tr('Применить правила ко всей истории')} onClose={close} footer={<>
      <button className="btn" onClick={close}>{tr('Отмена')}</button>
      <button className="btn primary" onClick={async () => { const r = await op('applyRules', { ...o, from: o.from || undefined }); void r; close(); }}><Icon name="refresh" />{tr('Применить')}</button>
    </>}>
      <p className="text-2" style={{ margin: 0 }}>{tr('Операции, где вы вручную выбрали категорию или владельца, не изменятся. Всё можно отменить одной кнопкой.')}</p>
      <label className="row"><Switch on={o.categories} onChange={(v) => setO({ ...o, categories: v })} />{tr('Обновить категории')}</label>
      <label className="row"><Switch on={o.owners} onChange={(v) => setO({ ...o, owners: v })} />{tr('Обновить владельцев')}</label>
      <label className="row"><Switch on={o.onlyUnknown} onChange={(v) => setO({ ...o, onlyUnknown: v })} />{tr('Только там, где владелец/категория не определены')}</label>
      <Field label={tr('Начиная с даты (необязательно)')}><input className="input" type="date" value={o.from} onChange={(e) => setO({ ...o, from: e.target.value })} /></Field>
    </Modal>
  );
}
