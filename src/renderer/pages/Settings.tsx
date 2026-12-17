// Settings: appearance, family, categories, accounts, notifications, backups, transfer, security, updates.
import { useEffect, useState } from 'react';
import type { Account, Category, Db, Person } from '../../shared/types';
import type { CardInfo } from '../../shared/household';
import { money, plural, uid } from '../../shared/util';
import { Icon } from '../components/Icon';
import { Field, Modal, MoneyInput, PageHead, Seg, Switch, ask, promptText } from '../components/ui';
import { gf, op, run, useApp } from '../state';
import { LANGS, t, type Lang, locale } from '../../shared/i18n';
import { t as tr } from '../../shared/i18n';

const ICONS = ['basket', 'home', 'heart', 'shirt', 'ticket', 'sparkles', 'bag', 'graduation', 'landmark', 'piggy', 'calendar-clock', 'arrow-down-left', 'zap', 'coins', 'wallet', 'target', 'users', 'shield'];

export function Settings({ db }: { db: Db }) {
  const s = db.settings;
  const set = (p: any) => op('updateSettings', p);
  const [info, setInfo] = useState<any>(null);
  const [backups, setBackups] = useState<any[]>([]);
  const [legacy, setLegacy] = useState<any[]>([]);
  const [cat, setCat] = useState<Category | null>(null);
  const [opening, setOpening] = useState(db.opening);
  const update = useApp((st) => st.update);
  const [cards, setCards] = useState<CardInfo[]>([]);
  const refresh = async () => { setBackups(await gf().backups()); };
  const loadCards = async () => { setCards(await gf().cards()); };
  useEffect(() => { gf().info().then(setInfo); refresh(); gf().legacyList().then(setLegacy); loadCards(); }, []);

  const putPerson = (p: Person) => op('putItem', 'people', p, tr('участник «{name}»', { name: p.name }));
  const putAccount = (a: Account) => op('putItem', 'accounts', a, tr('счёт «{name}»', { name: a.name }));

  return (
    <div className="page">
      <PageHead title={tr('Настройки')} sub={info ? `GeldFlow ${info.version}` : ''} />
      <div className="cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', alignItems: 'start' }}>
        <Section icon="sun" title={tr('Внешний вид')}>
          <Row t={t('Язык интерфейса')} s={tr('Язык · Sprache · Language')}><Seg value={(s.lang || 'ru') as Lang} onChange={(v) => set({ lang: v })} options={LANGS} /></Row>
          <Row t={tr('Тема')}><Seg value={s.theme} onChange={(v) => { set({ theme: v }); }} options={[['system', tr('Как в Windows')], ['light', tr('Светлая')], ['dark', tr('Тёмная')]]} /></Row>
          <Row t={tr('Плотность')}><Seg value={s.density} onChange={(v) => set({ density: v })} options={[['comfortable', tr('Обычная')], ['compact', tr('Компактная')]]} /></Row>
          <Row t={tr('Владельцы в таблице месяца')} s={tr('Цветные инициалы участников в ячейках')}><Switch on={s.gridShowOwners} onChange={(v) => set({ gridShowOwners: v })} /></Row>
          <Row t={tr('Скрывать пустые категории')} s={tr('В таблице месяца по умолчанию')}><Switch on={s.gridHideEmpty} onChange={(v) => set({ gridHideEmpty: v })} /></Row>
          <Row t={tr('Скрывать суммы')} s={tr('Размытие — для работы при посторонних (наведите, чтобы увидеть)')}><Switch on={s.hideAmounts} onChange={(v) => set({ hideAmounts: v })} /></Row>
        </Section>

        <Section icon="users" title={tr('Семья')} right={<button className="btn sm" onClick={async () => { const n = await promptText(tr('Новый участник'), tr('Имя')); if (n?.trim()) op('addPerson', n.trim()); }}><Icon name="plus" />{tr('Участник')}</button>}>
          {db.people.length === 0 && <div className="small muted">{tr('Участников нет — расходы не делятся по людям.')}</div>}
          {db.people.map((p) => (
            <div className="li" key={p.id}>
              <input type="color" value={p.color} onChange={(e) => putPerson({ ...p, color: e.target.value })} style={{ width: 30, height: 30, border: 0, background: 'none', padding: 0 }} />
              <input className="input sm grow" defaultValue={p.name} onBlur={(e) => e.target.value && e.target.value !== p.name && putPerson({ ...p, name: e.target.value })} />
              <input className="input sm" style={{ width: 50, textAlign: 'center' }} defaultValue={p.short} maxLength={2} onBlur={(e) => e.target.value && e.target.value !== p.short && putPerson({ ...p, short: e.target.value })} />
              {db.people.length > 1 && <button className="btn sm ghost icon" title={tr('Удалить участника')} onClick={async () => { if (await ask(tr('Удалить «{name}»? Его операции останутся, но станут «не определён». Можно отменить через Ctrl+Z.', { name: p.name }), tr('Удалить'), true)) op('removePerson', p.id); }}><Icon name="trash" /></button>}
            </div>
          ))}
          <div className="small muted" style={{ marginTop: 6 }}>{tr('Кроме людей, расход может быть «Общим» или «Пополам» (делится поровну).')}</div>
          {db.people.length > 1 && cards.length > 0 && <>
            <div className="sep" />
            <div className="t" style={{ fontWeight: 600, marginBottom: 4 }}>{tr('Карты')}</div>
            {cards.map((c) => (
              <div className="li" key={c.account + c.card}>
                <Icon name="wallet" size={16} className="muted" />
                <div className="grow"><div className="t">…{c.card} <span className="small muted">{db.accounts.find((a) => a.id === c.account)?.name || c.account}</span></div><div className="s ell1">{c.count} {plural(c.count, 'операция', 'операции', 'операций')} · {c.samples.join(', ')}</div></div>
                <select className="select sm" value={c.owner || ''} onChange={async (e) => { if (e.target.value) { await op('assignCard', c.card, e.target.value, c.account); loadCards(); } }}>
                  <option value="">{tr('— чья? —')}</option>
                  {db.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  <option value="shared">{tr('Общая')}</option>
                </select>
              </div>
            ))}
          </>}
          <div className="sep" />
          <div className="row wrap">
            <button className="btn sm" title={tr('Создаёт правила «кто обычно платит здесь» по уже размеченным операциям')} onClick={() => op('learnHistory')}><Icon name="wand" />{tr('Выучить по истории')}</button>
            <button className="btn sm ghost" title={tr('Участники, счета, категории и ваши правила — без операций')} onClick={() => run(gf().packExport())}><Icon name="download" />{tr('Сохранить настройки семьи')}</button>
            <button className="btn sm ghost" onClick={async () => { if (await ask(tr('Добавить участников, счета, категории и правила из файла настроек семьи? Операции не меняются.'), tr('Загрузить'))) { const r = await run(gf().packImport()); if (r) loadCards(); } }}><Icon name="upload" />{tr('Загрузить')}</button>
          </div>
        </Section>

        <Section icon="grid" title={tr('Категории')} right={<button className="btn sm" onClick={() => setCat({ id: uid('cat-'), name: '', short: '', icon: 'bag', color: '#6d4aff', kind: 'expense', order: db.categories.length + 1 })}><Icon name="plus" />{tr('Категория')}</button>}>
          {[...db.categories].sort((a, b) => a.order - b.order).map((c) => (
            <div className="li click" key={c.id} onClick={() => setCat({ ...c })} style={{ opacity: c.hidden ? 0.5 : 1 }}>
              <span className="cat-ico" style={{ background: c.color + '1f', color: c.color }}><Icon name={c.icon} /></span>
              <div className="grow"><div className="t">{c.name}</div><div className="s">{{ income: tr('доход'), expense: tr('расход'), fixed: tr('регулярный'), savings: tr('накопления') }[c.kind]}{c.optional ? tr(' · необязательный') : ''}{c.hidden ? tr(' · скрыта') : ''}</div></div>
              <Icon name="right" size={14} className="muted" />
            </div>
          ))}
        </Section>

        <Section icon="wallet" title={tr('Счета и начальный остаток')}>
          {db.accounts.map((a) => (
            <div className="li" key={a.id}>
              <input type="color" value={a.color} onChange={(e) => putAccount({ ...a, color: e.target.value })} style={{ width: 30, height: 30, border: 0, background: 'none', padding: 0 }} />
              <input className="input sm grow" defaultValue={a.name} onBlur={(e) => e.target.value && e.target.value !== a.name && putAccount({ ...a, name: e.target.value })} />
            </div>
          ))}
          <button className="btn sm ghost" onClick={async () => { const n = await promptText(tr('Новый счёт'), tr('Название')); if (n) putAccount({ id: uid('acc-'), name: n, kind: 'other', color: '#6b7a90', onBudget: true }); }}><Icon name="plus" />{tr('Счёт')}</button>
          <div className="sep" />
          <div className="row">
            <Field label={tr('Дата начала учёта')}><input className="input" type="date" value={opening.date} onChange={(e) => setOpening({ ...opening, date: e.target.value })} /></Field>
            <Field label={tr('Остаток на эту дату, €')}><MoneyInput value={opening.amount} onChange={(v) => setOpening({ ...opening, amount: v ?? 0 })} /></Field>
            <button className="btn" style={{ alignSelf: 'flex-end' }} disabled={opening.date === db.opening.date && opening.amount === db.opening.amount} onClick={() => op('setOpening', opening.date, opening.amount).then(() => useApp.getState().toast(tr('Начальный остаток сохранён'), 'good'))}>{tr('Сохранить')}</button>
          </div>
          <Row t={tr('Неприкосновенный резерв')} s={tr('Вычитается из «реально доступно»')}><div style={{ width: 140 }}><MoneyInput value={s.reserve} onChange={(v) => set({ reserve: Math.abs(v || 0) })} /></div></Row>
          <Row t={tr('Крупная трата от')} s={tr('Уведомлять о таких расходах')}><div style={{ width: 140 }}><MoneyInput value={s.bigExpense} onChange={(v) => set({ bigExpense: Math.abs(v || 0) })} /></div></Row>
        </Section>

        <Section icon="bell" title={tr('Работа в фоне и уведомления')}>
          <Row t={tr('Запускать вместе с Windows')} s={tr('Свёрнуто в трей — следит за выписками и напоминает о платежах')}><Switch on={s.startWithWindows} onChange={(v) => set({ startWithWindows: v })} /></Row>
          <Row t={tr('Закрытие сворачивает в трей')}><Switch on={s.closeToTray} onChange={(v) => set({ closeToTray: v })} /></Row>
          <Row t={tr('Уведомления Windows')} s={tr('Подписки, возвраты, бюджеты, прогноз')}><Switch on={s.notifications} onChange={(v) => set({ notifications: v })} /></Row>
        </Section>

        <Section icon="shield" title={tr('Резервные копии')} right={<button className="btn sm" onClick={async () => { await run(gf().backupNow(), tr('Копия создана')); refresh(); }}><Icon name="plus" />{tr('Создать')}</button>}>
          <div className="small text-2">{tr('Копии создаются автоматически: каждый день, перед обновлением и перед восстановлением. Хранится')}{' '}{s.backupKeep}{' '}{tr('последних + по одной за каждый месяц.')}</div>
          <div className="row" style={{ margin: '8px 0' }}>
            <code className="small grow ell1" style={{ background: 'var(--bg-2)', padding: '6px 9px', borderRadius: 8, userSelect: 'text' }}>{info?.backupDir}</code>
            <button className="btn sm" onClick={() => gf().backupFolder()}><Icon name="folder" /></button>
            <button className="btn sm ghost" onClick={async () => { const p = await gf().pickFolder(tr('Папка для резервных копий')); if (p) { await set({ backupFolder: p }); setTimeout(refresh, 300); } }}>{tr('Изменить')}</button>
          </div>
          <div className="list" style={{ maxHeight: 260, overflow: 'auto' }}>
            {backups.slice(0, 40).map((b) => (
              <div className="li" key={b.file}>
                <Icon name="file" size={16} className="muted" />
                <div className="grow"><div className="t">{new Date(b.date).toLocaleString(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div><div className="s">{{ auto: tr('автоматически'), daily: tr('ежедневная'), manual: tr('вручную'), 'before-update': tr('перед обновлением'), 'before-restore': tr('перед восстановлением'), 'before-migration': tr('перед переносом') }[b.reason as string] || b.reason} · {Math.round(b.size / 1024)}{' '}{tr('КБ')}</div></div>
                <button className="btn sm ghost" onClick={async () => { if (await ask(tr('Восстановить данные из копии от {0}?\nТекущее состояние будет сохранено отдельной копией.', { '0': new Date(b.date).toLocaleString(locale()) }), tr('Восстановить'))) { await run(gf().restore(b.file), tr('Данные восстановлены')); refresh(); } }}>{tr('Восстановить')}</button>
              </div>
            ))}
          </div>
        </Section>

        <Section icon="copy" title={tr('Перенос на другой компьютер')}>
          <div className="small text-2">{tr('Сохраните один файл, перенесите его (флешка, облако) и откройте на новом компьютере в GeldFlow. Можно защитить паролем.')}</div>
          <div className="row wrap" style={{ marginTop: 8 }}>
            <button className="btn" onClick={async () => { const pw = await promptText(tr('Пароль для файла'), tr('Пароль (оставьте пустым — без шифрования)'), '', true); if (pw === null) return; await run(gf().transferExport(pw || undefined), tr('Файл переноса сохранён')); }}><Icon name="download" />{tr('Сохранить файл переноса')}</button>
            <button className="btn" onClick={async () => {
              if (!(await ask(tr('Загрузить данные из файла? Текущие данные будут заменены (их копия сохранится).'), tr('Выбрать файл')))) return;
              let r = await run(gf().transferImport());
              if (r && (r as any).needPassword) { const pw = await promptText(tr('Файл зашифрован'), tr('Пароль'), '', true); if (pw) r = await run(gf().transferImport(pw)); }
              if (r && (r as any).ok) useApp.getState().toast(tr('Загружено операций: {txns}', { txns: (r as any).txns }), 'good');
            }}><Icon name="upload" />{tr('Загрузить из файла')}</button>
          </div>
        </Section>

        <Section icon="lock" title={tr('Конфиденциальность')}>
          <div className="small text-2">{tr('Все данные хранятся только на этом компьютере. GeldFlow не отправляет данные в интернет — только проверяет наличие обновлений.')}</div>
          <Row t={tr('PIN-код при запуске')} s={s.pin ? tr('Установлен') : tr('Не установлен')}>
            <div className="row">
              {s.pin && <button className="btn sm ghost" onClick={() => run(gf().setPin(null), tr('PIN снят'))}>{tr('Снять')}</button>}
              <button className="btn sm" onClick={async () => { const p = await promptText(tr('PIN-код'), tr('Новый PIN (4–8 цифр)'), '', true); if (p && /^\d{4,8}$/.test(p)) run(gf().setPin(p), tr('PIN установлен')); else if (p) useApp.getState().toast(tr('PIN — от 4 до 8 цифр'), 'err'); }}>{s.pin ? tr('Изменить') : tr('Установить')}</button>
            </div>
          </Row>
          <Row t={tr('Блокировать при бездействии')} s={tr('Минут; 0 — не блокировать')}><input className="input sm" type="number" min={0} style={{ width: 80 }} value={s.lockAfterMin} onChange={(e) => set({ lockAfterMin: Math.max(0, +e.target.value || 0) })} /></Row>
          <Encryption />
          <details style={{ marginTop: 8 }}>
            <summary className="small" style={{ cursor: 'pointer' }}>{t('Банк онлайн (FinTS): номер регистрации программы')}</summary>
            <Field label={t('Номер регистрации FinTS')} hint={t('Выдаётся Немецким банковским союзом бесплатно, форма — на fints.org. Введите номер, когда он придёт, — онлайн-банк включится сразу.')}>
              <input className="input" defaultValue={s.fintsProductId || ''} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (s.fintsProductId || '')) set({ fintsProductId: v || undefined }); }} />
            </Field>
          </details>
        </Section>

        <Section icon="refresh" title={tr('Обновления')}>
          <Row t={tr('Автоматические обновления')} s={tr('Новая версия загружается в фоне и ставится сама, пока GeldFlow свернут в трей (или при выходе). Скачивать установщик не нужно. Перед обновлением делается резервная копия.')}><Switch on={s.autoUpdate} onChange={(v) => set({ autoUpdate: v })} /></Row>
          <div className="row" style={{ marginTop: 6 }}>
            <span className="grow small text-2">{{ idle: tr('Версия ') + (info?.version || ''), checking: tr('Проверка…'), latest: tr('Установлена последняя версия ') + (info?.version || ''), downloading: tr('Загрузка {0}… {1}%', { '0': update.version || '', '1': update.progress ?? 0 }), ready: tr('Версия {version} готова к установке', { version: update.version }), error: tr('Не удалось проверить: ') + (update.error || ''), dev: tr('Режим разработки') }[update.status] || update.status}</span>
            {update.status === 'ready' ? <button className="btn primary sm" onClick={() => gf().installUpdate()}><Icon name="refresh" />{tr('Перезапустить и обновить')}</button> : <button className="btn sm" onClick={() => gf().checkUpdate()}>{tr('Проверить')}</button>}
          </div>
        </Section>

        <Section icon="history" title={tr('Данные GeldFlow 3')}>
          {db.migration ? <div className="small text-2">{tr('Перенесено')}{' '}{new Date(db.migration.at).toLocaleDateString(locale())}: {db.migration.txns}{' '}{tr('операций за')}{' '}{db.migration.months}{' '}{tr('мес., конечный остаток')}{' '}{money(db.migration.endBalance)}.<br />{tr('Источник:')}{' '}<span style={{ userSelect: 'text' }}>{db.migration.file}</span></div> : <div className="small text-2">{tr('Перенос не выполнялся.')}</div>}
          {legacy.length > 0 && (
            <details style={{ marginTop: 8 }}>
              <summary className="small" style={{ cursor: 'pointer' }}>{tr('Перенести заново из другого файла…')}</summary>
              {legacy.slice(0, 10).map((l) => (
                <div className="li" key={l.file}>
                  <div className="grow"><div className="t ell1">{l.file.split(/[\\/]/).pop()}</div><div className="s">{l.label} · {new Date(l.mtime).toLocaleString(locale())}</div></div>
                  <button className="btn sm" onClick={async () => { if (await ask(tr('Заменить все операции данными из этого файла? Настройки и ваши правила сохранятся, текущие данные — в резервной копии.'), tr('Перенести'))) { const r = await run(gf().legacyMigrate(l.file)); if (r) useApp.getState().toast(tr('Перенесено: {txns} операций', { txns: (r as any).txns }), 'good'); } }}>{tr('Перенести')}</button>
                </div>
              ))}
            </details>
          )}
          <div className="small muted" style={{ marginTop: 8 }}>{tr('Папка данных:')}{' '}<span style={{ userSelect: 'text' }}>{info?.dataDir}</span></div>
        </Section>
      </div>
      {cat && <CategoryEditor db={db} c={cat} close={() => setCat(null)} />}
    </div>
  );
}

