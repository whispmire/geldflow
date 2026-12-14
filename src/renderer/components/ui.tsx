// Shared UI building blocks.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import type { Category, Db, MonthKey, OwnerId } from '../../shared/types';
import { OWNER_SPECIAL } from '../../shared/defaults';
import { addMonths, monthLabel, money, monthNames, monthShortNames, parseCents } from '../../shared/util';
import { Icon } from './Icon';
import { useApp } from '../state';
import { t as tr } from '../../shared/i18n';

export function Money({ c, sign, className, cur = true, colored }: { c: number; sign?: boolean; className?: string; cur?: boolean; colored?: boolean }) {
  const cls = ['money', className, colored ? (c > 0 ? 'pos' : c < 0 ? 'neg' : '') : ''].filter(Boolean).join(' ');
  return <span className={cls}>{money(c, { sign, cur })}</span>;
}

export function ownerInfo(db: Db, id: OwnerId) {
  const p = db.people.find((x) => x.id === id);
  if (p) return { name: p.name, short: p.short, color: p.color };
  return OWNER_SPECIAL[id] || OWNER_SPECIAL.unknown;
}

export function Owner({ db, id, sm, title }: { db: Db; id: OwnerId; sm?: boolean; title?: string }) {
  const o = ownerInfo(db, id);
  return <span className={'owner' + (sm ? ' sm' : '')} style={{ background: o.color }} title={title || o.name}>{o.short}</span>;
}

export function catOf(db: Db, id: string): Category {
  return db.categories.find((c) => c.id === id) || { id, name: id || tr('Без категории'), short: id, icon: 'info', color: '#98a2b8', kind: 'expense', order: 99 };
}

export function CatIcon({ cat, size = 30 }: { cat: Category; size?: number }) {
  return (
    <span className="cat-ico" style={{ background: cat.color + '1f', color: cat.color, width: size, height: size }}>
      <Icon name={cat.icon} />
    </span>
  );
}

