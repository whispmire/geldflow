// First-run wizard: who keeps the budget, which banks, first statements,
// whose card is whose, and today's balance. Everything can be changed later.
import { useEffect, useState } from 'react';
import type { Db } from '../../shared/types';
import { SHARED } from '../../shared/types';
import { BANKS, PERSON_COLORS, bankInfo } from '../../shared/defaults';
import type { CardInfo } from '../../shared/household';
import { money, plural } from '../../shared/util';
import { Icon, Logo } from '../components/Icon';
import { MoneyInput, Owner, Seg } from '../components/ui';
import { gf, op, run } from '../state';
import { LANGS, t, type Lang } from '../../shared/i18n';

type Step = 'welcome' | 'people' | 'banks' | 'statements' | 'cards' | 'balance' | 'done';
const ORDER: Step[] = ['welcome', 'people', 'banks', 'statements', 'cards', 'balance', 'done'];

interface ImportRow { file: string; status: string; error?: string; summary?: { add: number; dup: number; skip: number; total: number }; kind?: string }

export function Onboarding({ db }: { db: Db }) {
  const configured = db.people.length > 0;
  const [step, setStep] = useState<Step>(configured ? 'statements' : 'welcome');
  const [count, setCount] = useState<1 | 2>(2);
  const [names, setNames] = useState<string[]>(['', '']);
  const [colors, setColors] = useState<string[]>([PERSON_COLORS[0], PERSON_COLORS[1]]);
  const [banks, setBanks] = useState<string[]>(['sparkasse', 'paypal']);
  const [ppOwner, setPpOwner] = useState<number | 'shared'>(0);
  const [busy, setBusy] = useState(false);
  const [imported, setImported] = useState<ImportRow[]>([]);
  const [over, setOver] = useState(false);
  const [cards, setCards] = useState<CardInfo[]>([]);
  const [balance, setBalance] = useState<number | null>(null);

  const people = names.slice(0, count).map((n) => n.trim());
  const namesOk = people.every((n) => n.length > 0) && new Set(people.map((n) => n.toLowerCase())).size === people.length;
  const go = (s: Step) => setStep(s);
  const idx = ORDER.indexOf(step);

  const loadCards = async () => {
    const c = (await run(gf().cards())) as CardInfo[] | undefined;
    setCards(c || []);
    return c || [];
  };
  useEffect(() => { if (step === 'cards') void loadCards(); }, [step]);

  const createHousehold = async () => {
    setBusy(true);
    try {
      await op('setupHousehold', {
        people: people.map((name, i) => ({ name, color: colors[i] })),
        banks,
        paypalOwner: banks.includes('paypal') && count > 1 ? ppOwner : undefined,
      });
      go('statements');
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  const importFiles = async (files?: File[]) => {
    setBusy(true);
    try {
      const r = (await run(gf().setupImport(files))) as ImportRow[] | undefined;
      if (r?.length) setImported((x) => [...x, ...r]);
    } finally { setBusy(false); }
  };

  const afterStatements = async () => {
    const c = db.people.length > 1 ? await loadCards() : [];
    go(c.length ? 'cards' : 'balance');
  };

  const finish = async () => {
    setBusy(true);
    try {
      if (balance != null) await op('setBalanceNow', balance);
      await op('finishSetup');
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  const wanted = banks.map((b) => bankInfo(b)).filter((b): b is NonNullable<typeof b> => !!b);
  const totalAdded = imported.reduce((a, r) => a + (r.summary?.add || 0), 0);

  return (
    <div className="onb">
      <div className="onb-card">
        <div className="onb-head">
          <Logo /><b>GeldFlow</b>
          <div className="onb-dots">{ORDER.slice(1, -1).map((s, i) => <span key={s} className={i + 1 <= idx ? 'on' : ''} />)}</div>
        </div>

        {step === 'welcome' && (
          <div className="onb-body">
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
              <Seg value={(db.settings.lang || 'ru') as Lang} onChange={(v) => op('updateSettings', { lang: v })} options={LANGS} />
            </div>
            <h1>{t('Семейный бюджет без таблиц')}</h1>
            <p className="lead">{t('GeldFlow сам разбирает выписки банка и PayPal, раскладывает траты по категориям и показывает, кто сколько потратил. Всё хранится только на этом компьютере.')}</p>
            <div className="onb-feats">
              <div><Icon name="upload" /><b>{t('Выписки CSV, PDF, CAMT и онлайн-банк')}</b><span>{t('Sparkasse, Volksbank, DKB, ING, N26, PayPal и другие')}</span></div>
              <div><Icon name="users" /><b>{t('Один или двое')}</b><span>{t('Личные и общие расходы, «пополам»')}</span></div>
              <div><Icon name="shield" /><b>{t('Офлайн и надёжно')}</b><span>{t('Резервные копии и отмена любого действия')}</span></div>
            </div>
            <div className="onb-foot">
              <button className="btn ghost" onClick={async () => { const r = await run(gf().packImport()); if (r) await op('finishSetup'); }}><Icon name="file" />{t('У меня есть файл настроек семьи')}</button>
              <span className="spacer" />
              <button className="btn primary" autoFocus onClick={() => go('people')}>{t('Начать')}<Icon name="right" /></button>
            </div>
          </div>
        )}

        {step === 'people' && (
          <div className="onb-body">
            <h2>{t('Кто ведёт бюджет?')}</h2>
            <p className="muted">{t('Имена нужны, чтобы делить расходы. Потом можно добавить участников или переименовать.')}</p>
            <div className="seg" style={{ margin: '14px 0' }}>
              <button className={count === 1 ? 'on' : ''} onClick={() => setCount(1)}>{t('Только я')}</button>
              <button className={count === 2 ? 'on' : ''} onClick={() => setCount(2)}>{t('Нас двое')}</button>
            </div>
            <div className="onb-people">
              {Array.from({ length: count }, (_, i) => (
                <div className="onb-person" key={i}>
                  <span className="avatar" style={{ background: colors[i] }}>{(names[i] || '').trim().slice(0, 1).toUpperCase() || '?'}</span>
                  <input className="input grow" placeholder={i === 0 ? t('Ваше имя') : t('Имя партнёра')} value={names[i]} autoFocus={i === 0} maxLength={40}
                    onChange={(e) => setNames((n) => n.map((x, j) => (j === i ? e.target.value : x)))}
                    onKeyDown={(e) => { if (e.key === 'Enter' && namesOk) go('banks'); }} />
                  <div className="onb-colors">
                    {PERSON_COLORS.map((c) => <button key={c} title={t('Цвет')} className={colors[i] === c ? 'on' : ''} style={{ background: c }} onClick={() => setColors((x) => x.map((y, j) => (j === i ? c : y)))} />)}
                  </div>
                </div>
              ))}
            </div>
            {count === 2 && <p className="small muted" style={{ marginTop: 10 }}>{t('Кроме личных расходов у вас будут «Общие» и «Пополам» — например, аренда и продукты.')}</p>}
            <div className="onb-foot">
              <button className="btn ghost" onClick={() => go('welcome')}><Icon name="left" />{t('Назад')}</button>
              <span className="spacer" />
              <button className="btn primary" disabled={!namesOk} onClick={() => go('banks')}>{t('Дальше')}<Icon name="right" /></button>
            </div>
          </div>
        )}

        {step === 'banks' && (
          <div className="onb-body">
            <h2>{t('Где хранятся деньги?')}</h2>
            <p className="muted">{t('Отметьте банки и PayPal, из которых будете загружать выписки. Незнакомый банк тоже подойдёт — нужен экспорт в CSV.')}</p>
            <div className="onb-banks">
              {BANKS.map((b) => {
                const on = banks.includes(b.id);
                return (
                  <button key={b.id} className={'onb-bank' + (on ? ' on' : '')} onClick={() => setBanks((x) => (on ? x.filter((y) => y !== b.id) : [...x, b.id]))}>
                    <span className="dot" style={{ background: b.color }} />{b.name}{on && <Icon name="check" size={14} />}
                  </button>
                );
              })}
            </div>
            {banks.includes('paypal') && count === 2 && (
              <div className="onb-q">
                <b>{t('Чей аккаунт PayPal?')}</b>
                <div className="seg">
                  {people.map((n, i) => <button key={i} className={ppOwner === i ? 'on' : ''} onClick={() => setPpOwner(i)}>{n}</button>)}
                  <button className={ppOwner === 'shared' ? 'on' : ''} onClick={() => setPpOwner('shared')}>{t('Общий')}</button>
                </div>
              </div>
            )}
            <div className="onb-foot">
              <button className="btn ghost" onClick={() => go('people')}><Icon name="left" />{t('Назад')}</button>
              <span className="spacer" />
              <button className="btn primary" disabled={busy} onClick={createHousehold}>{t('Дальше')}<Icon name="right" /></button>
            </div>
          </div>
        )}

        {step === 'statements' && (
          <div className="onb-body">
            <h2>{t('Загрузите выписки')}</h2>
            <p className="muted">{t('По ним GeldFlow узнает ваши траты, доходы, подписки и карты. Лучше всего — операции за 2–3 последних месяца.')}</p>
            <label className={'drop' + (over ? ' over' : '')} style={{ margin: '12px 0' }}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true); }} onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); const f = [...e.dataTransfer.files].filter((x) => /\.(csv|pdf|txt)$/i.test(x.name)); if (f.length) void importFiles(f); }}>
              <input type="file" multiple accept=".csv,.pdf,.CSV,.PDF,.txt" style={{ display: 'none' }} onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; if (f.length) void importFiles(f); }} />
              <Icon name={busy ? 'refresh' : 'upload'} className={busy ? 'spin' : ''} />
              <b>{busy ? t('Читаю выписки…') : t('Перетащите CSV или PDF сюда')}</b>
              <div className="muted">{t('или нажмите, чтобы выбрать. Можно несколько файлов сразу.')}</div>
            </label>
            {imported.length > 0 && (
              <div className="list">
                {imported.map((r, i) => (
                  <div className="li" key={i}>
                    <Icon name={r.status === 'error' ? 'alert' : 'check'} size={16} className={r.status === 'error' ? 'neg' : 'pos'} />
                    <div className="grow"><div className="t ell1">{r.file}</div><div className="s">{r.status === 'error' ? r.error : r.status === 'already' ? t('уже загружено') : `${r.summary?.add ?? 0} ${plural(r.summary?.add ?? 0, 'операция', 'операции', 'операций')}${r.summary?.dup ? t(' · повторов {dup}', { dup: r.summary.dup }) : ''}`}</div></div>
                  </div>
                ))}
              </div>
            )}
            {imported.length === 0 && wanted.length > 0 && (
              <div className="list onb-hints">
                {wanted.map((b) => (
                  <div key={b.id} className={'li' + (b.url ? ' click' : '')} onClick={() => b.url && gf().openUrl(b.url)}>
                    <span className="dot" style={{ background: b.color }} />
                    <div className="grow"><div className="t">{b.name}</div><div className="s">{b.export}</div></div>
                    {b.url && <Icon name="external" size={14} className="muted" />}
                  </div>
                ))}
              </div>
            )}
            <div className="onb-foot">
              <span className="small muted">{totalAdded ? t('Загружено операций: {totalAdded}', { totalAdded }) : t('Выписки можно добавить и позже')}</span>
              <span className="spacer" />
              <button className="btn primary" disabled={busy} onClick={afterStatements}>{imported.length ? t('Дальше') : t('Пропустить')}<Icon name="right" /></button>
            </div>
          </div>
        )}

        {step === 'cards' && (
          <div className="onb-body">
            <h2>{t('Чья это карта?')}</h2>
            <p className="muted">{t('В выписке есть оплаты разными картами. Укажите владельца — все покупки по этой карте будут записываться на этого человека.')}</p>
            <div className="list" style={{ marginTop: 10 }}>
              {cards.map((c) => (
                <div className="li" key={c.account + c.card}>
                  <span className="cat-ico" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}><Icon name="wallet" /></span>
                  <div className="grow">
                    <div className="t">{t('Карта …')}{c.card} <span className="muted small">· {bankInfo(c.account)?.name || c.account}</span></div>
                    <div className="s ell1">{c.count} {plural(c.count, 'операция', 'операции', 'операций')}{' '}{t('на')}{' '}{money(Math.abs(c.total))} · {c.samples.join(', ')}</div>
                  </div>
                  <div className="seg">
                    {db.people.map((p) => <button key={p.id} className={c.owner === p.id ? 'on' : ''} onClick={async () => { await op('assignCard', c.card, p.id, c.account); await loadCards(); }}>{p.name}</button>)}
                    <button className={c.owner === SHARED ? 'on' : ''} onClick={async () => { await op('assignCard', c.card, SHARED, c.account); await loadCards(); }}>{t('Общая')}</button>
                  </div>
                </div>
              ))}
            </div>
            <div className="onb-foot">
              <button className="btn ghost" onClick={() => go('statements')}><Icon name="left" />{t('Назад')}</button>
              <span className="spacer" />
              <button className="btn primary" onClick={() => go('balance')}>{t('Дальше')}<Icon name="right" /></button>
            </div>
          </div>
        )}

        {step === 'balance' && (
          <div className="onb-body">
            <h2>{t('Сколько денег сейчас?')}</h2>
            <p className="muted">{t('Сумма на всех счетах вместе (банк + PayPal + наличные) на сегодня. От неё GeldFlow посчитает остаток и прогноз. Можно пропустить.')}</p>
            <div className="row" style={{ margin: '16px 0', maxWidth: 320 }}>
              <MoneyInput value={balance} onChange={setBalance} autoFocus placeholder={t('например 1.250,00')} onEnter={() => go('done')} />
              <span className="muted">€</span>
            </div>
            <div className="onb-foot">
              <button className="btn ghost" onClick={() => go(cards.length ? 'cards' : 'statements')}><Icon name="left" />{t('Назад')}</button>
              <span className="spacer" />
              <button className="btn primary" onClick={() => go('done')}>{balance == null ? t('Пропустить') : t('Дальше')}<Icon name="right" /></button>
            </div>
          </div>
        )}

        {step === 'done' && (
          <div className="onb-body">
            <h2>{t('Всё готово')}</h2>
            <div className="onb-summary">
              <div><span className="muted">{t('Участники')}</span><div className="row wrap">{db.people.map((p) => <span key={p.id} className="row" style={{ gap: 6 }}><Owner db={db} id={p.id} sm />{p.name}</span>)}</div></div>
              <div><span className="muted">{t('Операций')}</span><b>{db.txns.length}</b></div>
              <div><span className="muted">{t('Счета')}</span><b>{db.accounts.filter((a) => a.kind !== 'cash').map((a) => a.name).join(', ') || '—'}</b></div>
              {balance != null && <div><span className="muted">{t('Остаток сегодня')}</span><b>{money(balance)}</b></div>}
            </div>
            <div className="tip info" style={{ marginTop: 14 }}>
              <div className="ic"><Icon name="sparkles" /></div>
              <div><b>{t('Дальше всё просто')}</b><p>{t('Раз в неделю-две загружайте свежие выписки — перетащите файл в окно или сохраните его в папку выписок. Если GeldFlow ошибётся с категорией или владельцем, исправьте один раз — он запомнит.')}</p></div>
            </div>
            <div className="onb-foot">
              <span className="spacer" />
              <button className="btn primary" autoFocus disabled={busy} onClick={finish}>{t('Открыть GeldFlow')}<Icon name="right" /></button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
