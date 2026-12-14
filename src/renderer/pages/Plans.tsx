// Budgets (monthly limits) and savings goals.
import { useMemo, useState } from 'react';
import type { Budget, Db, Goal } from '../../shared/types';
import { budgetStates, monthStats } from '../../shared/analytics';
import { addMonths, dateDe, median, money, monthOf, todayISO, uid } from '../../shared/util';
import { Icon } from '../components/Icon';
import { CategorySelect, Empty, Field, Modal, MoneyInput, MonthSwitch, OwnerSelect, PageHead, Progress, ask, catOf, ownerInfo } from '../components/ui';
import { op } from '../state';
import { t } from '../../shared/i18n';

export function Plans({ db }: { db: Db }) {
  const [month, setMonth] = useState(monthOf(todayISO()));
  const [bEdit, setBEdit] = useState<Budget | null>(null);
  const [gEdit, setGEdit] = useState<Goal | null>(null);
  const states = useMemo(() => budgetStates(db, month), [db, month]);
  const hist = useMemo(() => monthStats(db, [1, 2, 3].map((i) => addMonths(monthOf(todayISO()), -i))), [db]);
  const suggest = (cat: string) => Math.ceil(median(hist.map((h) => (cat === '*' ? h.expense : h.byCat.get(cat) || 0))) / 1000) * 1000;

  const autoBudgets = async () => {
    const existing = new Set(db.budgets.map((b) => b.category + ':' + (b.owner || '')));
    for (const c of db.categories.filter((c) => c.kind === 'expense')) {
      const v = suggest(c.id);
      if (v > 0 && !existing.has(c.id + ':')) await op('putItem', 'budgets', { id: uid('bud-'), category: c.id, limit: v } satisfies Budget, t('бюджет «{name}»', { name: c.name }));
    }
  };

  return (
    <div className="page">
      <PageHead title={t('Бюджеты и цели')} sub={t('Лимиты по категориям и людям; GeldFlow предупредит при 85% и при превышении')}>
        <MonthSwitch month={month} onChange={setMonth} />
      </PageHead>
      <div className="cards" style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(320px,1fr)' }}>
        <div className="card">
          <h3><Icon name="target" size={16} />{t('Лимиты на месяц')}
            <span className="aside row" style={{ gap: 6 }}>
              {db.budgets.length === 0 && <button className="btn sm" onClick={autoBudgets}><Icon name="sparkles" />{t('Предложить по истории')}</button>}
              <button className="btn sm primary" onClick={() => setBEdit({ id: uid('bud-'), category: '*', limit: suggest('*') })}><Icon name="plus" />{t('Лимит')}</button>
            </span>
          </h3>
          {states.length === 0 && <Empty icon="target" title={t('Лимитов пока нет')}>{t('Нажмите «Предложить по истории» — лимиты будут рассчитаны по средним расходам последних трёх месяцев.')}</Empty>}
          {states.map((b) => (
            <div key={b.budget.id} className="li click" style={{ display: 'block' }} onClick={() => setBEdit({ ...b.budget })}>
              <div className="row">
                <b>{b.budget.category === '*' ? t('Все расходы') : catOf(db, b.budget.category).name}</b>
                {b.budget.owner && <span className="chip">{ownerInfo(db, b.budget.owner).name}</span>}
                <div className="grow" />
                <span className="money">{money(b.spent)}</span><span className="muted"> / {money(b.limit)}</span>
              </div>
              <div style={{ margin: '6px 0 3px' }}><Progress ratio={b.ratio} /></div>
              <div className="small muted">{b.ratio >= 1 ? t('превышение на {0}', { '0': money(b.spent - b.limit) }) : t('осталось {0}', { '0': money(b.limit - b.spent) })}{b.projected > b.limit && b.ratio < 1 ? t(' · при текущем темпе выйдет {0}', { '0': money(b.projected) }) : ''}</div>
            </div>
          ))}
        </div>
        <div className="card">
          <h3><Icon name="piggy" size={16} />{t('Цели накоплений')}<span className="aside"><button className="btn sm primary" onClick={() => setGEdit({ id: uid('goal-'), name: '', target: 0, saved: 0, owner: 'shared', color: '#7c5cff', history: [] })}><Icon name="plus" />{t('Цель')}</button></span></h3>
          {db.goals.length === 0 && <Empty icon="piggy" title={t('Целей пока нет')}>{t('Например: «Отпуск», «Подушка безопасности», «Новый ноутбук».')}</Empty>}
          {db.goals.map((g) => {
            const r = g.target ? g.saved / g.target : 0;
            return (
              <div key={g.id} className="li click" style={{ display: 'block' }} onClick={() => setGEdit({ ...g })}>
                <div className="row"><b>{g.name}</b><div className="grow" /><span className="money">{money(g.saved)}</span><span className="muted"> / {money(g.target)}</span></div>
                <div className="progress" style={{ margin: '6px 0 3px' }}><i style={{ width: Math.min(100, r * 100) + '%', background: g.color }} /></div>
                <div className="small muted">{Math.round(r * 100)}%{g.deadline ? t(' · к {0}', { '0': dateDe(g.deadline) }) : ''} · {ownerInfo(db, g.owner).name}</div>
              </div>
            );
          })}
        </div>
      </div>
      {bEdit && <BudgetEditor db={db} b={bEdit} close={() => setBEdit(null)} suggest={suggest} />}
      {gEdit && <GoalEditor db={db} g={gEdit} close={() => setGEdit(null)} />}
    </div>
  );
}

