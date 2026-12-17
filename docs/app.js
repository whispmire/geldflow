(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- texts (Russian lives in the HTML) ---------- */
  const T = {
    de: {
      'nav.how': 'So funktioniert’s', 'nav.features': 'Funktionen', 'nav.privacy': 'Datenschutz', 'nav.faq': 'FAQ',
      'cta.short': 'Download', 'cta.download': 'Für Windows herunterladen',
      'hero.kicker': 'Haushaltsbuch für Windows · kostenlos',
      'hero.title': 'Das Geld der Familie – in&nbsp;einem ruhigen Fluss',
      'hero.sub': 'GeldFlow liest Kontoauszüge von Bank und PayPal, sortiert jede Ausgabe automatisch und zeigt, wohin das Geld geht. Ohne Cloud, ohne Werbung, ohne Excel.',
      'hero.secondary': 'Ansehen, wie es funktioniert',
      'hero.meta': 'Windows 10 und 11 · Deutsch, English, Русский · Open Source',
      'flow.kicker': 'So funktioniert’s', 'flow.title': 'Kontoauszug rein – Ordnung raus',
      'flow.sub': 'Das erledigt GeldFlow in Sekunden nach dem Import.',
      'flow.statement': 'Kontoauszug Sparkasse', 'flow.cats': 'Kategorien', 'flow.replay': 'Nochmal',
      'sum.in': 'Einnahmen', 'sum.out': 'Ausgaben', 'sum.left': 'Übrig',
      'cap.1': 'Der Auszug kommt – als Datei oder direkt von der Bank',
      'cap.2': 'Jede Buchung findet ihre Kategorie',
      'cap.3': 'Aus „PayPal“ wird der echte Shop',
      'cap.4': 'Der Monat ist abgerechnet',
      'steps.title': 'Drei Schritte. Den Rest erledigt GeldFlow.',
      'st1.t': 'Auszug laden', 'st1.p': 'Ziehen Sie CSV, PDF, CAMT oder MT940 aus dem Online-Banking hinein – Sparkasse, PayPal und fast jede deutsche Bank.',
      'st1.why': 'Warum: Bank-Passwörter braucht das Programm nicht.',
      'st2.t': 'GeldFlow sortiert', 'st2.p': 'Lebensmittel, Wohnen, Abos, wer von beiden bezahlt hat – nach Regeln, die aus Ihren Korrekturen lernen.',
      'st2.why': 'Warum: einmal korrigiert, danach automatisch.',
      'st3.t': 'Ergebnis ansehen', 'st3.p': 'Monatstabelle, Auswertungen und ein Bericht für jeden Zeitraum – am Bildschirm, als PDF oder Excel.',
      'st3.why': 'Warum: Entscheidungen fallen leichter, wenn man alles sieht.',
      'pp.kicker': 'PayPal ohne Rätsel',
      'pp.title': 'Auf dem Kontoauszug steht „PayPal“. GeldFlow weiß, dass es Laufschuhe waren.',
      'pp.p': 'Laden Sie den PayPal-Auszug – jede Abbuchung auf dem Konto bekommt den echten Shop und die Kategorie. „Später bezahlen“ wird als offene Schuld geführt, bis PayPal abbucht, und Erstattungen finden ihren Kauf von selbst.',
      'fints.soon': 'Bald', 'fints.kicker': 'Online-Banking',
      'fints.title': 'Umsätze direkt von der Bank – ohne Dateien',
      'fints.p': 'Über FinTS, den Standard der deutschen Banken, holt GeldFlow Umsätze und Salden selbst ab: „Aktualisieren“ klicken, per pushTAN bestätigen – fertig. Die PIN geben nur Sie ein, gespeichert wird sie nie. Die Funktion startet nach der Produktregistrierung bei den deutschen Banken.',
      'feat.title': 'Alles, was ein Haushaltsbuch braucht',
      'f1.t': 'Monatstabelle', 'f1.p': 'Für eine Person oder zwei: wer was ausgegeben hat und was übrig bleibt.',
      'f2.t': 'Abos', 'f2.p': 'Alle wiederkehrenden Abbuchungen im Blick – nichts wird vergessen.',
      'f3.t': 'Erstattungen & Schulden', 'f3.p': 'Wer wem was schuldet und welches Geld noch aussteht.',
      'f4.t': 'Budgets & Ziele', 'f4.p': 'Limits pro Kategorie und Sparziele für das, wovon Sie träumen.',
      'f5.t': 'Bericht', 'f5.p': 'Monat, Jahr oder beliebiger Zeitraum – drucken, PDF oder Excel.',
      'f6.t': 'Aktualisiert sich selbst', 'f6.p': 'Neue Versionen installieren sich, während GeldFlow im Tray ruht.',
      'f7.t': 'Drei Sprachen', 'f7.p': 'Deutsch, Englisch und Russisch – jederzeit umschaltbar.',
      'f8.t': 'Datensicherung', 'f8.p': 'Automatisch – auch vor jedem Update.',
      'priv.kicker': 'Datenschutz', 'priv.title': 'Ihr Geld ist Ihre Sache',
      'priv.1': 'Alles bleibt auf Ihrem PC. Keine Cloud, kein Konto.',
      'priv.2': 'Die Datenbank lässt sich mit einem Passwort verschlüsseln – AES-256.',
      'priv.3': 'Keine Werbung, kein Tracking. Ins Internet geht das Programm nur für Updates (und zu Ihrer Bank, wenn Sie Online-Banking einschalten).',
      'priv.4': 'Offener Quellcode: Jeder kann nachsehen, was drin ist.',
      'fam.title': 'Für Familien gemacht',
      'fam.p': 'Für eine Person oder ein Paar. GeldFlow zeigt, wer was beigetragen und ausgegeben hat – und macht aus dem Abend keine Buchhaltung.',
      'faq.title': 'Häufige Fragen',
      'q1': 'Ist das kostenlos?', 'a1': 'Ja. GeldFlow ist kostenlos und Open Source (MIT-Lizenz).',
      'q2': 'Welche Banken werden unterstützt?', 'a2': 'Sparkasse, Volksbank und Raiffeisenbank, DKB, ING, N26, comdirect, Commerzbank, Deutsche Bank, Postbank, Revolut, PayPal – und fast jede Bank, die CSV, CAMT oder MT940 exportiert.',
      'q3': 'Muss ich mein Bank-Passwort eingeben?', 'a3': 'Nein. Sie laden Kontoauszüge als Datei. Beim kommenden Online-Banking wird die PIN nur für die Abfrage eingegeben und nirgends gespeichert.',
      'q4': 'Wo liegen meine Daten?', 'a4': 'Nur auf Ihrem PC, im Ordner Ihres Windows-Benutzers. Sicherungen liegen im Ordner GeldFlow\\Backups in Ihrem Profil.',
      'q5': 'Wie bekomme ich Updates?', 'a5': 'Gar nicht selbst – GeldFlow aktualisiert sich automatisch. Den Installer laden Sie nur einmal.',
      'q6': 'Brauche ich Administratorrechte?', 'a6': 'Nein, GeldFlow wird für den aktuellen Benutzer installiert.',
      'q7': 'Windows warnt bei der Installation – ist das normal?', 'a7': 'Ja. Der Installer hat noch keine kostenpflichtige Signatur, daher kann Windows „Der Computer wurde durch Windows geschützt“ anzeigen. Klicken Sie auf „Weitere Informationen“ und dann „Trotzdem ausführen“.',
      'final.title': 'GeldFlow heute ausprobieren', 'final.p': 'Kostenlos. In einer Minute installiert, danach aktualisiert es sich selbst.',
      'foot.src': 'Quellcode auf GitHub', 'foot.lic': 'MIT-Lizenz', 'foot.nocookie': 'Diese Seite nutzt keine Cookies und kein Tracking',
      'foot.tm': 'Sparkasse und PayPal sind Marken ihrer Inhaber. GeldFlow ist mit ihnen nicht verbunden.',
      'flow.hint': 'Zeigen Sie auf eine Kategorie – ihre Buchungen leuchten auf.',
      'rep.kicker': 'Bericht', 'rep.title': 'Der Monat auf einen Blick',
      'rep.sub': 'Zeigen Sie auf ein Segment oder wählen Sie einen Monat – so zeigt GeldFlow, wohin das Geld ging.',
      'rep.note': 'Beispiel mit erfundenen Zahlen.',
      'cmp.bank': 'So sieht es die Bank', 'cmp.gf': 'So sieht es GeldFlow', 'cmp.hint': 'Ziehen Sie den Trenner ↔',
      'cmp.aria': 'Bank und GeldFlow vergleichen',
    },
    en: {
      'nav.how': 'How it works', 'nav.features': 'Features', 'nav.privacy': 'Privacy', 'nav.faq': 'FAQ',
      'cta.short': 'Download', 'cta.download': 'Download for Windows',
      'hero.kicker': 'Family budget for Windows · free',
      'hero.title': 'Your family’s money, in&nbsp;one calm flow',
      'hero.sub': 'GeldFlow reads your bank and PayPal statements, sorts every expense on its own and shows where the money goes. No cloud, no ads, no spreadsheets.',
      'hero.secondary': 'See how it works',
      'hero.meta': 'Windows 10 and 11 · English, Deutsch, Русский · open source',
      'flow.kicker': 'How it works', 'flow.title': 'Statement in, order out',
      'flow.sub': 'What GeldFlow does in seconds after an import.',
      'flow.statement': 'Sparkasse statement', 'flow.cats': 'Categories', 'flow.replay': 'Replay',
      'sum.in': 'Income', 'sum.out': 'Spent', 'sum.left': 'Left',
      'cap.1': 'The statement arrives – as a file or straight from the bank',
      'cap.2': 'Every line finds its category',
      'cap.3': '“PayPal” turns into the real shop',
      'cap.4': 'The month is summed up',
      'steps.title': 'Three steps. GeldFlow does the rest.',
      'st1.t': 'Load a statement', 'st1.p': 'Drop in a CSV, PDF, CAMT or MT940 file from online banking – Sparkasse, PayPal and almost any German bank work.',
      'st1.why': 'Why: the app never needs your bank password.',
      'st2.t': 'GeldFlow sorts', 'st2.p': 'Groceries, housing, subscriptions, which partner paid – by rules that learn from your corrections.',
      'st2.why': 'Why: fix it once, it stays fixed.',
      'st3.t': 'See the result', 'st3.p': 'A month table, analytics and a report for any period – on screen, as PDF or Excel.',
      'st3.why': 'Why: decisions are easier when you can see everything.',
      'pp.kicker': 'PayPal, no mystery',
      'pp.title': 'The bank says “PayPal”. GeldFlow knows it was running shoes.',
      'pp.p': 'Load your PayPal statement and every bank debit gets the real shop and category. “Pay later” purchases are tracked as a debt until PayPal collects, and refunds find their original purchase on their own.',
      'fints.soon': 'Soon', 'fints.kicker': 'Online banking',
      'fints.title': 'Transactions straight from the bank – no files',
      'fints.p': 'Using FinTS, the German banking standard, GeldFlow fetches transactions and balances itself: click “Update”, confirm with pushTAN, done. Only you type the PIN, and it is never stored. The feature switches on once the app is registered with the German banks.',
      'feat.title': 'Everything a family budget needs',
      'f1.t': 'Month table', 'f1.p': 'For one or for two: who spent what and what’s left.',
      'f2.t': 'Subscriptions', 'f2.p': 'Every recurring debit in view – nothing slips through.',
      'f3.t': 'Refunds & debts', 'f3.p': 'Who owes whom and which money is still on its way back.',
      'f4.t': 'Budgets & goals', 'f4.p': 'Limits per category and savings goals for what you dream of.',
      'f5.t': 'Report', 'f5.p': 'Month, year or any period – print, PDF or Excel.',
      'f6.t': 'Updates itself', 'f6.p': 'New versions install themselves while GeldFlow rests in the tray.',
      'f7.t': 'Three languages', 'f7.p': 'English, German and Russian – switch any time.',
      'f8.t': 'Backups', 'f8.p': 'Automatic – including before every update.',
      'priv.kicker': 'Privacy', 'priv.title': 'Your money is your business',
      'priv.1': 'Everything stays on your PC. No cloud, no account.',
      'priv.2': 'Lock the database with a password – AES-256 encryption.',
      'priv.3': 'No ads, no tracking. The app only goes online for updates (and to your bank, if you turn on online banking).',
      'priv.4': 'Open source: anyone can check what’s inside.',
      'fam.title': 'Made for families',
      'fam.p': 'For one person or a couple. GeldFlow shows who put in and spent what – and doesn’t turn your evening into bookkeeping.',
      'faq.title': 'Questions',
      'q1': 'Is it free?', 'a1': 'Yes. GeldFlow is free and open source (MIT license).',
      'q2': 'Which banks are supported?', 'a2': 'Sparkasse, Volksbank and Raiffeisenbank, DKB, ING, N26, comdirect, Commerzbank, Deutsche Bank, Postbank, Revolut, PayPal – and almost any bank that exports CSV, CAMT or MT940.',
      'q3': 'Do I have to enter my bank password?', 'a3': 'No. You load statements as files. With the upcoming online banking, the PIN is typed only for the request and is never stored.',
      'q4': 'Where is my data stored?', 'a4': 'Only on your PC, in your Windows user folder. Backups go to the GeldFlow\\Backups folder in your profile.',
      'q5': 'How do I update?', 'a5': 'You don’t – GeldFlow updates itself. You download the installer only once.',
      'q6': 'Do I need admin rights?', 'a6': 'No, GeldFlow installs for the current user.',
      'q7': 'Windows shows a warning during setup – is that normal?', 'a7': 'Yes. The installer isn’t code-signed yet, so Windows may show “Windows protected your PC”. Click “More info”, then “Run anyway”.',
      'final.title': 'Try GeldFlow today', 'final.p': 'Free. Installs in a minute, then keeps itself up to date.',
      'foot.src': 'Source on GitHub', 'foot.lic': 'MIT license', 'foot.nocookie': 'This site uses no cookies or tracking',
      'foot.tm': 'Sparkasse and PayPal are trademarks of their owners. GeldFlow is not affiliated with them.',
      'flow.hint': 'Point at a category to light up its transactions.',
      'rep.kicker': 'Report', 'rep.title': 'Your month at a glance',
      'rep.sub': 'Point at a segment or pick a month – this is how GeldFlow shows where the money went.',
      'rep.note': 'Example with made-up numbers.',
      'cmp.bank': 'What the bank shows', 'cmp.gf': 'What GeldFlow shows', 'cmp.hint': 'Drag the divider ↔',
      'cmp.aria': 'Compare bank and GeldFlow',
    },
  };
  const X = {
    ru: { title: 'GeldFlow — семейный бюджет для Windows', ver: 'версия', loc: 'ru-RU',
      cats: { income: 'Доход', food: 'Продукты', home: 'Дом и счета', car: 'Транспорт', subs: 'Подписки', shop: 'Покупки', fun: 'Досуг' },
      unk: 'Без категории', total: 'Потрачено', ofInc: (p) => p + ' дохода', ofSpent: (p) => p + ' расходов месяца',
      n: (k) => { const a = k % 10, b = k % 100; return k + ' ' + (a === 1 && b !== 11 ? 'операция' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'операции' : 'операций'); } },
    de: { title: 'GeldFlow – Haushaltsbuch für Windows', ver: 'Version', loc: 'de-DE',
      cats: { income: 'Einnahmen', food: 'Lebensmittel', home: 'Wohnen', car: 'Mobilität', subs: 'Abos', shop: 'Einkäufe', fun: 'Freizeit' },
      unk: 'Ohne Kategorie', total: 'Ausgegeben', ofInc: (p) => p + ' des Einkommens', ofSpent: (p) => p + ' der Monatsausgaben',
      n: (k) => k + (k === 1 ? ' Buchung' : ' Buchungen') },
    en: { title: 'GeldFlow – family budget for Windows', ver: 'version', loc: 'en-IE',
      cats: { income: 'Income', food: 'Groceries', home: 'Home & bills', car: 'Transport', subs: 'Subscriptions', shop: 'Shopping', fun: 'Leisure' },
      unk: 'Uncategorised', total: 'Spent', ofInc: (p) => p + ' of income', ofSpent: (p) => p + ' of the month’s spending',
      n: (k) => k + (k === 1 ? ' transaction' : ' transactions') },
  };

  T.ru = {};
  $$('[data-i]').forEach((el) => { T.ru[el.dataset.i] = el.innerHTML; });
  $$('[data-ia]').forEach((el) => { T.ru[el.dataset.ia] = el.getAttribute('aria-label'); });
  const onLang = [];
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  let lang = 'ru';
  const money = (v) => new Intl.NumberFormat(X[lang].loc, { style: 'currency', currency: 'EUR' }).format(v);

  function setLang(l) {
    lang = T[l] ? l : 'ru';
    document.documentElement.lang = lang;
    document.title = X[lang].title;
    $$('[data-i]').forEach((el) => { const v = T[lang][el.dataset.i]; if (v != null) el.innerHTML = v; });
    $$('[data-ia]').forEach((el) => { const v = T[lang][el.dataset.ia]; if (v != null) el.setAttribute('aria-label', v); });
    $$('[data-money]').forEach((el) => {
      el.textContent = new Intl.NumberFormat(X[lang].loc, { style: 'currency', currency: 'EUR', signDisplay: el.hasAttribute('data-sign') ? 'exceptZero' : 'auto' }).format(+el.dataset.money);
    });
    onLang.forEach((f) => f());
    $$('.lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    try { localStorage.setItem('gf-lang', lang); } catch (e) { /* private mode */ }
    renderVersion();
    if (flowReady) restart();
  }

  /* ---------- download link: latest installer from GitHub ---------- */
  let version = '';
  function renderVersion() { $$('[data-ver]').forEach((el) => { el.textContent = version ? X[lang].ver + ' ' + version : ''; }); }
  fetch('https://api.github.com/repos/whispmire/geldflow/releases/latest', { headers: { Accept: 'application/vnd.github+json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((rel) => {
      if (!rel) return;
      const exe = (rel.assets || []).find((a) => /\.exe$/i.test(a.name));
      if (exe) $$('[data-dl]').forEach((a) => { a.href = exe.browser_download_url; });
      version = String(rel.tag_name || '').replace(/^v/, '');
      renderVersion();
    })
    .catch(() => {});

  /* ---------- the flow animation ---------- */
  const ICON = {
    income: 'M12 4v10M7 9l5 5 5-5M5 20h14', food: 'M5 10h14l-1.6 9H6.6zM9 10l3-5 3 5', home: 'M4 11l8-7 8 7M6 10v10h12V10',
    car: 'M5 16h14v-4l-2-5H7l-2 5zM5 12h14M7.5 16v2M16.5 16v2', subs: 'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4',
    shop: 'M6 8h12l-1 12H7zM9 8a3 3 0 0 1 6 0',
  };
  const COLOR = { income: '#3aa776', food: '#b869e6', home: '#6a1d96', car: '#7c8cf0', subs: '#f2a65a', shop: '#e07ab8', fun: '#45b7c4' };
  const CATS = ['income', 'home', 'food', 'shop', 'car', 'subs'];
  const ROWS = [
    { d: '01.03.', n: 'Lohn / Gehalt', a: 2850, c: 'income' },
    { d: '02.03.', n: 'Supermarkt', a: -54.2, c: 'food' },
    { d: '03.03.', n: 'Miete Wohnung', a: -890, c: 'home' },
    { d: '05.03.', n: 'PayPal Europe S.à r.l.', a: -79.9, c: 'shop', pp: 'Sportshop · Laufschuhe' },
    { d: '06.03.', n: 'Tankstelle', a: -61.4, c: 'car' },
    { d: '08.03.', n: 'Stadtwerke Strom', a: -86, c: 'home' },
    { d: '09.03.', n: 'Streaming-Abo', a: -12.99, c: 'subs' },
    { d: '11.03.', n: 'Bäckerei am Markt', a: -8.6, c: 'food' },
  ];
  const INCOME = ROWS.filter((r) => r.a > 0).reduce((s, r) => s + r.a, 0);
  const SPENT = -ROWS.filter((r) => r.a < 0).reduce((s, r) => s + r.a, 0);
  const MAX = Math.max(...CATS.map((c) => ROWS.filter((r) => r.c === c).reduce((s, r) => s + Math.abs(r.a), 0)));

  const stage = $('#stage');
  const rowsEl = $('#rows');
  const binsEl = $('#bins');
  const caps = $$('#caps li');
  let flowReady = false, runId = 0, visible = false, running = false, hold = false;
  const state = {};

  const esc = (s) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function build() {
    rowsEl.innerHTML = ROWS.map((r, i) => `<li class="row" data-k="${i}" data-c="${r.c}"><span class="d">${r.d}</span><span class="n"><s>${r.pp ? esc(r.n) : ''}</s><b>${esc(r.n)}</b></span><span class="a ${r.a > 0 ? 'pos' : ''}">${money(r.a)}</span><span class="tag" style="background:${COLOR[r.c]}55">${X[lang].cats[r.c]}</span></li>`).join('');
    binsEl.innerHTML = CATS.map((c) => `<li class="bin" data-c="${c}" tabindex="0" style="--c:${COLOR[c]}"><span class="ic"><svg viewBox="0 0 24 24"><path d="${ICON[c]}"/></svg></span><span class="lbl"><b>${X[lang].cats[c]}</b><small>${X[lang].n(0)}</small></span><span class="sum">${money(0)}</span><span class="meter"><i></i></span></li>`).join('');
    CATS.forEach((c) => { state[c] = { n: 0, s: 0 }; });
    $('#summary').classList.remove('on');
    $('#barOut').style.width = '0';
    ['sIn', 'sOut', 'sLeft'].forEach((id) => { $('#' + id).textContent = money(0); });
    caps.forEach((li) => li.classList.remove('on'));
    $$('.chip', stage).forEach((ch) => ch.remove());
  }

  function bump(c, amount) {
    const st = state[c]; st.n += 1; st.s += Math.abs(amount);
    const bin = $(`.bin[data-c="${c}"]`, binsEl);
    $('small', bin).textContent = X[lang].n(st.n);
    $('.sum', bin).textContent = money(st.s);
    $('.meter i', bin).style.width = Math.round((st.s / MAX) * 100) + '%';
    bin.classList.add('pulse');
    setTimeout(() => bin.classList.remove('pulse'), 420);
  }

  function revealPaypal(row, r) {
    $('b', row).textContent = r.pp;
    row.classList.add('reveal-pp');
    for (let i = 0; i < 7; i++) {
      const s = document.createElement('i');
      s.className = 'spark';
      s.style.setProperty('--sx', (Math.cos(i) * 40).toFixed(0) + 'px');
      s.style.setProperty('--sy', (Math.sin(i * 1.7) * 26).toFixed(0) + 'px');
      s.style.animationDelay = i * 60 + 'ms';
      s.style.left = 70 + i * 16 + 'px';
      row.appendChild(s);
      setTimeout(() => s.remove(), 1400);
    }
  }

  async function fly(i, id) {
    const r = ROWS[i];
    const row = $(`.row[data-k="${i}"]`, rowsEl);
    const bin = $(`.bin[data-c="${r.c}"]`, binsEl);
    row.classList.add('active');
    await sleep(180);
    if (id !== runId) return;
    const sr = stage.getBoundingClientRect(), rr = row.getBoundingClientRect(), br = bin.getBoundingClientRect();
    const chip = document.createElement('div');
    chip.className = 'chip';
    chip.innerHTML = `<span>${esc(r.pp || r.n)}</span><span>${money(r.a)}</span>`;
    chip.style.left = rr.left - sr.left + 'px';
    chip.style.top = rr.top - sr.top + 'px';
    chip.style.width = rr.width + 'px';
    stage.appendChild(chip);
    const dx = br.left + br.width / 2 - (rr.left + rr.width / 2);
    const dy = br.top + br.height / 2 - (rr.top + rr.height / 2);
    const lift = Math.abs(dy) < 40 ? -46 : -18;
    const anim = chip.animate([
      { transform: 'translate(0,0) scale(.96)', opacity: 0 },
      { transform: 'translate(0,0) scale(1.03)', opacity: 1, offset: 0.14 },
      { transform: `translate(${dx * 0.55}px,${dy * 0.55 + lift}px) scale(.82)`, opacity: 1, offset: 0.62 },
      { transform: `translate(${dx}px,${dy}px) scale(.42)`, opacity: 0 },
    ], { duration: 720, easing: 'cubic-bezier(.55,0,.25,1)' });
    await anim.finished.catch(() => {});
    chip.remove();
    if (id !== runId) return;
    bump(r.c, r.a);
    row.classList.remove('active');
    row.classList.add('done');
  }

  function countUp(el, to, ms) {
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      el.textContent = money(to * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function cap(n) { caps.forEach((li, i) => li.classList.toggle('on', i < n)); }

  async function play() {
    const id = ++runId; running = true;
    build();
    cap(1);
    const rowEls = $$('.row', rowsEl);
    for (const el of rowEls) { el.classList.add('in'); await sleep(80); if (id !== runId) return; }
    await sleep(500); if (id !== runId) return;
    cap(2);
    for (let i = 0; i < ROWS.length; i++) {
      if (ROWS[i].pp) continue;
      await fly(i, id); if (id !== runId) return;
      await sleep(60);
    }
    cap(3);
    const k = ROWS.findIndex((r) => r.pp);
    const ppRow = $(`.row[data-k="${k}"]`, rowsEl);
    ppRow.classList.add('active');
    await sleep(350); if (id !== runId) return;
    revealPaypal(ppRow, ROWS[k]);
    await sleep(1100); if (id !== runId) return;
    await fly(k, id); if (id !== runId) return;
    cap(4);
    await sleep(250);
    $('#summary').classList.add('on');
    countUp($('#sIn'), INCOME, 1200);
    countUp($('#sOut'), SPENT, 1200);
    countUp($('#sLeft'), INCOME - SPENT, 1400);
    $('#barOut').style.width = Math.round((SPENT / INCOME) * 100) + '%';
    await sleep(5200);
    while (hold && id === runId) await sleep(300);
    running = false;
    if (id === runId && visible) play();
  }

  function finalState() {
    runId++; running = false;
    build();
    $$('.row', rowsEl).forEach((el) => el.classList.add('in', 'done'));
    ROWS.forEach((r, i) => {
      if (r.pp) { const row = $(`.row[data-k="${i}"]`, rowsEl); $('b', row).textContent = r.pp; row.classList.add('reveal-pp'); }
      bump(r.c, r.a);
    });
    $$('.bin', binsEl).forEach((b) => b.classList.remove('pulse'));
    $('#summary').classList.add('on');
    $('#sIn').textContent = money(INCOME); $('#sOut').textContent = money(SPENT); $('#sLeft').textContent = money(INCOME - SPENT);
    $('#barOut').style.width = Math.round((SPENT / INCOME) * 100) + '%';
    cap(4);
  }

  function restart() { runId++; running = false; if (reduced) finalState(); else if (visible) play(); else build(); }

  /* ---------- flow: point at a category ---------- */
  function hl(c) {
    $$('.row', rowsEl).forEach((r) => { const on = !c || r.dataset.c === c; r.classList.toggle('dim', !on); r.classList.toggle('hl', !!c && on); });
    $$('.bin', binsEl).forEach((b) => { b.classList.toggle('sel', b.dataset.c === c); b.classList.toggle('dim', !!c && b.dataset.c !== c); });
  }
  binsEl.addEventListener('pointerover', (e) => { const b = e.target.closest('.bin'); if (b) hl(b.dataset.c); });
  binsEl.addEventListener('focusin', (e) => { const b = e.target.closest('.bin'); if (b) { hold = true; hl(b.dataset.c); } });
  binsEl.addEventListener('focusout', () => { hold = false; hl(null); });
  rowsEl.addEventListener('pointerover', (e) => { const r = e.target.closest('.row'); if (r) hl(r.dataset.c); });
  stage.addEventListener('pointerenter', () => { hold = true; });
  stage.addEventListener('pointerleave', () => { hold = false; hl(null); });

  /* ---------- hero: silk ribbons that follow the cursor ---------- */
  function silk() {
    const cv = $('.silk'); if (!cv || !cv.getContext) return;
    const ctx = cv.getContext('2d'), hero = cv.parentElement;
    let W = 0, H = 0, run = false;
    const t0 = performance.now();
    const m = { x: 0.6, y: 0.6, tx: 0.6, ty: 0.6, s: 0, ts: 0 };
    const R = [
      { y: 1.06, a: 0.07, f: 0.7, sp: 0.15, ph: 1, w: 0.22, c: ['#501171', '#c478f1'], al: 0.10 },
      { y: 0.97, a: 0.05, f: 1.1, sp: 0.22, ph: 0, w: 0.16, c: ['#541575', '#b869e6'], al: 0.16 },
      { y: 1.02, a: 0.06, f: 0.9, sp: 0.18, ph: 2, w: 0.12, c: ['#7922a3', '#dab0ff'], al: 0.15 },
      { y: 0.9, a: 0.04, f: 1.4, sp: 0.27, ph: 4, w: 0.08, c: ['#aa62df', '#f0d9ff'], al: 0.2 },
      { y: 0.84, a: 0.03, f: 1.8, sp: 0.31, ph: 3, w: 0.045, c: ['#b869e6', '#ffffff'], al: 0.28 },
    ];
    function size() {
      const dpr = Math.min(2, devicePixelRatio || 1);
      W = hero.clientWidth; H = hero.clientHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function draw(t) {
      m.x += (m.tx - m.x) * 0.06; m.y += (m.ty - m.y) * 0.06; m.s += (m.ts - m.s) * 0.04;
      ctx.clearRect(0, 0, W, H);
      const step = Math.max(12, W / 100), slope = W < 700 ? 0.35 : 0.62;
      for (const r of R) {
        const top = [], bot = [];
        for (let x = -step; x <= W + step; x += step) {
          const u = x / W;
          let y = H * (r.y - slope * u) + Math.sin(u * r.f * 6.283 + t * r.sp + r.ph) * r.a * H + Math.sin(u * r.f * 4.1 - t * r.sp * 0.7 + r.ph * 1.3) * r.a * 0.5 * H;
          const dx = u - m.x, g = Math.exp(-(dx * dx) / 0.034);
          y += (m.y * H - y) * 0.3 * g * m.s;
          const th = r.w * H * (0.16 + 0.84 * Math.abs(Math.cos(u * 3.2 + t * 0.35 + r.ph)));
          top.push(x, y - th / 2); bot.push(x, y + th / 2);
        }
        const grad = ctx.createLinearGradient(0, H, W, 0);
        grad.addColorStop(0, r.c[0]); grad.addColorStop(1, r.c[1]);
        ctx.globalAlpha = r.al; ctx.fillStyle = grad; ctx.beginPath();
        ctx.moveTo(top[0], top[1]);
        for (let i = 2; i < top.length; i += 2) ctx.lineTo(top[i], top[i + 1]);
        for (let i = bot.length - 2; i >= 0; i -= 2) ctx.lineTo(bot[i], bot[i + 1]);
        ctx.closePath(); ctx.fill();
        ctx.globalAlpha = Math.min(1, r.al * 2.2); ctx.strokeStyle = r.c[1]; ctx.lineWidth = 1; ctx.beginPath();
        ctx.moveTo(top[0], top[1]);
        for (let i = 2; i < top.length; i += 2) ctx.lineTo(top[i], top[i + 1]);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    function loop(now) { draw((now - t0) / 1000); if (run) requestAnimationFrame(loop); }
    function go(on) { if (reduced) return; if (on && !run) { run = true; requestAnimationFrame(loop); } else if (!on) run = false; }
    size();
    new ResizeObserver(() => { size(); if (!run) draw(8); }).observe(hero);
    draw(8);
    let inView = true;
    new IntersectionObserver((es) => { inView = es[0].isIntersecting; go(inView && !document.hidden); }).observe(hero);
    document.addEventListener('visibilitychange', () => go(inView && !document.hidden));
    hero.addEventListener('pointermove', (e) => { const b = hero.getBoundingClientRect(); m.tx = (e.clientX - b.left) / W; m.ty = (e.clientY - b.top) / H; m.ts = 1; });
    hero.addEventListener('pointerleave', () => { m.ts = 0; });
  }

  /* ---------- hero title: words rise one by one ---------- */
  function splitTitle() {
    const h = $('.hero h1'); if (!h) return;
    const words = h.textContent.trim().split(/ +/);
    h.innerHTML = words.map((w, i) => `<span class="w${i === words.length - 1 ? ' g' : ''}" style="--i:${i}">${esc(w)}</span>`).join(' ');
  }

  /* ---------- cards: cursor light, gentle tilt ---------- */
  function cardsAndButtons() {
    if (!fine || reduced) return;
    $$('.step, .feat, .rep-card, .final-in').forEach((el) => {
      el.classList.add('spot-fx');
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        el.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
        el.style.setProperty('--my', (y * 100).toFixed(1) + '%');
      });
    });
  }

  /* ---------- feature icons draw themselves ---------- */
  $$('.feat svg').forEach((svg) => { $$('path, circle', svg).forEach((p) => p.setAttribute('pathLength', '1')); svg.classList.add('draw'); });

  /* ---------- report: donut by category, months to switch ---------- */
  const RC = ['home', 'food', 'shop', 'car', 'subs', 'fun'];
  const REP = [
    { m: 0, inc: 2850, s: { home: 976, food: 412, shop: 188, car: 142, subs: 38, fun: 96 } },
    { m: 1, inc: 2850, s: { home: 976, food: 378, shop: 64, car: 131, subs: 38, fun: 210 } },
    { m: 2, inc: 3120, s: { home: 976, food: 436, shop: 245, car: 158, subs: 51, fun: 74 } },
  ];
  const CIRC = 2 * Math.PI * 80;
  let repM = 2, repSel = null, repShown = reduced;
  const pct = (v) => new Intl.NumberFormat(X[lang].loc, { style: 'percent', maximumFractionDigits: 0 }).format(v);
  const total = (d) => RC.reduce((s, c) => s + d.s[c], 0);

  function repBuild() {
    const svg = $('#donut'); if (!svg) return false;
    svg.innerHTML = '<g transform="rotate(-90 100 100)"><circle class="track" cx="100" cy="100" r="80"/>' +
      RC.map((c) => `<circle class="seg" data-c="${c}" cx="100" cy="100" r="80" style="stroke:${COLOR[c]};stroke-dasharray:0 ${CIRC}"/>`).join('') + '</g>';
    svg.addEventListener('pointerover', (e) => { const s = e.target.closest('.seg'); if (s) repPick(s.dataset.c); });
    svg.addEventListener('pointerleave', () => repPick(null));
    const lg = $('#legend');
    lg.addEventListener('pointerover', (e) => { const b = e.target.closest('button'); if (b) repPick(b.dataset.c); });
    lg.addEventListener('focusin', (e) => { const b = e.target.closest('button'); if (b) repPick(b.dataset.c); });
    lg.addEventListener('pointerleave', () => repPick(null));
    lg.addEventListener('focusout', () => repPick(null));
    $('#repTabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { repM = +b.dataset.m; repRender(); } });
    new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { o.disconnect(); repShown = true; repArcs(); } }, { threshold: 0.3 }).observe($('#rep'));
    onLang.push(repRender);
    repRender();
    return true;
  }
  function repArcs() {
    const d = REP[repM], tot = total(d); let acc = 0;
    RC.forEach((c) => {
      const seg = $(`.seg[data-c="${c}"]`), len = repShown ? (d.s[c] / tot) * CIRC : 0;
      seg.style.strokeDasharray = `${Math.max(0, len - 2.4).toFixed(2)} ${CIRC.toFixed(2)}`;
      seg.style.strokeDashoffset = (-acc).toFixed(2);
      acc += len;
    });
  }
  function repCenter() {
    const d = REP[repM], tot = total(d);
    if (repSel) {
      $('#dcLabel').textContent = X[lang].cats[repSel];
      $('#dcValue').textContent = money(d.s[repSel]);
      $('#dcSub').textContent = X[lang].ofSpent(pct(d.s[repSel] / tot));
    } else {
      $('#dcLabel').textContent = X[lang].total;
      $('#dcValue').textContent = money(tot);
      $('#dcSub').textContent = X[lang].ofInc(pct(tot / d.inc));
    }
  }
  function repPick(c) {
    repSel = c;
    $$('.seg').forEach((s) => { s.classList.toggle('on', s.dataset.c === c); s.classList.toggle('off', !!c && s.dataset.c !== c); });
    $$('#legend button').forEach((b) => { b.classList.toggle('on', b.dataset.c === c); b.classList.toggle('off', !!c && b.dataset.c !== c); });
    repCenter();
  }
  function repRender() {
    const fmt = new Intl.DateTimeFormat(X[lang].loc, { month: 'long' });
    $('#repTabs').innerHTML = REP.map((r, i) => {
      const n = fmt.format(new Date(2026, r.m, 15));
      return `<button type="button" role="tab" aria-selected="${i === repM}" data-m="${i}">${n[0].toUpperCase() + n.slice(1)}</button>`;
    }).join('');
    const d = REP[repM], prev = REP[repM - 1], tot = total(d);
    $('#legend').innerHTML = RC.map((c) => {
      const v = d.s[c], ch = prev ? (v - prev.s[c]) / prev.s[c] : 0;
      const dl = !prev || Math.abs(ch) < 0.005 ? '<i class="dl">—</i>' : `<i class="dl ${ch > 0 ? 'up' : 'down'}">${ch > 0 ? '▲' : '▼'} ${pct(Math.abs(ch))}</i>`;
      return `<li><button type="button" data-c="${c}" style="--c:${COLOR[c]}"><span class="dot"></span><span class="nm">${X[lang].cats[c]}</span><span class="vl">${money(v)}</span>${dl}</button></li>`;
    }).join('');
    $('#kIn').textContent = money(d.inc); $('#kOut').textContent = money(tot); $('#kLeft').textContent = money(d.inc - tot);
    repArcs(); repPick(repSel);
  }

  /* ---------- PayPal: bank view vs GeldFlow view ---------- */
  const CMP = [
    { d: '05.03.', a: -79.9, shop: 'Sportshop', item: 'Laufschuhe', c: 'shop', ref: '4471' },
    { d: '12.03.', a: -23.5, shop: 'Lieferdienst', item: 'Pizza Margherita ×2', c: 'fun', ref: '8820' },
    { d: '18.03.', a: -10.99, shop: 'Musik-Abo', item: 'Premium · Monat', c: 'subs', ref: '1093' },
  ];
  function cmpRender() {
    $('#cmpBank').innerHTML = CMP.map((r) => `<li><span class="d">${r.d}</span><span class="n"><b>PayPal Europe S.à r.l.</b><small>Lastschrift · PP.${r.ref}.PP</small></span><span class="a">${money(r.a)}</span><span class="t q">${X[lang].unk}</span></li>`).join('');
    $('#cmpGf').innerHTML = CMP.map((r) => `<li><span class="d">${r.d}</span><span class="n"><b>${esc(r.shop)}</b><small>${esc(r.item)}</small></span><span class="a">${money(r.a)}</span><span class="t" style="--c:${COLOR[r.c]}">${X[lang].cats[r.c]}</span></li>`).join('');
  }
  function cmpInit() {
    const box = $('#cmp'); if (!box) return;
    const rg = $('#cmpRange');
    let touched = false;
    const set = (v) => box.style.setProperty('--p', v + '%');
    rg.addEventListener('input', () => { touched = true; set(rg.value); });
    set(rg.value);
    onLang.push(cmpRender); cmpRender();
    if (reduced) return;
    new IntersectionObserver((es, o) => {
      if (!es[0].isIntersecting) return;
      o.disconnect();
      const k = [[0, 50], [0.3, 92], [0.75, 4], [1, 8]], t0 = performance.now();
      (function step(now) {
        if (touched) return;
        const u = Math.min(1, (now - t0) / 3200);
        let i = 0; while (i < k.length - 2 && u > k[i + 1][0]) i++;
        const a = k[i], b = k[i + 1], q = (u - a[0]) / (b[0] - a[0]);
        const e = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2;
        const v = a[1] + (b[1] - a[1]) * e;
        rg.value = v; set(v);
        if (u < 1) requestAnimationFrame(step);
      })(t0);
    }, { threshold: 0.6 }).observe(box);
  }

  /* ---------- boot ---------- */
  let saved = null;
  try { saved = localStorage.getItem('gf-lang'); } catch (e) { /* private mode */ }
  const nav = (navigator.language || 'ru').slice(0, 2).toLowerCase();
  onLang.push(splitTitle);
  cmpInit();
  repBuild();
  setLang(saved || (nav === 'de' ? 'de' : nav === 'ru' || nav === 'uk' ? 'ru' : 'en'));
  $$('.lang button').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.lang === lang) return;
    if (document.startViewTransition && !reduced) document.startViewTransition(() => setLang(b.dataset.lang));
    else setLang(b.dataset.lang);
  }));
  silk();
  cardsAndButtons();

  flowReady = true;
  if (reduced) finalState(); else build();
  new IntersectionObserver((es) => {
    es.forEach((e) => {
      visible = e.isIntersecting;
      if (visible && !running && !reduced) play();
    });
  }, { threshold: 0.35 }).observe(stage);
  $('#replay').addEventListener('click', () => { if (reduced) finalState(); else play(); });

  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('seen'); io.unobserve(e.target); } }), { threshold: 0, rootMargin: '0px 0px -6% 0px' });
  $$('.reveal').forEach((el) => {
    const sib = [...el.parentElement.children].filter((c) => c.classList.contains('reveal'));
    if (sib.length > 1) el.style.setProperty('--rd', Math.min(sib.indexOf(el), 5) * 110 + 'ms');
    io.observe(el);
  });

  /* ---------- seamless page: shared sky colour, sections drift in and out ---------- */
  (function seamless() {
    const root = document.documentElement;
    root.classList.add('flowing');
    const sky = $('.sky'), secs = [...$$('main > section')];
    const darkOnes = [$('.flow')].filter(Boolean);
    // white → lavender → plum → night, so the middle of the change never turns grey
    const STOPS = [[0, [255, 255, 255]], [0.35, [238, 226, 248]], [0.72, [72, 30, 98]], [1, [23, 7, 34]]];
    const tint = (d) => { let i = 1; while (i < STOPS.length - 1 && d > STOPS[i][0]) i++; const [a0, c0] = STOPS[i - 1], [a1, c1] = STOPS[i], k = (d - a0) / (a1 - a0); return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * k)).join(',')})`; };
    const ss = (a, b, v) => { v = Math.min(1, Math.max(0, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
    let queued = false;
    function frame() {
      queued = false;
      const vh = innerHeight;
      // how dark the sky is: a dark section takes over as it fills the screen, gives back as it leaves
      let d = 0;
      for (const el of darkOnes) {
        const r = el.getBoundingClientRect();
        const enter = 1 - ss(vh * 0.25, vh * 0.7, r.top);
        const leave = ss(vh * 0.45, vh * 0.85, r.bottom);
        d = Math.max(d, Math.min(enter, leave));
      }
      sky.style.setProperty('--sky', tint(d));
      if (reduced) return;
      for (const el of secs) {
        const r = el.getBoundingClientRect();
        if (r.bottom < -50 || r.top > vh + 50) continue;
        const inK = 1 - ss(vh * 0.62, vh * 0.98, r.top);        // rising in from below
        const outK = ss(vh * 0.02, vh * 0.4, r.bottom);           // drifting away above
        const k = Math.min(inK, outK);
        el.style.setProperty('--o', (0.15 + 0.85 * k).toFixed(3));
        el.style.setProperty('--y', ((1 - inK) * 40 - (1 - outK) * 24).toFixed(1) + 'px');
      }
    }
    const ask = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };
    addEventListener('scroll', ask, { passive: true });
    addEventListener('resize', ask);
    frame();
  })();

  /* ---------- calm scrolling: the wheel glides, anchor jumps ease in and out ---------- */
  (function calmScroll() {
    if (reduced) return;
    const root = document.documentElement;
    const maxY = () => root.scrollHeight - innerHeight;
    const clampY = (v) => Math.max(0, Math.min(maxY(), v));
    let target = scrollY, cur = scrollY, gliding = false, tween = 0;
    const stop = () => { gliding = false; cancelAnimationFrame(tween); tween = 0; root.style.scrollBehavior = ''; };
    function glide() {
      cur += (target - cur) * 0.085;
      if (Math.abs(target - cur) < 0.5) { cur = target; scrollTo(0, cur); stop(); return; }
      scrollTo(0, cur);
      tween = requestAnimationFrame(glide);
    }
    if (fine) addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.defaultPrevented || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      for (let n = e.target; n && n !== document.body; n = n.parentElement) {
        if (n.nodeType === 1 && n.scrollHeight > n.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) return;
      }
      e.preventDefault();
      if (!gliding) { cur = scrollY; target = scrollY; gliding = true; root.style.scrollBehavior = 'auto'; tween = requestAnimationFrame(glide); }
      const d = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
      target = clampY(target + d);
    }, { passive: false });
    // keyboard, scrollbar or touch take over: follow them instead of fighting
    ['keydown', 'pointerdown', 'touchstart'].forEach((t) => addEventListener(t, () => { if (gliding) stop(); }, { passive: true }));

    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    function glideTo(y) {
      stop();
      const from = scrollY, to = clampY(y), dist = to - from;
      if (Math.abs(dist) < 2) return;
      const dur = Math.min(1600, 700 + Math.abs(dist) * 0.25), t0 = performance.now();
      root.style.scrollBehavior = 'auto'; gliding = true;
      const step = (now) => {
        const k = Math.min(1, (now - t0) / dur);
        scrollTo(0, from + dist * ease(k));
        if (k < 1) tween = requestAnimationFrame(step); else stop();
      };
      tween = requestAnimationFrame(step);
    }
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href^="#"]');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const id = a.getAttribute('href').slice(1);
      const el = id ? document.getElementById(id) : null;
      if (!el && id) return;
      e.preventDefault();
      const pad = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
      glideTo(el && !el.matches('.nav') ? el.getBoundingClientRect().top + scrollY - pad : 0);
      if (id) history.pushState(null, '', '#' + id);
    });
  })();

  /* ---------- FAQ: answers unfold instead of snapping open ---------- */
  $$('details').forEach((d) => {
    const sum = $('summary', d);
    sum.addEventListener('click', (e) => {
      if (reduced) return;
      e.preventDefault();
      if (d.dataset.busy) return;
      d.dataset.busy = '1';
      const closed = d.offsetHeight, opening = !d.open;
      if (opening) d.open = true;
      const open = opening ? d.scrollHeight : closed, shut = sum.offsetHeight;
      const a = d.animate({ height: opening ? [closed + 'px', open + 'px'] : [closed + 'px', shut + 'px'] }, { duration: 520, easing: 'cubic-bezier(.22,.61,.36,1)' });
      d.style.overflow = 'hidden';
      a.onfinish = () => { if (!opening) d.open = false; d.style.overflow = ''; delete d.dataset.busy; };
    });
  });

  const head = $('.nav');
  const bar = $('.progress i');
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      head.classList.toggle('scrolled', scrollY > 8);
      const h = document.documentElement.scrollHeight - innerHeight;
      bar.style.transform = `scaleX(${h > 0 ? Math.min(1, scrollY / h) : 0})`;
    });
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();
