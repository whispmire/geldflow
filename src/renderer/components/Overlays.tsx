// Global search (Ctrl+K), notification center, PIN lock.
import { useEffect, useMemo, useState } from 'react';
import type { Db } from '../../shared/types';
import { dateDe, money, monthLabel, words } from '../../shared/util';
import { t, locale } from '../../shared/i18n';
import { Icon, Logo } from './Icon';
import { Owner, catOf } from './ui';
import { gf, op, useApp, type Page } from '../state';
import { t as tr } from '../../shared/i18n';

const PAGES: [Page, string, string][] = [
  ['month', 'Месяц', 'grid'], ['overview', 'Обзор', 'overview'], ['transactions', 'Операции', 'list'], ['import', 'Импорт выписок', 'upload'],
  ['subscriptions', 'Подписки', 'repeat'], ['obligations', 'Возвраты и долги', 'handshake'], ['analytics', 'Аналитика', 'chart'], ['report', 'Отчёт', 'file'],
  ['plans', 'Бюджеты и цели', 'target'], ['rules', 'Правила', 'wand'], ['history', 'История изменений', 'history'], ['settings', 'Настройки', 'settings'],
];

export function Palette({ db }: { db: Db }) {
  const open = useApp((s) => s.palette);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  useEffect(() => { if (open) { setQ(''); setSel(0); } }, [open]);
  const results = useMemo(() => {
    const w = words(q);
    const out: { group: string; icon: string; title: string; sub?: string; right?: string; act: () => void }[] = [];
    const close = () => useApp.setState({ palette: false });
    for (const [p, l, i] of PAGES) if (!w || words(tr(l)).includes(w)) out.push({ group: tr('Разделы'), icon: i, title: tr(l), act: () => { useApp.getState().go(p); close(); } });
    if (!w) {
      out.push({ group: tr('Действия'), icon: 'plus', title: tr('Добавить операцию'), right: 'Ctrl+N', act: () => { useApp.setState({ newTxn: {}, palette: false }); } });
      out.push({ group: tr('Действия'), icon: 'upload', title: tr('Импортировать выписку'), right: 'Ctrl+I', act: () => { gf().importPick(); close(); } });
      return out;
    }
    const num = q.replace(',', '.').match(/^-?\d+(\.\d+)?$/) ? Math.round(Math.abs(parseFloat(q.replace(',', '.'))) * 100) : null;
    const txns = db.txns.filter((t) => (num != null ? Math.abs(t.amount) === num || Math.abs(Math.abs(t.amount) - num) < 100 : words(t.payee + ' ' + t.memo + ' ' + (t.note || '')).includes(w)))
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
    for (const t of txns) out.push({ group: tr('Операции'), icon: catOf(db, t.category).icon, title: t.payee || '—', sub: `${dateDe(t.date)} · ${catOf(db, t.category).name}`, right: money(t.amount), act: () => useApp.setState({ editTxn: t.id, palette: false }) });
    for (const s of db.subscriptions.filter((s) => words(s.name).includes(w)).slice(0, 5)) out.push({ group: tr('Подписки'), icon: 'repeat', title: s.name, right: money(s.amount), act: () => { useApp.getState().go('subscriptions'); close(); } });
    for (const c of db.categories.filter((c) => words(c.name).includes(w))) out.push({ group: tr('Категории'), icon: c.icon, title: c.name, act: () => { useApp.getState().setFilter({ category: c.id, q: '' }); useApp.getState().go('transactions'); close(); } });
    return out;
  }, [q, db]);
  if (!open) return null;
  const close = () => useApp.setState({ palette: false });
  let lastGroup = '';
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()} style={{ placeItems: 'start center' }}>
      <div className="modal palette">
        <input autoFocus placeholder={tr('Поиск операций, сумм, магазинов, разделов…')} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') close();
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel(Math.min(results.length - 1, sel + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel(Math.max(0, sel - 1)); }
            if (e.key === 'Enter') results[sel]?.act();
          }} />
        <div className="res">
          {results.length === 0 && <div className="empty small">{tr('Ничего не найдено')}</div>}
          {results.map((r, i) => {
            const head = r.group !== lastGroup ? <div className="grp">{r.group}</div> : null;
            lastGroup = r.group;
            return (
              <div key={i}>
                {head}
                <div className={'it' + (i === sel ? ' on' : '')} onMouseEnter={() => setSel(i)} onClick={r.act}>
                  <Icon name={r.icon} size={16} />
                  <div className="grow"><div className="ell1">{r.title}</div>{r.sub && <div className="small muted">{r.sub}</div>}</div>
                  {r.right && <span className="money small">{r.right}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function Notices({ db }: { db: Db }) {
  const open = useApp((s) => s.notices);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.popover,.notice-btn')) useApp.setState({ notices: false }); };
    window.addEventListener('mousedown', h);
    return () => window.removeEventListener('mousedown', h);
  }, [open]);
  useEffect(() => { if (open && db.notices.some((n) => !n.read)) setTimeout(() => op('readNotices'), 1500); }, [open]);
  if (!open) return null;
  const color = { info: 'var(--brand)', warn: 'var(--warn)', alert: 'var(--neg)', good: 'var(--pos)' };
  const icon = { info: 'info', warn: 'alert', alert: 'alert', good: 'check' };
  return (
    <div className="popover" style={{ top: 48, right: 150 }}>
      <h4><Icon name="bell" size={15} />{tr('Уведомления')}<div className="grow" />{db.notices.length > 0 && <button className="btn ghost sm" onClick={() => op('clearNotices')}>{tr('Очистить')}</button>}</h4>
      {db.notices.length === 0 && <div className="empty small">{tr('Пока тихо. Здесь появятся напоминания о подписках, возвратах и бюджете.')}</div>}
      {db.notices.slice(0, 60).map((n) => (
        <div key={n.id} className={'li' + (n.link ? ' click' : '')} style={{ alignItems: 'flex-start', opacity: n.read ? 0.7 : 1 }} onClick={() => { if (n.link) { useApp.getState().go(n.link as Page); useApp.setState({ notices: false }); } }}>
          <span style={{ color: color[n.level], marginTop: 2 }}><Icon name={icon[n.level]} size={16} /></span>
          <div className="grow" style={{ minWidth: 0 }}>
            <div style={{ fontWeight: n.read ? 500 : 650 }}>{n.title}</div>
            <div className="small text-2">{n.body}</div>
            <div className="small muted">{new Date(n.at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function LockScreen() {
  const locked = useApp((s) => s.locked);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState(false);
  if (!locked) return null;
  const tryPin = async (p: string) => {
    if (await gf().checkPin(p)) { useApp.setState({ locked: false }); setPin(''); setErr(false); }
    else { setErr(true); setPin(''); }
  };
  return (
    <div className="lock">
      <div className="box">
        <Logo />
        <b style={{ fontSize: 20 }}>{tr('GeldFlow заблокирован')}</b>
        <input className="input" type="password" autoFocus value={pin} placeholder="PIN" onChange={(e) => { setPin(e.target.value); setErr(false); }} onKeyDown={(e) => e.key === 'Enter' && tryPin(pin)} />
        {err && <span className="neg small">{tr('Неверный PIN')}</span>}
        <button className="btn primary" onClick={() => tryPin(pin)}><Icon name="lock" />{tr('Разблокировать')}</button>
      </div>
    </div>
  );
}

/** Start screen for an encrypted database. */
export function VaultScreen() {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!pw || busy) return;
    setBusy(true); setErr('');
    try { await gf().vaultUnlock(pw); setPw(''); } catch (e: any) { setErr(String(e?.message || e).replace(/^Error:\s*/, '')); setPw(''); }
    setBusy(false);
  };
  return (
    <div className="lock">
      <div className="box">
        <Logo />
        <b style={{ fontSize: 20 }}>{t('База GeldFlow зашифрована')}</b>
        <span className="muted small" style={{ textAlign: 'center', maxWidth: 300 }}>{t('Введите пароль, чтобы открыть данные. Без пароля их не прочитать никому — даже с копией файла.')}</span>
        <input className="input" type="password" autoFocus value={pw} placeholder={t('Пароль')} disabled={busy} onChange={(e) => { setPw(e.target.value); setErr(''); }} onKeyDown={(e) => e.key === 'Enter' && go()} />
        {err && <span className="neg small">{err}</span>}
        <button className="btn primary" disabled={!pw || busy} onClick={go}><Icon name={busy ? 'refresh' : 'lock'} className={busy ? 'spin' : ''} />{t('Открыть')}</button>
      </div>
    </div>
  );
}

export function ImportResults({ db }: { db: Db }) {
  const res = useApp((s) => s.importResults);
  if (!res.length) return null;
  const close = () => useApp.setState({ importResults: [] });
  void db;
  return (
    <div className="popover" style={{ bottom: 18, left: 'calc(var(--sidebar) + 18px)', top: 'auto', width: 420 }}>
      <h4><Icon name="upload" size={15} />{tr('Импорт выписок')}<div className="grow" /><button className="btn ghost icon sm" onClick={close}><Icon name="x" /></button></h4>
      {res.map((r, i) => (
        <div className="li" key={i} style={{ alignItems: 'flex-start' }}>
          <span style={{ color: r.status === 'error' ? 'var(--neg)' : r.status === 'done' ? 'var(--pos)' : 'var(--brand)' }}><Icon name={r.status === 'error' ? 'alert' : r.status === 'done' ? 'check' : 'file'} size={16} /></span>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="t">{r.file}</div>
            <div className="small text-2">
              {r.status === 'error' && r.error}
              {r.status === 'already' && tr('Эта выписка уже была загружена — новых операций нет.')}
              {r.status === 'done' && tr('Добавлено {add}, повторов пропущено {dup}{2}.', { add: r.summary.add, dup: r.summary.dup, '2': r.summary.review ? tr(', на проверку {review}', { review: r.summary.review }) : '' })}
              {r.status === 'preview' && tr('{add} новых операций ждут подтверждения.', { add: r.summary.add })}
            </div>
          </div>
          {r.status === 'done' && r.summary.review > 0 && <button className="btn sm" onClick={() => { useApp.getState().go('review'); close(); }}>{tr('Проверить')}</button>}
          {r.status === 'preview' && <button className="btn sm primary" onClick={() => { useApp.getState().go('import'); }}>{tr('Открыть')}</button>}
        </div>
      ))}
    </div>
  );
}

export { monthLabel, Owner };
