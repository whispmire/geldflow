// Excel and PDF reports.
import ExcelJS from 'exceljs';
import type { Db, MonthKey } from '../shared/types';
import { buildLedger, dailyBalances, parts, personTotals } from '../shared/ledger';
import { monthStats, topPayees } from '../shared/analytics';
import { monthSubscriptions, monthlyCost } from '../shared/subscriptions';
import { OWNER_SPECIAL } from '../shared/defaults';
import { daysInMonth, money, monthLabel, monthRange, pad, weekday , isWeekend } from '../shared/util';
import { t as L, locale, getLang } from '../shared/i18n';

const PURPLE = 'FF6D4AFF', PURPLE_SOFT = 'FFF1EDFF', INK = 'FF1B1F3B', MUTED = 'FF6B7194', LINE = 'FFE6E3F5';

function ownerName(db: Db, id: string) {
  return db.people.find((p) => p.id === id)?.name || OWNER_SPECIAL[id]?.name || id;
}
function catName(db: Db, id: string) {
  return db.categories.find((c) => c.id === id)?.name || id;
}

export async function excelReport(db: Db, from: MonthKey, to: MonthKey): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GeldFlow 4';
  wb.created = new Date();
  const led = buildLedger(db);
  const months = monthRange(from, to).filter((m) => led.summaries.has(m));
  const cats = db.categories.filter((c) => !c.hidden).sort((a, b) => a.order - b.order);
  const eur = '#,##0.00 "€";[Red]-#,##0.00 "€"';

  // ---- summary
  const sum = wb.addWorksheet(L('Обзор'), { views: [{ showGridLines: false }], properties: { tabColor: { argb: PURPLE } } });
  sum.columns = [{ width: 3 }, { width: 22 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 16 }];
  sum.getCell('B2').value = L('GeldFlow · семейный бюджет');
  sum.getCell('B2').font = { size: 20, bold: true, color: { argb: PURPLE } };
  sum.getCell('B3').value = L('{0} — {1} · создано {2}', { '0': monthLabel(from), '1': monthLabel(to), '2': new Date().toLocaleDateString(locale()) });
  sum.getCell('B3').font = { color: { argb: MUTED } };
  const head = [L('Месяц'), L('Начало'), L('Доходы'), L('Расходы'), L('Накопления'), L('Конец')];
  sum.getRow(5).values = ['', ...head];
  styleHeader(sum.getRow(5), 2, 7);
  months.forEach((m, i) => {
    const s = led.summaries.get(m)!;
    const r = sum.getRow(6 + i);
    r.values = ['', monthLabel(m), s.start / 100, s.income / 100, s.expense / 100, s.savings / 100, s.end / 100];
    for (let c = 3; c <= 7; c++) r.getCell(c).numFmt = eur;
    if (i % 2) for (let c = 2; c <= 7; c++) r.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F7FD' } };
  });
  const tr = sum.getRow(6 + months.length);
  const st = monthStats(db, months);
  tr.values = ['', L('Итого'), '', st.reduce((a, x) => a + x.income, 0) / 100, st.reduce((a, x) => a + x.expense, 0) / 100, st.reduce((a, x) => a + x.savings, 0) / 100, ''];
  tr.font = { bold: true };
  for (let c = 3; c <= 7; c++) tr.getCell(c).numFmt = eur;

  // categories
  let row = 9 + months.length;
  sum.getCell(`B${row}`).value = L('Расходы по категориям');
  sum.getCell(`B${row}`).font = { bold: true, size: 13, color: { argb: INK } };
  row++;
  const totalExp = st.reduce((a, x) => a + x.expense, 0) || 1;
  for (const c of cats.filter((c) => c.kind !== 'income' && c.kind !== 'savings')) {
    const v = st.reduce((a, x) => a + (x.byCat.get(c.id) || 0), 0);
    if (!v) continue;
    const r = sum.getRow(row++);
    r.values = ['', c.name, v / 100, v / totalExp];
    r.getCell(3).numFmt = eur;
    r.getCell(4).numFmt = '0.0%';
  }
  // people
  row++;
  sum.getCell(`B${row}`).value = L('По участникам');
  sum.getCell(`B${row}`).font = { bold: true, size: 13 };
  row++;
  const pt = personTotals(db, db.txns.filter((t) => months.includes(t.date.slice(0, 7))));
  for (const [id, v] of pt) {
    if (!v.spent && !v.income) continue;
    const r = sum.getRow(row++);
    r.values = ['', ownerName(db, id), v.spent / 100, v.income / 100];
    r.getCell(3).numFmt = eur; r.getCell(4).numFmt = eur;
  }

  // ---- month grids (like the main screen)
  for (const m of months) {
    const s = led.summaries.get(m)!;
    const ws = wb.addWorksheet(monthLabel(m), { views: [{ state: 'frozen', xSplit: 2, ySplit: 2, showGridLines: false }] });
    const header = [L('День'), L('Дата'), ...cats.map((c) => c.short), L('Итог дня'), L('Остаток')];
    ws.getRow(1).values = [L('{0} · начало {1} · конец {2}', { '0': monthLabel(m), '1': money(s.start), '2': money(s.end) })];
    ws.getRow(1).font = { bold: true, size: 13, color: { argb: PURPLE } };
    ws.getRow(2).values = header;
    styleHeader(ws.getRow(2), 1, header.length);
    ws.columns = header.map((_, i) => ({ width: i < 2 ? (i ? 12 : 6) : 13 }));
    const bal = dailyBalances(s);
    const n = daysInMonth(m);
    for (let d = 1; d <= n; d++) {
      const date = `${m}-${pad(d)}`;
      const dayT = s.txns.filter((t) => +t.date.slice(8) === d && !t.excluded);
      const r = ws.getRow(2 + d);
      const vals: any[] = [weekday(date), new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1, d))];
      cats.forEach((c, ci) => {
        let v = 0; const notes: string[] = [];
        for (const t of dayT) for (const p of parts(t)) if (p.category === c.id) { v += p.amount; notes.push(`${t.payee} ${money(p.amount, { sign: true })} · ${ownerName(db, p.owner)}`); }
        vals.push(v ? (c.kind === 'income' ? v : -v) / 100 : null);
        if (notes.length) r.getCell(3 + ci).note = notes.join('\n');
      });
      vals.push((s.byDay.get(d) || 0) / 100, bal[d - 1] / 100);
      r.values = vals;
      r.getCell(2).numFmt = 'dd.mm.yyyy';
      for (let c = 3; c <= header.length; c++) r.getCell(c).numFmt = '#,##0.00;[Red]-#,##0.00;""';
      if (isWeekend(date)) for (let c = 1; c <= header.length; c++) r.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAF9FE' } };
    }
    const tr2 = ws.getRow(3 + n);
    tr2.values = ['', L('Итого'), ...cats.map((c) => { const v = s.byCategory.get(c.id) || 0; return (c.kind === 'income' ? v : -v) / 100; }), (s.end - s.start) / 100, s.end / 100];
    tr2.font = { bold: true };
    for (let c = 3; c <= header.length; c++) tr2.getCell(c).numFmt = eur;
    tr2.eachCell((c) => { c.border = { top: { style: 'thin', color: { argb: PURPLE } } }; });
  }

  // ---- transactions
  const tx = wb.addWorksheet(L('Операции'), { views: [{ state: 'frozen', ySplit: 1 }] });
  tx.columns = [
    { header: L('Дата'), key: 'date', width: 12 }, { header: L('Получатель'), key: 'payee', width: 32 }, { header: L('Сумма'), key: 'amount', width: 13 },
    { header: L('Категория'), key: 'cat', width: 20 }, { header: L('Владелец'), key: 'owner', width: 14 }, { header: L('Счёт'), key: 'acc', width: 12 },
    { header: L('Назначение'), key: 'memo', width: 60 }, { header: L('Статус'), key: 'st', width: 14 },
  ];
  styleHeader(tx.getRow(1), 1, 8);
  const set = new Set(months);
  for (const t of [...db.txns].filter((t) => set.has(t.date.slice(0, 7))).sort((a, b) => a.date.localeCompare(b.date))) {
    const r = tx.addRow({ date: new Date(t.date + 'T00:00:00Z'), payee: t.payee, amount: t.amount / 100, cat: t.splits?.length ? L('Разделено') : catName(db, t.category), owner: t.splits?.length ? '—' : ownerName(db, t.owner), acc: db.accounts.find((a) => a.id === t.account)?.name || t.account, memo: t.memo, st: t.excluded ? L('не учитывается') : t.status === 'pending' ? L('в обработке') : '' });
    r.getCell('date').numFmt = 'dd.mm.yyyy';
    r.getCell('amount').numFmt = eur;
    if (t.excluded) r.font = { color: { argb: 'FF9AA0B8' } };
  }
  tx.autoFilter = { from: 'A1', to: 'H1' };

  // ---- subscriptions
  const sb = wb.addWorksheet(L('Подписки'));
  sb.columns = [{ header: L('Название'), width: 26 }, { header: L('Цена'), width: 12 }, { header: L('Период'), width: 10 }, { header: L('В месяц'), width: 12 }, { header: L('Владелец'), width: 14 }, { header: L('День'), width: 8 }, { header: L('Договор до'), width: 14 }, { header: L('Отменить до'), width: 14 }, { header: L('Активна'), width: 9 }];
  styleHeader(sb.getRow(1), 1, 9);
  for (const s of db.subscriptions) {
    const r = sb.addRow([s.name, s.amount / 100, { month: L('месяц'), quarter: L('квартал'), year: L('год'), week: L('неделя') }[s.cycle], monthlyCost(s) / 100, ownerName(db, s.owner), s.day, s.end || '', s.cancelBy || '', s.active ? L('да') : L('нет')]);
    r.getCell(2).numFmt = eur; r.getCell(4).numFmt = eur;
  }
  // ---- obligations
  const ob = wb.addWorksheet(L('Обязательства'));
  ob.columns = [{ header: L('Тип'), width: 14 }, { header: L('Описание'), width: 40 }, { header: L('Сумма'), width: 13 }, { header: L('Погашено'), width: 13 }, { header: L('Остаток'), width: 13 }, { header: L('Срок'), width: 12 }, { header: L('Статус'), width: 12 }];
  styleHeader(ob.getRow(1), 1, 7);
  const kinds: Record<string, string> = { refund: L('Возврат'), deposit: L('Залог'), paylater: L('PayPal позже'), installment: L('Рассрочка'), debt: L('Долг'), loan: L('Заём') };
  for (const o of db.obligations) {
    const r = ob.addRow([kinds[o.kind], o.title, o.amount / 100, o.settled / 100, (o.amount - o.settled) / 100, o.due || '', o.status === 'open' ? L('открыто') : o.status === 'done' ? L('закрыто') : L('отменено')]);
    for (const c of [3, 4, 5]) r.getCell(c).numFmt = eur;
  }
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

