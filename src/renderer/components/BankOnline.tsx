// Online banking (FinTS): connect a bank, fetch new bookings with PIN + TAN.
import { useEffect, useRef, useState } from 'react';
import type { BankLink, Db, FintsStep } from '../../shared/types';
import { money } from '../../shared/util';
import { locale, t } from '../../shared/i18n';
import { Icon } from './Icon';
import { Field, Modal, Switch, ask } from './ui';
import { gf, op, run, useApp } from '../state';

const newId = () => 'f' + Math.random().toString(36).slice(2) + Date.now().toString(36);

export function BankOnlineCard({ db }: { db: Db }) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [fetchLink, setFetchLink] = useState<BankLink | null>(null);
  useEffect(() => { gf().fintsAvailable().then(setAvailable).catch(() => setAvailable(false)); }, [db.settings.fintsProductId]);
  const links = db.bankLinks || [];

  return (
    <div className="card">
      <h3><Icon name="landmark" size={16} />{t('Банк онлайн')}<span className="aside">FinTS / HBCI</span></h3>
      {available === false && <FintsActivate />}
      {available && links.length === 0 && (
        <p className="muted small" style={{ marginTop: 0 }}>{t('Операции загружаются прямо из онлайн-банкинга: Sparkasse, Volksbank, Commerzbank, comdirect, Postbank, Deutsche Bank, ING и ещё более 2000 банков. Вход — логин и PIN онлайн-банкинга, подтверждение — pushTAN или TAN. PIN не сохраняется.')}</p>
      )}
      <div className="list">
        {links.map((l) => (
          <div key={l.id} className="li" style={{ alignItems: 'flex-start' }}>
            <span className="cat-ico" style={{ background: 'var(--accent-soft, #7c5cff1a)', color: 'var(--accent)' }}><Icon name="landmark" /></span>
            <div className="grow">
              <div className="t">{l.bankName}</div>
              <div className="s">
                {l.lastFetch ? t('Обновлено {d}', { d: new Date(l.lastFetch).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }) : t('Ещё не загружалось')}
                {l.tanMethodName ? ` · ${l.tanMethodName}` : ''}
              </div>
              {l.lastError && <div className="small" style={{ color: 'var(--neg)' }}>{l.lastError}</div>}
              <div className="list" style={{ marginTop: 6 }}>
                {l.accounts.map((a) => (
                  <label key={a.key} className="li" style={{ padding: '4px 0' }}>
                    <Switch on={a.enabled} onChange={(v) => run(gf().fintsAccount(l.id, a.key, v))} />
                    <div className="grow"><div className="t small">{a.name} {a.iban && <span className="muted">· {a.iban.replace(/(.{4})/g, '$1 ').trim()}</span>}</div></div>
                    {a.balance != null && <span className="money small">{money(a.balance)}</span>}
                  </label>
                ))}
              </div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm primary" disabled={!available} onClick={() => setFetchLink(l)}><Icon name="refresh" />{t('Обновить')}</button>
              <button className="btn sm ghost icon" title={t('Отключить банк')} onClick={async () => { if (await ask(t('Отключить {b}? Уже загруженные операции останутся.', { b: l.bankName }), t('Отключить'), true)) run(gf().fintsRemove(l.id)); }}><Icon name="trash" /></button>
            </div>
          </div>
        ))}
      </div>
      {available && <button className="btn" style={{ marginTop: 10 }} onClick={() => setConnectOpen(true)}><Icon name="plus" />{t('Подключить банк')}</button>}
      {connectOpen && <ConnectModal onClose={() => setConnectOpen(false)} />}
      {fetchLink && <FetchModal link={fetchLink} onClose={() => setFetchLink(null)} />}
    </div>
  );
}