export function Switch({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <button type="button" className={'switch' + (on ? ' on' : '')} onClick={() => !disabled && onChange(!on)} aria-pressed={on} disabled={disabled} />;
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map(([v, l]) => (
        <button key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export function Empty({ icon = 'inbox', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <b>{title}</b>
      {children}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, size, icon }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'wide' | 'xwide'; icon?: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={'modal ' + (size || '')} role="dialog">
        <div className="modal-h">{icon}<h2>{title}</h2><button className="btn ghost icon sm x" onClick={onClose} title={tr('Закрыть (Esc)')}><Icon name="x" /></button></div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, children, style }: { label: string; hint?: ReactNode; children: ReactNode; style?: React.CSSProperties }) {
  return (
    <div className="field" style={style}>
      <label>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

/** Money input that accepts "12,50", "-3.20", "1.234,56", simple formulas "=12+3". */
export function MoneyInput({ value, onChange, autoFocus, className, placeholder, onEnter }: { value: number | null; onChange: (c: number | null) => void; autoFocus?: boolean; className?: string; placeholder?: string; onEnter?: () => void }) {
  const [text, setText] = useState(value == null ? '' : (value / 100).toFixed(2).replace('.', ','));
  useEffect(() => {
    const cur = parseCents(text);
    if (cur !== value) setText(value == null ? '' : (value / 100).toFixed(2).replace('.', ','));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className={'input num ' + (className || '')}
      value={text}
      autoFocus={autoFocus}
      placeholder={placeholder || '0,00'}
      inputMode="decimal"
      onChange={(e) => { setText(e.target.value); onChange(parseCents(e.target.value)); }}
      onKeyDown={(e) => { if (e.key === 'Enter') onEnter?.(); }}
      style={{ textAlign: 'right' }}
    />
  );
}

export function CategorySelect({ db, value, onChange, className, includeAll }: { db: Db; value: string; onChange: (v: string) => void; className?: string; includeAll?: string }) {
  const cats = [...db.categories].filter((c) => !c.hidden || c.id === value).sort((a, b) => a.order - b.order);
  return (
    <select className={'select ' + (className || '')} value={value} onChange={(e) => onChange(e.target.value)}>
      {includeAll !== undefined && <option value="">{includeAll}</option>}
      {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
}

export function OwnerSelect({ db, value, onChange, className, includeAll }: { db: Db; value: string; onChange: (v: string) => void; className?: string; includeAll?: string }) {
  const ids = [...db.people.map((p) => p.id), 'half', 'shared', 'unknown'];
  return (
    <select className={'select ' + (className || '')} value={value} onChange={(e) => onChange(e.target.value)}>
      {includeAll !== undefined && <option value="">{includeAll}</option>}
      {ids.map((id) => <option key={id} value={id}>{ownerInfo(db, id).name}</option>)}
    </select>
  );
}

export function AccountSelect({ db, value, onChange, className, includeAll }: { db: Db; value: string; onChange: (v: string) => void; className?: string; includeAll?: string }) {
  return (
    <select className={'select ' + (className || '')} value={value} onChange={(e) => onChange(e.target.value)}>
      {includeAll !== undefined && <option value="">{includeAll}</option>}
      {db.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
  );
}

export function MonthSwitch({ month, onChange, min, max }: { month: MonthKey; onChange: (m: MonthKey) => void; min?: MonthKey; max?: MonthKey }) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(+month.slice(0, 4));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    setYear(+month.slice(0, 4));
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', h);
    return () => window.removeEventListener('mousedown', h);
  }, [open, month]);
  return (
    <div className="row" style={{ gap: 4, position: 'relative' }} ref={ref}>
      <button className="btn ghost icon sm" title={tr('Предыдущий месяц (Alt+←)')} onClick={() => onChange(addMonths(month, -1))} disabled={!!min && month <= min}><Icon name="left" /></button>
      <button className="btn ghost sm" style={{ minWidth: 132, justifyContent: 'center', fontWeight: 650 }} onClick={() => setOpen(!open)}>{monthLabel(month)}<Icon name="down" /></button>
      <button className="btn ghost icon sm" title={tr('Следующий месяц (Alt+→)')} onClick={() => onChange(addMonths(month, 1))} disabled={!!max && month >= max}><Icon name="right" /></button>
      {open && (
        <div className="popover" style={{ position: 'absolute', top: 34, left: 0, width: 280 }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <button className="btn ghost icon sm" onClick={() => setYear(year - 1)}><Icon name="left" /></button>
            <b>{year}</b>
            <button className="btn ghost icon sm" onClick={() => setYear(year + 1)}><Icon name="right" /></button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 4 }}>
            {monthShortNames().map((m, i) => {
              const key = `${year}-${String(i + 1).padStart(2, '0')}`;
              return (
                <button key={m} title={monthNames()[i]} className={'btn sm ' + (key === month ? 'primary' : 'ghost')} style={{ justifyContent: 'center' }} onClick={() => { onChange(key); setOpen(false); }}>{m}</button>
              );
            })}
          </div>
          <button className="btn sm ghost" style={{ width: '100%', justifyContent: 'center', marginTop: 8 }} onClick={() => { onChange(new Date().toISOString().slice(0, 7)); setOpen(false); }}>{tr('Текущий месяц')}</button>
        </div>
      )}
    </div>
  );
}

export function Progress({ ratio, className }: { ratio: number; className?: string }) {
  const cls = ratio >= 1 ? 'bad' : ratio >= 0.85 ? 'warn' : '';
  return <div className={'progress ' + cls + ' ' + (className || '')}><i style={{ width: Math.min(100, Math.max(0, ratio * 100)) + '%' }} /></div>;
}

// ---- confirm dialog
interface AskState { q: { text: string; ok: string; danger?: boolean; resolve: (v: boolean) => void } | null }
const useAsk = create<AskState>(() => ({ q: null }));
export function ask(text: string, ok = tr('Подтвердить'), danger = false): Promise<boolean> {
  return new Promise((resolve) => useAsk.setState({ q: { text, ok, danger, resolve } }));
}
export function AskHost() {
  const q = useAsk((s) => s.q);
  if (!q) return null;
  const done = (v: boolean) => { q.resolve(v); useAsk.setState({ q: null }); };
  return (
    <Modal title={tr('Подтверждение')} onClose={() => done(false)} footer={<>
      <button className="btn" onClick={() => done(false)}>{tr('Отмена')}</button>
      <button className={'btn primary'} style={q.danger ? { background: 'var(--neg)' } : undefined} autoFocus onClick={() => done(true)}>{q.ok}</button>
    </>}>
      <div style={{ whiteSpace: 'pre-wrap' }}>{q.text}</div>
    </Modal>
  );
}

// ---- prompt dialog (text input)
interface PromptState { q: { title: string; label: string; value: string; password?: boolean; resolve: (v: string | null) => void } | null }
const usePrompt = create<PromptState>(() => ({ q: null }));
export function promptText(title: string, label: string, value = '', password = false): Promise<string | null> {
  return new Promise((resolve) => usePrompt.setState({ q: { title, label, value, password, resolve } }));
}
export function PromptHost() {
  const q = usePrompt((s) => s.q);
  const [v, setV] = useState('');
  useEffect(() => { if (q) setV(q.value); }, [q]);
  if (!q) return null;
  const done = (r: string | null) => { q.resolve(r); usePrompt.setState({ q: null }); };
  return (
    <Modal title={q.title} onClose={() => done(null)} footer={<>
      <button className="btn" onClick={() => done(null)}>{tr('Отмена')}</button>
      <button className="btn primary" onClick={() => done(v)}>OK</button>
    </>}>
      <Field label={q.label}><input className="input" type={q.password ? 'password' : 'text'} autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && done(v)} /></Field>
    </Modal>
  );
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={'toast ' + (t.kind || '')}>
          <span>{t.text}</span>
          {t.undo && <button onClick={() => { window.gf.op('undo'); useApp.setState({ toasts: useApp.getState().toasts.filter((x) => x.id !== t.id) }); }}>{tr('Отменить')}</button>}
        </div>
      ))}
    </div>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{sub && <div className="sub">{sub}</div>}</div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}