function styleHeader(r: ExcelJS.Row, from: number, to: number) {
  r.height = 22;
  for (let c = from; c <= to; c++) {
    const cell = r.getCell(c);
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PURPLE } };
    cell.alignment = { vertical: 'middle', horizontal: c > from ? 'center' : 'left' };
    cell.border = { bottom: { style: 'thin', color: { argb: LINE } } };
  }
  void PURPLE_SOFT;
}

const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** HTML report (rendered to PDF by the main process). */
export function htmlReport(db: Db, from: MonthKey, to: MonthKey, dark = false): string {
  const led = buildLedger(db);
  const months = monthRange(from, to).filter((m) => led.summaries.has(m));
  const st = monthStats(db, months);
  const inc = st.reduce((a, x) => a + x.income, 0), exp = st.reduce((a, x) => a + x.expense, 0), sav = st.reduce((a, x) => a + x.savings, 0);
  const first = led.summaries.get(months[0]);
  const last = led.summaries.get(months[months.length - 1]);
  const cats = db.categories.filter((c) => c.kind !== 'income' && c.kind !== 'savings').map((c) => ({ c, v: st.reduce((a, x) => a + (x.byCat.get(c.id) || 0), 0) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const maxCat = cats[0]?.v || 1;
  const maxM = Math.max(1, ...st.map((x) => Math.max(x.income, x.expense)));
  const pt = personTotals(db, db.txns.filter((t) => months.includes(t.date.slice(0, 7))));
  const payees = topPayees(db, months, {}, 12);
  const subs = monthSubscriptions(db, months[months.length - 1]);
  void dark;
  const bars = st.map((x) => `<div class="mcol"><div class="bars"><i class="in" style="height:${(x.income / maxM) * 100}%"></i><i class="out" style="height:${(x.expense / maxM) * 100}%"></i></div><span>${monthLabel(x.month).slice(0, 3)}</span></div>`).join('');
  const V: Record<string, unknown> = { '0': esc(monthLabel(from)), '1': esc(monthLabel(to)), '2': new Date().toLocaleDateString(locale()), '3': money(first?.start || 0), '4': money(inc), '5': money(exp), '6': money(sav), '7': money(last?.end || 0), bars, '9': months.map((m) => { const s = led.summaries.get(m)!; return `<tr><td>${esc(monthLabel(m))}</td><td class="r">${money(s.start)}</td><td class="r pos">${money(s.income)}</td><td class="r neg">${money(s.expense)}</td><td class="r">${money(s.savings)}</td><td class="r"><b>${money(s.end)}</b></td></tr>`; }).join(''), '10': cats.map((x) => `<tr><td>${esc(x.c.name)}<div class="bar"><i style="width:${(x.v / maxCat) * 100}%;background:${x.c.color}"></i></div></td><td class="r">${money(x.v)}</td><td class="r">${Math.round((x.v / (exp || 1)) * 100)}%</td></tr>`).join(''), '11': [...pt].filter(([, v]) => v.spent || v.income).map(([id, v]) => `<tr><td>${esc(ownerName(db, id))}</td><td class="r">${money(v.spent)}</td><td class="r">${money(v.income)}</td></tr>`).join(''), '12': payees.map((p) => `<tr><td>${esc(p.name)}</td><td class="r">${p.count}×</td><td class="r">${money(p.total)}</td></tr>`).join(''), '13': subs.map((x) => `<tr><td>${esc(x.sub.name)}</td><td>${esc(ownerName(db, x.sub.owner))}</td><td class="r">${money(monthlyCost(x.sub))}</td><td class="r">${x.state === 'paid' ? L('оплачено') : x.state === 'upcoming' ? L('ожидается ') + x.due.split('-').reverse().join('.') : x.state === 'overdue' ? L('не найдено') : '—'}</td></tr>`).join('') };
  return `<!doctype html><html lang="${getLang()}"><head><meta charset="utf-8"><style>
  @page{size:A4;margin:14mm 12mm}
  *{box-sizing:border-box}body{font:11px/1.45 'Segoe UI',system-ui,sans-serif;color:#1b1f3b;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  h1{font-size:26px;margin:0;color:#6d4aff;letter-spacing:-.5px}h2{font-size:14px;margin:22px 0 8px;color:#1b1f3b}
  .sub{color:#6b7194;margin-top:2px}.hero{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #6d4aff;padding-bottom:10px}
  .logo{width:34px;height:34px;border-radius:10px;background:linear-gradient(135deg,#8b6cff,#5a35f0);display:inline-block;vertical-align:middle;margin-right:10px}
  .kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-top:14px}.kpi{background:#f6f4ff;border-radius:10px;padding:9px 11px}.kpi b{display:block;font-size:15px;margin-top:2px}.kpi span{color:#6b7194;font-size:10px;text-transform:uppercase;letter-spacing:.4px}
  .pos{color:#13996f}.neg{color:#d93a4a}
  table{width:100%;border-collapse:collapse}th{text-align:left;font-weight:600;color:#6b7194;font-size:10px;text-transform:uppercase;letter-spacing:.3px;border-bottom:1px solid #e6e3f5;padding:5px 6px}td{padding:5px 6px;border-bottom:1px solid #f0eef8}td.r,th.r{text-align:right;font-variant-numeric:tabular-nums}
  .bar{height:7px;border-radius:4px;background:#ece8ff;overflow:hidden}.bar i{display:block;height:100%;background:linear-gradient(90deg,#8b6cff,#6d4aff);border-radius:4px}
  .chart{display:flex;gap:6px;height:120px;align-items:flex-end;padding:6px 0}.mcol{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;height:100%}.bars{flex:1;display:flex;gap:2px;align-items:flex-end;width:100%;justify-content:center}.bars i{width:40%;border-radius:3px 3px 0 0}.in{background:#2fc79a}.out{background:#8b6cff}.mcol span{font-size:9px;color:#6b7194}
  .two{display:grid;grid-template-columns:1fr 1fr;gap:18px}.foot{margin-top:24px;color:#9aa0b8;font-size:9px;text-align:center}
  .mcol{max-width:64px}.chart{justify-content:center}
  @media screen{html{background:#eceaf5}body{max-width:1060px;margin:28px auto 40px;background:#fff;padding:34px 40px 26px;border-radius:16px;box-shadow:0 10px 40px rgba(40,30,90,.10)}}
  </style></head><body>
  <div class="hero"><div><h1><span class="logo"></span>GeldFlow</h1><div class="sub">${L('Отчёт семейного бюджета · {0} — {1}', { '0': V['0'], '1': V['1'] })}</div></div><div class="sub">${V['2']}</div></div>
  <div class="kpis"><div class="kpi"><span>${L('Начало')}</span><b>${V['3']}</b></div><div class="kpi"><span>${L('Доходы')}</span><b class="pos">${V['4']}</b></div><div class="kpi"><span>${L('Расходы')}</span><b class="neg">${V['5']}</b></div><div class="kpi"><span>${L('Накопления')}</span><b>${V['6']}</b></div><div class="kpi"><span>${L('Конец')}</span><b>${V['7']}</b></div></div>
  <h2>${L('Доходы и расходы по месяцам')}</h2><div class="chart">${V['bars']}</div>
  <table><tr><th>${L('Месяц')}</th><th class="r">${L('Начало')}</th><th class="r">${L('Доходы')}</th><th class="r">${L('Расходы')}</th><th class="r">${L('Накопления')}</th><th class="r">${L('Конец')}</th></tr>
  ${V['9']}</table>
  <div class="two"><div><h2>${L('Категории')}</h2><table>${V['10']}</table></div>
  <div><h2>${L('Участники')}</h2><table><tr><th>${L('Кто')}</th><th class="r">${L('Расходы')}</th><th class="r">${L('Доходы')}</th></tr>${V['11']}</table>
  <h2>${L('Где тратим больше всего')}</h2><table>${V['12']}</table></div></div>
  <h2>${L('Подписки и регулярные платежи')}</h2><table><tr><th>${L('Название')}</th><th>${L('Владелец')}</th><th class="r">${L('В месяц')}</th><th class="r">${L('Статус')}</th></tr>${V['13']}</table>
  <div class="foot">${L('GeldFlow 4 · данные хранятся только на этом компьютере')}</div></body></html>`;
}