function Section({ icon, title, right, children }: { icon: string; title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return <div className="card"><h3><Icon name={icon} size={16} />{title}{right && <span className="aside">{right}</span>}</h3><div className="list">{children}</div></div>;
}
function Row({ t, s, children }: { t: string; s?: string; children: React.ReactNode }) {
  return <div className="li"><div className="grow"><div className="t" style={{ whiteSpace: 'normal' }}>{t}</div>{s && <div className="s" style={{ whiteSpace: 'normal' }}>{s}</div>}</div>{children}</div>;
}

function CategoryEditor({ db, c: c0, close }: { db: Db; c: Category; close: () => void }) {
  const [c, setC] = useState(c0);
  const isNew = !db.categories.some((x) => x.id === c.id);
  return (
    <Modal title={isNew ? tr('Новая категория') : c.name} onClose={close} footer={<>
      {!isNew && <button className="btn ghost danger" onClick={async () => { if (await ask(tr('Удалить категорию «{name}»?', { name: c.name }), tr('Удалить'), true)) { await op('removeItem', 'categories', c.id, tr('категория удалена')); close(); } }}><Icon name="trash" /></button>}
      <div className="grow" /><button className="btn" onClick={close}>{tr('Отмена')}</button>
      <button className="btn primary" disabled={!c.name} onClick={async () => { await op('putItem', 'categories', { ...c, short: c.short || c.name.slice(0, 12) }, tr('категория «{name}»', { name: c.name })); close(); }}>{tr('Сохранить')}</button>
    </>}>
      <div className="grid2">
        <Field label={tr('Название')}><input className="input" value={c.name} autoFocus onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
        <Field label={tr('Короткое (в таблице)')}><input className="input" value={c.short} onChange={(e) => setC({ ...c, short: e.target.value })} /></Field>
      </div>
      <div className="grid3">
        <Field label={tr('Тип')}>
          <select className="select" value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value as any })}>
            <option value="expense">{tr('Расход')}</option><option value="fixed">{tr('Регулярный платёж')}</option><option value="income">{tr('Доход')}</option><option value="savings">{tr('Накопления')}</option>
          </select>
        </Field>
        <Field label={tr('Цвет')}><input className="input" type="color" value={c.color} onChange={(e) => setC({ ...c, color: e.target.value })} style={{ padding: 3 }} /></Field>
        <Field label={tr('Порядок')}><input className="input" type="number" value={c.order} onChange={(e) => setC({ ...c, order: +e.target.value || 0 })} /></Field>
      </div>
      <Field label={tr('Значок')}>
        <div className="row wrap" style={{ gap: 4 }}>
          {ICONS.map((i) => <button key={i} className={'btn icon sm ' + (c.icon === i ? 'primary' : 'ghost')} onClick={() => setC({ ...c, icon: i })}><Icon name={i} /></button>)}
        </div>
      </Field>
      <label className="row"><Switch on={!!c.optional} onChange={(v) => setC({ ...c, optional: v })} />{tr('Необязательные расходы (для анализа «можно сократить»)')}</label>
      <label className="row"><Switch on={!!c.hidden} onChange={(v) => setC({ ...c, hidden: v })} />{tr('Скрыть в таблице месяца')}</label>
    </Modal>
  );
}

