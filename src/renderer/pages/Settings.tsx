// Settings: appearance, family, categories, accounts, notifications, backups, transfer, security, updates.
import { useEffect, useState } from 'react';
import type { Account, Category, Db, Person } from '../../shared/types';
import type { CardInfo } from '../../shared/household';
import { money, plural, uid } from '../../shared/util';
import { Icon } from '../components/Icon';
import { Field, Modal, MoneyInput, PageHead, Seg, Switch, ask, promptText } from '../components/ui';
import { gf, op, run, useApp } from '../state';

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

  const putPerson = (p: Person) => op('putItem', 'people', p, `участник «${p.name}»`);
  const putAccount = (a: Account) => op('putItem', 'accounts', a, `счёт «${a.name}»`);

  return (
    <div className="page">
      <PageHead title="Настройки" sub={info ? `GeldFlow ${info.version}` : ''} />
      <div className="cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', alignItems: 'start' }}>
        <Section icon="sun" title="Внешний вид">
          <Row t="Тема"><Seg value={s.theme} onChange={(v) => { set({ theme: v }); }} options={[['system', 'Как в Windows'], ['light', 'Светлая'], ['dark', 'Тёмная']]} /></Row>
          <Row t="Плотность"><Seg value={s.density} onChange={(v) => set({ density: v })} options={[['comfortable', 'Обычная'], ['compact', 'Компактная']]} /></Row>
          <Row t="Владельцы в таблице месяца" s="Цветные инициалы участников в ячейках"><Switch on={s.gridShowOwners} onChange={(v) => set({ gridShowOwners: v })} /></Row>
          <Row t="Скрывать пустые категории" s="В таблице месяца по умолчанию"><Switch on={s.gridHideEmpty} onChange={(v) => set({ gridHideEmpty: v })} /></Row>
          <Row t="Скрывать суммы" s="Размытие — для работы при посторонних (наведите, чтобы увидеть)"><Switch on={s.hideAmounts} onChange={(v) => set({ hideAmounts: v })} /></Row>
        </Section>

        <Section icon="users" title="Семья" right={<button className="btn sm" onClick={async () => { const n = await promptText('Новый участник', 'Имя'); if (n?.trim()) op('addPerson', n.trim()); }}><Icon name="plus" />Участник</button>}>
          {db.people.length === 0 && <div className="small muted">Участников нет — расходы не делятся по людям.</div>}
          {db.people.map((p) => (
            <div className="li" key={p.id}>
              <input type="color" value={p.color} onChange={(e) => putPerson({ ...p, color: e.target.value })} style={{ width: 30, height: 30, border: 0, background: 'none', padding: 0 }} />
              <input className="input sm grow" defaultValue={p.name} onBlur={(e) => e.target.value && e.target.value !== p.name && putPerson({ ...p, name: e.target.value })} />
              <input className="input sm" style={{ width: 50, textAlign: 'center' }} defaultValue={p.short} maxLength={2} onBlur={(e) => e.target.value && e.target.value !== p.short && putPerson({ ...p, short: e.target.value })} />
              {db.people.length > 1 && <button className="btn sm ghost icon" title="Удалить участника" onClick={async () => { if (await ask(`Удалить «${p.name}»? Его операции останутся, но станут «не определён». Можно отменить через Ctrl+Z.`, 'Удалить', true)) op('removePerson', p.id); }}><Icon name="trash" /></button>}
            </div>
          ))}
          <div className="small muted" style={{ marginTop: 6 }}>Кроме людей, расход может быть «Общим» или «Пополам» (делится поровну).</div>
          {db.people.length > 1 && cards.length > 0 && <>
            <div className="sep" />
            <div className="t" style={{ fontWeight: 600, marginBottom: 4 }}>Карты</div>
            {cards.map((c) => (
              <div className="li" key={c.account + c.card}>
                <Icon name="wallet" size={16} className="muted" />
                <div className="grow"><div className="t">…{c.card} <span className="small muted">{db.accounts.find((a) => a.id === c.account)?.name || c.account}</span></div><div className="s ell1">{c.count} {plural(c.count, 'операция', 'операции', 'операций')} · {c.samples.join(', ')}</div></div>
                <select className="select sm" value={c.owner || ''} onChange={async (e) => { if (e.target.value) { await op('assignCard', c.card, e.target.value, c.account); loadCards(); } }}>
                  <option value="">— чья? —</option>
                  {db.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  <option value="shared">Общая</option>
                </select>
              </div>
            ))}
          </>}
          <div className="sep" />
          <div className="row wrap">
            <button className="btn sm" title="Создаёт правила «кто обычно платит здесь» по уже размеченным операциям" onClick={() => op('learnHistory')}><Icon name="wand" />Выучить по истории</button>
            <button className="btn sm ghost" title="Участники, счета, категории и ваши правила — без операций" onClick={() => run(gf().packExport())}><Icon name="download" />Сохранить настройки семьи</button>
            <button className="btn sm ghost" onClick={async () => { if (await ask('Добавить участников, счета, категории и правила из файла настроек семьи? Операции не меняются.', 'Загрузить')) { const r = await run(gf().packImport()); if (r) loadCards(); } }}><Icon name="upload" />Загрузить</button>
          </div>
        </Section>

        <Section icon="grid" title="Категории" right={<button className="btn sm" onClick={() => setCat({ id: uid('cat-'), name: '', short: '', icon: 'bag', color: '#6d4aff', kind: 'expense', order: db.categories.length + 1 })}><Icon name="plus" />Категория</button>}>
          {[...db.categories].sort((a, b) => a.order - b.order).map((c) => (
            <div className="li click" key={c.id} onClick={() => setCat({ ...c })} style={{ opacity: c.hidden ? 0.5 : 1 }}>
              <span className="cat-ico" style={{ background: c.color + '1f', color: c.color }}><Icon name={c.icon} /></span>
              <div className="grow"><div className="t">{c.name}</div><div className="s">{{ income: 'доход', expense: 'расход', fixed: 'регулярный', savings: 'накопления' }[c.kind]}{c.optional ? ' · необязательный' : ''}{c.hidden ? ' · скрыта' : ''}</div></div>
              <Icon name="right" size={14} className="muted" />
            </div>
          ))}
        </Section>

        <Section icon="wallet" title="Счета и начальный остаток">
          {db.accounts.map((a) => (
            <div className="li" key={a.id}>
              <input type="color" value={a.color} onChange={(e) => putAccount({ ...a, color: e.target.value })} style={{ width: 30, height: 30, border: 0, background: 'none', padding: 0 }} />
              <input className="input sm grow" defaultValue={a.name} onBlur={(e) => e.target.value && e.target.value !== a.name && putAccount({ ...a, name: e.target.value })} />
            </div>
          ))}
          <button className="btn sm ghost" onClick={async () => { const n = await promptText('Новый счёт', 'Название'); if (n) putAccount({ id: uid('acc-'), name: n, kind: 'other', color: '#6b7a90', onBudget: true }); }}><Icon name="plus" />Счёт</button>
          <div className="sep" />
          <div className="row">
            <Field label="Дата начала учёта"><input className="input" type="date" value={opening.date} onChange={(e) => setOpening({ ...opening, date: e.target.value })} /></Field>
            <Field label="Остаток на эту дату, €"><MoneyInput value={opening.amount} onChange={(v) => setOpening({ ...opening, amount: v ?? 0 })} /></Field>
            <button className="btn" style={{ alignSelf: 'flex-end' }} disabled={opening.date === db.opening.date && opening.amount === db.opening.amount} onClick={() => op('setOpening', opening.date, opening.amount).then(() => useApp.getState().toast('Начальный остаток сохранён', 'good'))}>Сохранить</button>
          </div>
          <Row t="Неприкосновенный резерв" s="Вычитается из «реально доступно»"><div style={{ width: 140 }}><MoneyInput value={s.reserve} onChange={(v) => set({ reserve: Math.abs(v || 0) })} /></div></Row>
          <Row t="Крупная трата от" s="Уведомлять о таких расходах"><div style={{ width: 140 }}><MoneyInput value={s.bigExpense} onChange={(v) => set({ bigExpense: Math.abs(v || 0) })} /></div></Row>
        </Section>

        <Section icon="bell" title="Работа в фоне и уведомления">
          <Row t="Запускать вместе с Windows" s="Свёрнуто в трей — следит за выписками и напоминает о платежах"><Switch on={s.startWithWindows} onChange={(v) => set({ startWithWindows: v })} /></Row>
          <Row t="Закрытие сворачивает в трей"><Switch on={s.closeToTray} onChange={(v) => set({ closeToTray: v })} /></Row>
          <Row t="Уведомления Windows" s="Подписки, возвраты, бюджеты, прогноз"><Switch on={s.notifications} onChange={(v) => set({ notifications: v })} /></Row>
        </Section>

        <Section icon="shield" title="Резервные копии" right={<button className="btn sm" onClick={async () => { await run(gf().backupNow(), 'Копия создана'); refresh(); }}><Icon name="plus" />Создать</button>}>
          <div className="small text-2">Копии создаются автоматически: каждый день, перед обновлением и перед восстановлением. Хранится {s.backupKeep} последних + по одной за каждый месяц.</div>
          <div className="row" style={{ margin: '8px 0' }}>
            <code className="small grow ell1" style={{ background: 'var(--bg-2)', padding: '6px 9px', borderRadius: 8, userSelect: 'text' }}>{info?.backupDir}</code>
            <button className="btn sm" onClick={() => gf().backupFolder()}><Icon name="folder" /></button>
            <button className="btn sm ghost" onClick={async () => { const p = await gf().pickFolder('Папка для резервных копий'); if (p) { await set({ backupFolder: p }); setTimeout(refresh, 300); } }}>Изменить</button>
          </div>
          <div className="list" style={{ maxHeight: 260, overflow: 'auto' }}>
            {backups.slice(0, 40).map((b) => (
              <div className="li" key={b.file}>
                <Icon name="file" size={16} className="muted" />
                <div className="grow"><div className="t">{new Date(b.date).toLocaleString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div><div className="s">{{ auto: 'автоматически', daily: 'ежедневная', manual: 'вручную', 'before-update': 'перед обновлением', 'before-restore': 'перед восстановлением', 'before-migration': 'перед переносом' }[b.reason as string] || b.reason} · {Math.round(b.size / 1024)} КБ</div></div>
                <button className="btn sm ghost" onClick={async () => { if (await ask(`Восстановить данные из копии от ${new Date(b.date).toLocaleString('ru-RU')}?\nТекущее состояние будет сохранено отдельной копией.`, 'Восстановить')) { await run(gf().restore(b.file), 'Данные восстановлены'); refresh(); } }}>Восстановить</button>
              </div>
            ))}
          </div>
        </Section>

        <Section icon="copy" title="Перенос на другой компьютер">
          <div className="small text-2">Сохраните один файл, перенесите его (флешка, облако) и откройте на новом компьютере в GeldFlow. Можно защитить паролем.</div>
          <div className="row wrap" style={{ marginTop: 8 }}>
            <button className="btn" onClick={async () => { const pw = await promptText('Пароль для файла', 'Пароль (оставьте пустым — без шифрования)', '', true); if (pw === null) return; await run(gf().transferExport(pw || undefined), 'Файл переноса сохранён'); }}><Icon name="download" />Сохранить файл переноса</button>
            <button className="btn" onClick={async () => {
              if (!(await ask('Загрузить данные из файла? Текущие данные будут заменены (их копия сохранится).', 'Выбрать файл'))) return;
              let r = await run(gf().transferImport());
              if (r && (r as any).needPassword) { const pw = await promptText('Файл зашифрован', 'Пароль', '', true); if (pw) r = await run(gf().transferImport(pw)); }
              if (r && (r as any).ok) useApp.getState().toast(`Загружено операций: ${(r as any).txns}`, 'good');
            }}><Icon name="upload" />Загрузить из файла</button>
          </div>
        </Section>

        <Section icon="lock" title="Конфиденциальность">
          <div className="small text-2">Все данные хранятся только на этом компьютере. GeldFlow не отправляет данные в интернет — только проверяет наличие обновлений.</div>
          <Row t="PIN-код при запуске" s={s.pin ? 'Установлен' : 'Не установлен'}>
            <div className="row">
              {s.pin && <button className="btn sm ghost" onClick={() => run(gf().setPin(null), 'PIN снят')}>Снять</button>}
              <button className="btn sm" onClick={async () => { const p = await promptText('PIN-код', 'Новый PIN (4–8 цифр)', '', true); if (p && /^\d{4,8}$/.test(p)) run(gf().setPin(p), 'PIN установлен'); else if (p) useApp.getState().toast('PIN — от 4 до 8 цифр', 'err'); }}>{s.pin ? 'Изменить' : 'Установить'}</button>
            </div>
          </Row>
          <Row t="Блокировать при бездействии" s="Минут; 0 — не блокировать"><input className="input sm" type="number" min={0} style={{ width: 80 }} value={s.lockAfterMin} onChange={(e) => set({ lockAfterMin: Math.max(0, +e.target.value || 0) })} /></Row>
        </Section>

        <Section icon="refresh" title="Обновления">
          <Row t="Автоматические обновления" s="Загружаются в фоне и устанавливаются при перезапуске. Данные не затрагиваются, перед обновлением делается копия."><Switch on={s.autoUpdate} onChange={(v) => set({ autoUpdate: v })} /></Row>
          <div className="row" style={{ marginTop: 6 }}>
            <span className="grow small text-2">{{ idle: 'Версия ' + (info?.version || ''), checking: 'Проверка…', latest: 'Установлена последняя версия ' + (info?.version || ''), downloading: `Загрузка ${update.version || ''}… ${update.progress ?? 0}%`, ready: `Версия ${update.version} готова к установке`, error: 'Не удалось проверить: ' + (update.error || ''), dev: 'Режим разработки' }[update.status] || update.status}</span>
            {update.status === 'ready' ? <button className="btn primary sm" onClick={() => gf().installUpdate()}><Icon name="refresh" />Перезапустить и обновить</button> : <button className="btn sm" onClick={() => gf().checkUpdate()}>Проверить</button>}
          </div>
        </Section>

        <Section icon="history" title="Данные GeldFlow 3">
          {db.migration ? <div className="small text-2">Перенесено {new Date(db.migration.at).toLocaleDateString('ru-RU')}: {db.migration.txns} операций за {db.migration.months} мес., конечный остаток {money(db.migration.endBalance)}.<br />Источник: <span style={{ userSelect: 'text' }}>{db.migration.file}</span></div> : <div className="small text-2">Перенос не выполнялся.</div>}
          {legacy.length > 0 && (
            <details style={{ marginTop: 8 }}>
              <summary className="small" style={{ cursor: 'pointer' }}>Перенести заново из другого файла…</summary>
              {legacy.slice(0, 10).map((l) => (
                <div className="li" key={l.file}>
                  <div className="grow"><div className="t ell1">{l.file.split(/[\\/]/).pop()}</div><div className="s">{l.label} · {new Date(l.mtime).toLocaleString('ru-RU')}</div></div>
                  <button className="btn sm" onClick={async () => { if (await ask('Заменить все операции данными из этого файла? Настройки и ваши правила сохранятся, текущие данные — в резервной копии.', 'Перенести')) { const r = await run(gf().legacyMigrate(l.file)); if (r) useApp.getState().toast(`Перенесено: ${(r as any).txns} операций`, 'good'); } }}>Перенести</button>
                </div>
              ))}
            </details>
          )}
          <div className="small muted" style={{ marginTop: 8 }}>Папка данных: <span style={{ userSelect: 'text' }}>{info?.dataDir}</span></div>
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
    <Modal title={isNew ? 'Новая категория' : c.name} onClose={close} footer={<>
      {!isNew && <button className="btn ghost danger" onClick={async () => { if (await ask(`Удалить категорию «${c.name}»?`, 'Удалить', true)) { await op('removeItem', 'categories', c.id, 'категория удалена'); close(); } }}><Icon name="trash" /></button>}
      <div className="grow" /><button className="btn" onClick={close}>Отмена</button>
      <button className="btn primary" disabled={!c.name} onClick={async () => { await op('putItem', 'categories', { ...c, short: c.short || c.name.slice(0, 12) }, `категория «${c.name}»`); close(); }}>Сохранить</button>
    </>}>
      <div className="grid2">
        <Field label="Название"><input className="input" value={c.name} autoFocus onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
        <Field label="Короткое (в таблице)"><input className="input" value={c.short} onChange={(e) => setC({ ...c, short: e.target.value })} /></Field>
      </div>
      <div className="grid3">
        <Field label="Тип">
          <select className="select" value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value as any })}>
            <option value="expense">Расход</option><option value="fixed">Регулярный платёж</option><option value="income">Доход</option><option value="savings">Накопления</option>
          </select>
        </Field>
        <Field label="Цвет"><input className="input" type="color" value={c.color} onChange={(e) => setC({ ...c, color: e.target.value })} style={{ padding: 3 }} /></Field>
        <Field label="Порядок"><input className="input" type="number" value={c.order} onChange={(e) => setC({ ...c, order: +e.target.value || 0 })} /></Field>
      </div>
      <Field label="Значок">
        <div className="row wrap" style={{ gap: 4 }}>
          {ICONS.map((i) => <button key={i} className={'btn icon sm ' + (c.icon === i ? 'primary' : 'ghost')} onClick={() => setC({ ...c, icon: i })}><Icon name={i} /></button>)}
        </div>
      </Field>
      <label className="row"><Switch on={!!c.optional} onChange={(v) => setC({ ...c, optional: v })} />Необязательные расходы (для анализа «можно сократить»)</label>
      <label className="row"><Switch on={!!c.hidden} onChange={(v) => setC({ ...c, hidden: v })} />Скрыть в таблице месяца</label>
    </Modal>
  );
}