function BudgetEditor({ db, b: b0, close, suggest }: { db: Db; b: Budget; close: () => void; suggest: (c: string) => number }) {
  const [b, setB] = useState(b0);
  const isNew = !db.budgets.some((x) => x.id === b.id);
  return (
    <Modal title={isNew ? t('Новый лимит') : t('Лимит')} onClose={close} footer={<>
      {!isNew && <button className="btn ghost danger" onClick={async () => { await op('removeItem', 'budgets', b.id, t('лимит удалён')); close(); }}><Icon name="trash" /></button>}
      <div className="grow" /><button className="btn" onClick={close}>{t('Отмена')}</button>
      <button className="btn primary" disabled={!b.limit} onClick={async () => { await op('putItem', 'budgets', b, t('лимит сохранён')); close(); }}>{t('Сохранить')}</button>
    </>}>
      <div className="grid2">
        <Field label={t('Категория')}>
          <select className="select" value={b.category} onChange={(e) => setB({ ...b, category: e.target.value })}>
            <option value="*">{t('Все расходы')}</option>
            {db.categories.filter((c) => c.kind !== 'income' && c.kind !== 'savings').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label={t('Для кого')}><OwnerSelect db={db} value={b.owner || ''} onChange={(v) => setB({ ...b, owner: v || undefined })} includeAll={t('Вся семья')} /></Field>
      </div>
      <Field label={t('Лимит в месяц, €')} hint={t('Обычно тратится около {0}', { '0': money(suggest(b.category)) })}><MoneyInput value={b.limit} onChange={(v) => setB({ ...b, limit: Math.abs(v || 0) })} autoFocus /></Field>
    </Modal>
  );
}

function GoalEditor({ db, g: g0, close }: { db: Db; g: Goal; close: () => void }) {
  const [g, setG] = useState(g0);
  const [add, setAdd] = useState<number | null>(null);
  const isNew = !db.goals.some((x) => x.id === g.id);
  const save = async () => {
    const saved = g.saved + (add || 0);
    const history = add ? [...g.history, { date: todayISO(), amount: add }] : g.history;
    await op('putItem', 'goals', { ...g, saved, history }, t('цель «{name}»', { name: g.name }));
    close();
  };
  return (
    <Modal title={isNew ? t('Новая цель') : g.name} onClose={close} footer={<>
      {!isNew && <button className="btn ghost danger" onClick={async () => { if (await ask(t('Удалить цель «{name}»?', { name: g.name }), t('Удалить'), true)) { await op('removeItem', 'goals', g.id, t('цель удалена')); close(); } }}><Icon name="trash" /></button>}
      <div className="grow" /><button className="btn" onClick={close}>{t('Отмена')}</button>
      <button className="btn primary" disabled={!g.name || !g.target} onClick={save}>{t('Сохранить')}</button>
    </>}>
      <Field label={t('Название')}><input className="input" value={g.name} autoFocus onChange={(e) => setG({ ...g, name: e.target.value })} /></Field>
      <div className="grid3">
        <Field label={t('Цель, €')}><MoneyInput value={g.target} onChange={(v) => setG({ ...g, target: Math.abs(v || 0) })} /></Field>
        <Field label={t('Уже накоплено, €')}><MoneyInput value={g.saved} onChange={(v) => setG({ ...g, saved: Math.abs(v || 0) })} /></Field>
        <Field label={t('Срок')}><input className="input" type="date" value={g.deadline || ''} onChange={(e) => setG({ ...g, deadline: e.target.value || undefined })} /></Field>
      </div>
      <div className="grid3">
        <Field label={t('Чья цель')}><OwnerSelect db={db} value={g.owner} onChange={(v) => setG({ ...g, owner: v })} /></Field>
        <Field label={t('Цвет')}><input className="input" type="color" value={g.color} onChange={(e) => setG({ ...g, color: e.target.value })} style={{ padding: 3 }} /></Field>
        {!isNew && <Field label={t('Пополнить на, €')}><MoneyInput value={add} onChange={setAdd} /></Field>}
      </div>
    </Modal>
  );
}

export { CategorySelect };
