// Statement import: drag & drop, inbox folder, portal links, previews.
import { useState } from 'react';
import type { Db, ImportCandidate, ImportPreview } from '../../shared/types';
import { BANKS, PAYPAL_LINKS, bankInfo } from '../../shared/defaults';
import { dateDe, money } from '../../shared/util';
import { Icon } from '../components/Icon';
import { CategorySelect, Empty, OwnerSelect, PageHead, Switch, catOf } from '../components/ui';
import { gf, op, run, useApp } from '../state';
import { BankOnlineCard } from '../components/BankOnline';
import { t, locale } from '../../shared/i18n';

const KIND: Record<string, string> = { 'paypal-csv': 'PayPal CSV', 'paypal-pdf': 'PayPal PDF', 'sparkasse-csv': 'Sparkasse CSV', 'sparkasse-pdf': 'Sparkasse PDF', 'bank-csv': 'Банк CSV', 'bank-pdf': 'Банк PDF', 'generic-csv': 'CSV', camt: 'CAMT', mt940: 'MT940', fints: 'FinTS', unknown: '?' };

export function ImportPage({ db }: { db: Db }) {
  const [over, setOver] = useState(false);
  const previews = useApp((s) => s.previews) as ImportPreview[];
  const s = db.settings;
  const setS = (p: any) => op('updateSettings', p);

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const res = await run(gf().importFiles([...files]));
    if (res) handleResults(res);
  };

  return (
    <div className="page">
      <PageHead title={t('Импорт выписок')} sub={t('Любой банк и PayPal · CSV, PDF, CAMT и MT940 · дубликаты и переводы между счетами распознаются автоматически')} />
      <div className="cards" style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(300px,1fr)' }}>
        <div className="cards">
          <label className={'drop' + (over ? ' over' : '')}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); onFiles(e.dataTransfer.files); }}>
            <input type="file" multiple accept=".csv,.pdf,.xml,.sta,.mt940,.zip,.txt" style={{ display: 'none' }} onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
            <Icon name="upload" />
            <b>{t('Перетащите выписки сюда')}</b>
            <div className="muted">{t('или нажмите, чтобы выбрать файлы. Можно сразу несколько — банк и PayPal вместе.')}</div>
          </label>
          <div className="card">
            <h3><Icon name="folder" size={16} />{t('Папка выписок')}<span className="aside">{s.watchInbox ? t('отслеживается') : t('выключено')}</span></h3>
            <div className="row wrap">
              <code className="small grow ell1" style={{ background: 'var(--bg-2)', padding: '7px 10px', borderRadius: 8, userSelect: 'text' }}>{s.inboxFolder}</code>
              <button className="btn sm" onClick={() => gf().openInbox()}><Icon name="external" />{t('Открыть')}</button>
              <button className="btn sm ghost" onClick={async () => { const p = await gf().pickFolder(t('Папка для выписок')); if (p) setS({ inboxFolder: p }); }}>{t('Изменить')}</button>
            </div>
            <div className="list" style={{ marginTop: 8 }}>
              <label className="li"><Switch on={s.watchInbox} onChange={(v) => setS({ watchInbox: v })} /><div className="grow"><div className="t">{t('Следить за папкой')}</div><div className="s">{t('Сохраните выписку в эту папку — GeldFlow сам её загрузит, даже свёрнутый в трей')}</div></div></label>
              <label className="li"><Switch on={s.autoApply} onChange={(v) => setS({ autoApply: v })} /><div className="grow"><div className="t">{t('Применять без подтверждения')}</div><div className="s">{t('Импорт сразу попадает в бюджет; сомнительное — в «Проверку». Любой импорт можно отменить')}</div></div></label>
              <label className="li"><Switch on={s.moveImported} onChange={(v) => setS({ moveImported: v })} /><div className="grow"><div className="t">{t('Перемещать загруженные файлы')}</div><div className="s">{t('В подпапку «Импортировано», чтобы папка оставалась чистой')}</div></div></label>
            </div>
          </div>
        </div>
        <div className="cards">
        <BankOnlineCard db={db} />
        <div className="card">
          <h3><Icon name="download" size={16} />{t('Где скачать выписки')}</h3>
          <div className="list">
            {db.accounts.filter((a) => a.kind !== 'cash' && a.id !== 'excel').map((a) => {
              const b = bankInfo(a.id);
              if (a.id === 'paypal') return [
                <Portal key="pp1" title={t('PayPal — история операций (CSV)')} sub="Berichte → Aktivitäten herunterladen → CSV, «Alle Transaktionen»" url={a.url || PAYPAL_LINKS.report} color={a.color} />,
                <Portal key="pp2" title={t('PayPal — выписки (PDF)')} sub="Monatliche Kontoauszüge" url={PAYPAL_LINKS.statements} color={a.color} />,
              ];
              return <Portal key={a.id} title={t('{name} — выписка', { name: a.name })} sub={b?.export || t('Экспорт операций в CSV из онлайн-банкинга')} url={a.url || b?.url} color={a.color} />;
            })}
            {!db.accounts.some((a) => a.kind === 'bank' || a.kind === 'paypal') && BANKS.slice(0, 2).map((b) => <Portal key={b.id} title={b.name} sub={b.export} url={b.url} color={b.color} />)}
          </div>
          <div className="tip info" style={{ marginTop: 10 }}>
            <div className="ic"><Icon name="info" /></div>
            <div><b>{t('Совет')}</b><p>{t('Сохраняйте скачанные файлы прямо в папку выписок. Повторная загрузка одного и того же файла ничего не задублирует.')}</p></div>
          </div>
        </div>
        </div>
      </div>

      {previews.map((p) => <PreviewCard key={p.id} db={db} p={p} />)}

      <div className="card" style={{ marginTop: 14 }}>
        <h3><Icon name="history" size={16} />{t('Загруженные файлы')}<span className="aside">{db.imports.length}</span></h3>
        {db.imports.length === 0 && <Empty icon="file" title={t('Пока ничего не загружено')}>{t('Перетащите сюда CSV или PDF выписку из онлайн-банкинга — GeldFlow сам разберёт операции.')}</Empty>}
        <div className="list">
          {[...db.imports].reverse().slice(0, 40).map((f) => (
            <div className="li" key={f.id}>
              <Icon name="file" size={18} className="muted" />
              <div className="grow"><div className="t">{f.name}</div><div className="s">{t(KIND[f.kind] || '')} · {f.from ? `${dateDe(f.from)} – ${dateDe(f.to || f.from)}` : ''}{' '}{t('· загружено')}{' '}{new Date(f.at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div></div>
              <span className="chip">+{f.added}</span>{f.duplicates > 0 && <span className="chip">{t('повторов')}{' '}{f.duplicates}</span>}{f.skipped > 0 && <span className="chip">{t('пропущено')}{' '}{f.skipped}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Portal({ title, sub, url, color }: { title: string; sub: string; url?: string; color: string }) {
  return (
    <div className={'li' + (url ? ' click' : '')} onClick={() => url && gf().openUrl(url)}>
      <span className="cat-ico" style={{ background: color + '1a', color }}><Icon name="external" /></span>
      <div className="grow"><div className="t">{title}</div><div className="s">{sub}</div></div>
      {url && <Icon name="right" size={16} className="muted" />}
    </div>
  );
}

export function handleResults(res: any[]) {
  const st = useApp.getState();
  const previews = res.filter((r) => r.status === 'preview').map((r) => r.preview);
  useApp.setState({ importResults: res, previews: [...st.previews.filter((p: any) => !previews.some((n: any) => n.fileName === p.fileName)), ...previews] });
}

function PreviewCard({ db, p }: { db: Db; p: ImportPreview }) {
  const [dec, setDec] = useState<Record<string, Partial<ImportCandidate>>>({});
  const [showAll, setShowAll] = useState(false);
  const get = (c: ImportCandidate) => ({ ...c, ...(dec[c.key] || {}) });
  const set = (k: string, v: Partial<ImportCandidate>) => setDec({ ...dec, [k]: { ...dec[k], ...v } });
  const list = p.candidates.filter((c) => showAll || c.accept || dec[c.key]?.accept);
  const adding = p.candidates.filter((c) => get(c).accept).length;
  const remove = () => useApp.setState({ previews: useApp.getState().previews.filter((x: any) => x.id !== p.id) });
  const commit = async () => {
    const r = await run(gf().importCommit(p.id, dec));
    if (r) { useApp.getState().toast(t('Импортировано: {added}', { added: r.added }), 'good'); remove(); }
  };
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <h3><Icon name="file" size={16} />{p.fileName}<span className="chip">{t(KIND[p.kind] || '')}</span>{p.alreadyImported && <span className="chip">{t('уже загружался')}</span>}
        <span className="aside row" style={{ gap: 6 }}>
          <button className="btn sm ghost" onClick={() => setShowAll(!showAll)}>{showAll ? t('Только новые') : t('Показать все ({length})', { length: p.candidates.length })}</button>
          <button className="btn sm" onClick={() => { gf().importDiscard(p.id); remove(); }}>{t('Отмена')}</button>
          <button className="btn sm primary" onClick={commit}><Icon name="check" />{t('Импортировать')}{' '}{adding}</button>
        </span>
      </h3>
      {p.warnings.length > 0 && <div className="small" style={{ color: 'var(--warn)', marginBottom: 8 }}>{p.warnings.slice(0, 5).join(' · ')}</div>}
      <div className="table-wrap" style={{ maxHeight: 420, boxShadow: 'none' }}>
        <table className="table">
          <thead><tr><th style={{ width: 34 }} /><th>{t('Дата')}</th><th>{t('Получатель')}</th><th>{t('Категория')}</th><th>{t('Чей')}</th><th className="r">{t('Сумма')}</th><th>{t('Примечание')}</th></tr></thead>
          <tbody>
            {list.map((c0) => {
              const c = get(c0);
              return (
                <tr key={c.key} className={c.accept ? '' : 'excluded'}>
                  <td><input type="checkbox" checked={c.accept} onChange={(e) => set(c.key, { accept: e.target.checked })} /></td>
                  <td className="num nowrap">{dateDe(c.row.date)}</td>
                  <td className="ell"><div className="payee ell1" style={{ fontWeight: 560 }}>{c.payee}</div><div className="small muted ell1">{c.row.memo}</div></td>
                  <td style={{ width: 180 }}><CategorySelect db={db} value={c.category} onChange={(v) => set(c.key, { category: v })} className="sm" /></td>
                  <td style={{ width: 140 }}><OwnerSelect db={db} value={c.owner} onChange={(v) => set(c.key, { owner: v })} className="sm" /></td>
                  <td className={'r money nowrap ' + (c.row.amount > 0 ? 'pos' : '')}>{money(c.row.amount)}</td>
                  <td className="small muted" style={{ maxWidth: 220 }}>
                    {c.duplicateOf ? t('повтор — уже есть') : c.mirrors ? (c.mirrorAction === 'exclude-new' ? t('дубль PayPal↔банк, не учитывается') : t('заменит банковскую запись PayPal')) : c.refundOf ? t('возврат покупки') : c.settles ? t('погашает обязательство') : c.review || (c.confidence < 0.6 ? t('низкая уверенность') : catOf(db, c.category).name === c.why ? '' : c.why)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