/** Password encryption of the database file, its previous copy and all backups. */
function Encryption() {
  const [st, setSt] = useState<{ encrypted: boolean } | null>(null);
  const [mode, setMode] = useState<'on' | 'change' | 'off' | null>(null);
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => gf().vaultState().then(setSt);
  useEffect(() => { load(); }, []);
  const close = () => { setMode(null); setCur(''); setPw(''); setPw2(''); };
  const save = async () => {
    setBusy(true);
    const r = await run(gf().vaultSet(mode === 'off' ? null : pw, st?.encrypted ? cur : undefined));
    setBusy(false);
    if (r) {
      useApp.getState().toast(mode === 'off' ? t('Шифрование выключено') : t('База зашифрована. Копий перешифровано: {n}', { n: (r as any).backups }), 'good');
      close(); load();
    }
  };
  const weak = pw.length > 0 && pw.length < 8;
  const ok = mode === 'off' ? !!cur : pw.length >= 6 && pw === pw2 && (!st?.encrypted || !!cur);
  return (
    <>
      <Row t={t('Шифрование базы паролем')} s={st?.encrypted ? t('Включено — база, её копия и все резервные копии зашифрованы (AES-256)') : t('Выключено — файлы данных можно прочитать, если получить доступ к компьютеру')}>
        <div className="row">
          {st?.encrypted && <button className="btn sm ghost" onClick={() => setMode('off')}>{t('Выключить')}</button>}
          <button className="btn sm" onClick={() => setMode(st?.encrypted ? 'change' : 'on')}>{st?.encrypted ? t('Сменить пароль') : t('Включить')}</button>
        </div>
      </Row>
      {mode && (
        <Modal title={mode === 'off' ? t('Выключить шифрование') : mode === 'change' ? t('Сменить пароль') : t('Зашифровать базу')} onClose={close} footer={<>
          <button className="btn" onClick={close}>{t('Отмена')}</button>
          <button className="btn primary" disabled={!ok || busy} onClick={save}><Icon name={busy ? 'refresh' : 'lock'} className={busy ? 'spin' : ''} />{mode === 'off' ? t('Выключить') : t('Сохранить')}</button>
        </>}>
          {mode !== 'off' && (
            <div className="tip warn" style={{ marginBottom: 12 }}><div className="ic"><Icon name="alert" /></div><div>
              <b>{t('Запишите пароль')}</b>
              <p>{t('Восстановить забытый пароль невозможно: без него не открыть ни базу, ни резервные копии. GeldFlow будет спрашивать пароль при каждом запуске.')}</p>
            </div></div>
          )}
          {st?.encrypted && <Field label={t('Текущий пароль')}><input className="input" type="password" autoFocus value={cur} onChange={(e) => setCur(e.target.value)} /></Field>}
          {mode !== 'off' && (
            <>
              <Field label={t('Новый пароль')} hint={weak ? t('Лучше длиннее: 10 и более символов или несколько слов') : t('Не короче 6 символов')}><input className="input" type="password" autoFocus={!st?.encrypted} value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
              <Field label={t('Повторите пароль')} hint={pw2 && pw !== pw2 ? t('Пароли не совпадают') : undefined}><input className="input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok && save()} /></Field>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