// ------------------------------------------------------------------ flow driver
function useFlow() {
  const [id, setId] = useState<string | null>(null);
  const [step, setStep] = useState<FintsStep | null>(null);
  const idRef = useRef<string | null>(null);
  useEffect(() => gf().onFints((m) => { if (m.id === idRef.current) setStep(m.step); }), []);
  const begin = () => { const n = newId(); idRef.current = n; setId(n); setStep({ kind: 'busy', text: t('Соединение с банком…') }); return n; };
  const answer = (v: unknown) => { if (id) { setStep({ kind: 'busy', text: t('Отправляю…') }); gf().fintsAnswer(id, v); } };
  const cancel = () => { if (id && step && step.kind !== 'done' && step.kind !== 'error') gf().fintsCancel(id); };
  return { id, step, begin, answer, cancel, reset: () => { idRef.current = null; setId(null); setStep(null); } };
}

function StepView({ step, answer, onClose, onBack }: { step: FintsStep; answer: (v: unknown) => void; onClose: () => void; onBack?: () => void }) {
  const [tan, setTan] = useState('');
  const [sel, setSel] = useState<string[] | null>(null);
  useEffect(() => { setTan(''); setSel(null); }, [step]);
  switch (step.kind) {
    case 'busy':
      return <div className="row" style={{ padding: '18px 0' }}><Icon name="refresh" className="spin" /><span>{step.text}</span></div>;
    case 'tanMethod':
      return (
        <div>
          <p>{t('Как вы подтверждаете операции в этом банке?')}</p>
          <div className="list">
            {[...step.methods].sort((a, b) => +b.decoupled - +a.decoupled).map((m) => (
              <div key={m.id} className="li click" onClick={() => answer(m.id)}>
                <Icon name={m.decoupled ? 'shield' : 'lock'} />
                <div className="grow"><div className="t">{m.name}</div>{m.decoupled && <div className="s">{t('Подтверждение в приложении банка — рекомендуется')}</div>}</div>
                <Icon name="right" size={16} className="muted" />
              </div>
            ))}
          </div>
        </div>
      );
    case 'tanMedia':
      return (
        <div>
          <p>{t('Какое устройство использовать для TAN?')}</p>
          <div className="list">{step.media.map((m) => <div key={m} className="li click" onClick={() => answer(m)}><Icon name="shield" /><div className="grow t">{m}</div></div>)}</div>
        </div>
      );
    case 'tan':
      if (step.decoupled) return (
        <div style={{ textAlign: 'center', padding: '8px 0' }}>
          <Icon name="shield" size={36} />
          <p style={{ whiteSpace: 'pre-wrap' }}>{step.challenge}</p>
          <p className="muted small">{t('Откройте приложение банка на телефоне и подтвердите. GeldFlow продолжит сам.')}</p>
          <div className="row" style={{ justifyContent: 'center' }}><Icon name="refresh" className="spin muted" size={16} /><span className="muted small">{t('Ожидаю подтверждения…')}</span></div>
          <button className="btn" style={{ marginTop: 10 }} onClick={() => answer('confirmed')}>{t('Я подтвердил')}</button>
        </div>
      );
      return (
        <div>
          <p style={{ whiteSpace: 'pre-wrap' }}>{step.challenge}</p>
          {step.photo && <img src={step.photo} alt="photoTAN" style={{ maxWidth: 240, display: 'block', margin: '8px auto' }} />}
          {step.flicker && <p className="small muted">{t('Для chipTAN введите данные вручную в TAN-генератор (режим «manuell»).')}</p>}
          <Field label="TAN"><input className="input" autoFocus inputMode="numeric" value={tan} onChange={(e) => setTan(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && tan.trim() && answer(tan)} /></Field>
          <button className="btn primary" disabled={!tan.trim()} onClick={() => answer(tan)}><Icon name="check" />{t('Подтвердить')}</button>
        </div>
      );
    case 'accounts': {
      const chosen = sel ?? step.accounts.map((a) => a.key);
      return (
        <div>
          <p>{t('Какие счета загружать в GeldFlow?')}</p>
          <div className="list">
            {step.accounts.map((a) => (
              <label key={a.key} className="li">
                <input type="checkbox" checked={chosen.includes(a.key)} onChange={(e) => setSel(e.target.checked ? [...chosen, a.key] : chosen.filter((k) => k !== a.key))} />
                <div className="grow"><div className="t">{a.name}</div><div className="s">{[a.iban, a.holder].filter(Boolean).join(' · ')}</div></div>
              </label>
            ))}
          </div>
          <button className="btn primary" style={{ marginTop: 10 }} disabled={!chosen.length} onClick={() => answer(chosen)}><Icon name="check" />{t('Продолжить')}</button>
        </div>
      );
    }
    case 'done':
      return (
        <div>
          <div className="tip good"><div className="ic"><Icon name="check" /></div><div><p style={{ margin: 0 }}>{step.message}</p></div></div>
          <button className="btn primary" style={{ marginTop: 12 }} onClick={onClose}>{t('Готово')}</button>
        </div>
      );
    case 'error':
      return (
        <div>
          <div className="tip warn"><div className="ic"><Icon name="alert" /></div><div><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{step.message}</p></div></div>
          <div className="row" style={{ marginTop: 12 }}>
            {onBack && <button className="btn" onClick={onBack}>{t('Назад')}</button>}
            <button className="btn primary" onClick={onClose}>{t('Закрыть')}</button>
          </div>
        </div>
      );
  }
}

// ------------------------------------------------------------------ connect
function ConnectModal({ onClose }: { onClose: () => void }) {
  const f = useFlow();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ blz: string; name: string; url: string }[]>([]);
  const [bank, setBank] = useState<{ blz: string; name: string; url: string } | null>(null);
  const [ibanWarn, setIbanWarn] = useState('');
  const [user, setUser] = useState('');
  const [customer, setCustomer] = useState('');
  const [pin, setPin] = useState('');
  const [adv, setAdv] = useState(false);

  useEffect(() => {
    const s = q.trim();
    if (s.length < 3 || bank) { setFound([]); return; }
    let live = true;
    gf().fintsLookup(s).then((r: any) => {
      if (!live) return;
      if (r.exact) { setBank(r.exact); setFound([]); setIbanWarn(r.ibanValid === false ? t('Похоже, в IBAN опечатка — проверьте цифры.') : ''); if (!r.exact.url) setAdv(true); }
      else { setFound(r.list); setIbanWarn(''); }
    }).catch(() => undefined);
    return () => { live = false; };
  }, [q, bank]);

  const close = () => { f.cancel(); onClose(); };
  const start = async () => {
    if (!bank) return;
    const id = f.begin();
    const p = { blz: bank.blz, url: bank.url.trim(), userId: user, customerId: customer, pin };
    setPin('');
    const r = await run(gf().fintsConnect(id, p));
    if (r === undefined) f.reset();
  };

  return (
    <Modal title={t('Подключить банк')} icon={<Icon name="landmark" />} onClose={close}>
      {f.step ? <StepView step={f.step} answer={f.answer} onClose={close} onBack={() => f.reset()} /> : (
        <div>
          <Field label={t('IBAN, код банка (BLZ) или название')} hint={ibanWarn || t('Например: DE12 6225 0030 … или «Sparkasse Hall»')}>
            <input className="input" autoFocus value={q} onChange={(e) => { setQ(e.target.value); setBank(null); }} placeholder="DE…" />
          </Field>
          {!bank && found.length > 0 && (
            <div className="list" style={{ maxHeight: 220, overflow: 'auto', marginBottom: 8 }}>
              {found.map((b) => <div key={b.blz} className="li click" onClick={() => { setBank(b); setQ(b.name); setFound([]); if (!b.url) setAdv(true); }}><div className="grow"><div className="t">{b.name}</div><div className="s">BLZ {b.blz}</div></div></div>)}
            </div>
          )}
          {bank && (
            <>
              <div className="tip info" style={{ marginBottom: 10 }}><div className="ic"><Icon name="landmark" /></div><div><b>{bank.name || `BLZ ${bank.blz}`}</b><p style={{ margin: 0 }} className="small">BLZ {bank.blz}{bank.url ? '' : ' · ' + t('адрес FinTS неизвестен — укажите его ниже')}</p></div></div>
              <Field label={t('Логин онлайн-банкинга')} hint={t('Anmeldename или Legitimations-ID — то же, что вы вводите на сайте банка')}>
                <input className="input" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" />
              </Field>
              <Field label={t('PIN онлайн-банкинга')} hint={t('PIN передаётся только в ваш банк и нигде не сохраняется')}>
                <input className="input" type="password" value={pin} onChange={(e) => setPin(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && user && pin && bank.url && start()} autoComplete="off" />
              </Field>
              <button className="btn ghost sm" onClick={() => setAdv(!adv)}>{adv ? t('Скрыть дополнительные настройки') : t('Дополнительно')}</button>
              {adv && (
                <>
                  <Field label={t('Адрес сервера FinTS')} hint={t('Его можно найти на сайте банка по запросу «FinTS URL»')}>
                    <input className="input" value={bank.url} onChange={(e) => setBank({ ...bank, url: e.target.value })} placeholder="https://…" />
                  </Field>
                  <Field label={t('Kunden-ID (если банк выдал отдельно)')}>
                    <input className="input" value={customer} onChange={(e) => setCustomer(e.target.value)} />
                  </Field>
                </>
              )}
            </>
          )}
          <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
            <button className="btn" onClick={close}>{t('Отмена')}</button>
            <button className="btn primary" disabled={!bank || !user.trim() || !pin || !bank.url.trim()} onClick={start}><Icon name="link" />{t('Подключить')}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ fetch
function FetchModal({ link, onClose }: { link: BankLink; onClose: () => void }) {
  const f = useFlow();
  const [pin, setPin] = useState('');
  const close = () => { f.cancel(); onClose(); };
  const start = async () => {
    const id = f.begin();
    const p = pin;
    setPin('');
    const r = await run(gf().fintsFetch(id, link.id, p));
    if (r === undefined) f.reset();
  };
  useEffect(() => { if (f.step?.kind === 'done' && f.step.added) useApp.getState().toast(t('Операции из банка загружены'), 'good'); }, [f.step]);
  return (
    <Modal title={link.bankName} icon={<Icon name="refresh" />} onClose={close}>
      {f.step ? <StepView step={f.step} answer={f.answer} onClose={close} onBack={() => f.reset()} /> : (
        <div>
          <Field label={t('PIN онлайн-банкинга')} hint={t('Логин: {u}. PIN нигде не сохраняется.', { u: link.userId })}>
            <input className="input" type="password" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && pin && start()} />
          </Field>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={close}>{t('Отмена')}</button>
            <button className="btn primary" disabled={!pin} onClick={start}><Icon name="download" />{t('Загрузить операции')}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Shown until the program has a FinTS product registration number: what it is, where to get it, where to enter it. */
function FintsActivate() {
  const [id, setId] = useState('');
  const ok = /^[0-9A-Za-z]{10,40}$/.test(id.trim());
  return (
    <div className="tip info">
      <div className="ic"><Icon name="info" /></div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <b>{t('Прямое подключение к банку пока не активно')}</b>
        <p>{t('FinTS — стандарт немецких банков, через который программы сами забирают операции и остатки из онлайн-банкинга, без скачивания выписок. Банки пускают по FinTS только программы, зарегистрированные в Немецком банковском союзе. Регистрация бесплатная: форма отправляется по e-mail, номер приходит за 10–15 рабочих дней.')}</p>
        <p>{t('Пока номера нет, скачивайте выписки файлом — подходят CSV, CAMT (XML/ZIP), MT940 и PDF.')}</p>
        <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <input className="input sm" style={{ width: 260 }} placeholder={t('Номер регистрации FinTS')} value={id} onChange={(e) => setId(e.target.value)} spellCheck={false} />
          <button className="btn sm primary" disabled={!ok} onClick={() => run(op('updateSettings', { fintsProductId: id.trim() }), t('Онлайн-банк включён'))}><Icon name="check" />{t('Включить')}</button>
          <button className="btn sm ghost" onClick={() => gf().openUrl('https://www.fints.org/de/hersteller/produktregistrierung')}><Icon name="external" />{t('Как получить номер')}</button>
        </div>
      </div>
    </div>
  );
}
