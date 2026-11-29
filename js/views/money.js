// Money: what I bought, my subscriptions, and simple monthly totals.
import { h, fill, sheet, confirmSheet, dateButton, toast } from '../ui.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { icon } from '../icons.js';
import { bus } from '../bus.js';
import * as G from '../google.js';

export const CATEGORIES = ['Food', 'Groceries', 'Shopping', 'Beauty', 'Home', 'Transport', 'Fun', 'Health', 'Bills', 'Other'];
const state = { tab: localStorage.getItem('sp-money-tab') || 'spending', month: D.startOfMonth(D.todayKey()) };
const money = (n) => `$${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// "TRADER JOE S #540" -> "Trader Joe's"
export function cleanMerchant(m) {
  let t = String(m || 'Purchase').replace(/\s*#\s*\d+.*$/, '').replace(/\s+\d{3,}.*$/, '').replace(/\b(SQ|TST|SP|PAYPAL|POS)\s*\*\s*/gi, '')
    .replace(/\b\S+\.(com|net)\b/gi, (w, _, i) => (i === 0 ? w : '')).replace(/\b(USA|US|NY|NYC|INC|LLC)$/i, '').replace(/\*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (t === t.toUpperCase()) t = t.toLowerCase().replace(/(^|[\s/&-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
  t = t.replace(/\b(Joe|Macy|Kohl|Dillard|Wendy|Denny|Trader Joe) S\b/g, "$1's").replace(/\bUsa\b/g, '').trim();
  return t || 'Purchase';
}
const CAT_WORDS = [
  ['Groceries', /trader joe|whole foods|wegmans|safeway|kroger|aldi|costco|fairway|key food|h ?mart|instacart|publix|stop ?& ?shop|shoprite|food bazaar|grocery|market/i],
  ['Food', /starbucks|dunkin|coffee|cafe|caf\u00e9|doordash|uber ?eats|grubhub|seamless|chipotle|sweetgreen|pizza|restaurant|bar\b|grill|kitchen|bagel|sushi|taco|ramen|boba|tea\b|bakery|mcdonald|shake shack|dig\b|cava|pret/i],
  ['Transport', /uber(?! ?eats)|lyft|mta|omny|metro|nj ?transit|amtrak|shell|exxon|chevron|bp\b|citgo|parking|toll|e-?zpass|airline|delta|united|jetblue|american air/i],
  ['Beauty', /sephora|ulta|glossier|bluemercury|nail|salon|spa\b|beauty|lush|mac cosmetics/i],
  ['Health', /cvs|walgreens|duane reade|rite aid|pharmacy|doctor|dental|clinic|hospital|one medical|zocdoc/i],
  ['Bills', /netflix|spotify|hulu|disney|hbo|max\b|apple\.com|icloud|youtube|verizon|at&t|t-mobile|con ?ed|electric|internet|insurance|rent/i],
  ['Fun', /amc|regal|ticketmaster|eventbrite|steam|playstation|xbox|nintendo|museum|movie|concert|bowling/i],
  ['Home', /ikea|home depot|lowe|bed bath|wayfair|crate|west elm|homegoods|container store/i],
  ['Shopping', /amazon|target|walmart|zara|h&m|uniqlo|nike|aritzia|macy|nordstrom|old navy|gap\b|shein|etsy|best buy|apple store|tj ?maxx|marshalls|urban outfitters|anthropologie/i],
];
export function guessCategory(name) {
  for (const [c, re] of CAT_WORDS) if (re.test(name || '')) return c;
  return 'Other';
}

const of = (sid, kind) => store.all('notes').filter((n) => n.section === sid && n.kind === kind);
const monthlyCost = (s) => (s.cycle === 'yearly' ? (Number(s.price) || 0) / 12 : s.cycle === 'weekly' ? (Number(s.price) || 0) * 52 / 12 : Number(s.price) || 0);

// next renewal on or after today
function nextRenewal(s, today = D.todayKey()) {
  if (!s.renews) return null;
  let d = s.renews, guard = 0;
  while (d < today && guard++ < 500) d = s.cycle === 'yearly' ? D.addMonths(d, 12) : s.cycle === 'weekly' ? D.addDays(d, 7) : D.addMonths(d, 1);
  return d;
}

export function renderMoney(host, sec, { compact = false } = {}) {
  if (compact) { host.append(summary(sec)); return; }
  const tabs = h('div', { class: 'seg' });
  const body = h('div', {});
  const addBtn = h('span', {});
  const draw = () => {
    fill(addBtn, h('div', { class: 'head-btns' },
      state.tab === 'spending' ? h('button', { class: 'btn', onclick: () => autoLogSheet() }, 'Auto-log') : null,
      state.tab === 'spending' ? h('button', { class: 'btn', onclick: () => importStatement(sec) }, 'Import statement') : null,
      h('button', { class: 'btn primary', onclick: () => (state.tab === 'subs' ? editSub(sec) : editBuy(sec)) }, state.tab === 'subs' ? 'Add a subscription' : 'Add a purchase')));
    fill(tabs, [['spending', 'Spending'], ['subs', 'Subscriptions']].map(([k, l]) => h('button', { class: state.tab === k ? 'on' : '', onclick: () => { state.tab = k; try { localStorage.setItem('sp-money-tab', k); } catch {} draw(); } }, l)));
    fill(body, state.tab === 'subs' ? subs(sec) : spending(sec));
  };
  draw();
  host.append(h('div', { class: 'money-view' }, h('div', { class: 'sub-head' }, tabs,
    addBtn), body));
}

function spending(sec) {
  const m = state.month.slice(0, 7);
  const buys = of(sec.id, 'buy').filter((b) => (b.date || '').startsWith(m)).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  const total = buys.reduce((t, b) => t + (Number(b.amount) || 0), 0);
  const subsMonthly = of(sec.id, 'sub').filter((s) => !s.cancelled).reduce((t, s) => t + monthlyCost(s), 0);
  const byCat = CATEGORIES.map((c) => [c, buys.filter((b) => (b.category || 'Other') === c).reduce((t, b) => t + (Number(b.amount) || 0), 0)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...byCat.map(([, v]) => v));
  return h('div', { class: 'money-grid' },
    h('div', { class: 'money-side' },
      h('div', { class: 'month-step' },
        h('button', { class: 'icon-btn', 'aria-label': 'Previous month', onclick: () => { state.month = D.addMonths(state.month, -1); bus.rerender(); } }, icon('left')),
        h('h3', {}, D.fmtMonth(state.month)),
        h('button', { class: 'icon-btn', 'aria-label': 'Next month', onclick: () => { state.month = D.addMonths(state.month, 1); bus.rerender(); } }, icon('right'))),
      h('div', { class: 'big-total' }, money(total)),
      h('div', { class: 'total-l' }, `spent this month, plus ${money(subsMonthly)} in subscriptions`),
      h('div', { class: 'cat-bars' }, byCat.map(([c, v]) => h('div', { class: 'cat-row' },
        h('span', { class: 'cat-name' }, c), h('span', { class: 'cat-bar' }, h('span', { style: { width: `${Math.round(v / max * 100)}%` } })), h('span', { class: 'cat-amt' }, money(v)))))),
    h('div', { class: 'money-list' }, buys.length ? buys.map((b) => h('button', { class: 'money-row', onclick: () => editBuy(sec, b) },
      h('span', { class: 'mr-date' }, b.date ? D.fmtShort(b.date) : ''),
      h('span', { class: 'mr-what' }, b.title || 'Purchase', h('span', { class: 'mr-cat' }, [b.category || 'Other', b.card || null, b.source === 'email' ? 'from email' : b.source === 'text' ? 'from a text' : b.source === 'statement' ? 'from statement' : null].filter(Boolean).join('  ·  '))),
      h('span', { class: 'mr-amt' }, money(b.amount)))) : h('p', { class: 'collage-empty' }, 'Nothing logged this month.')));
}

function subs(sec) {
  const list = of(sec.id, 'sub').sort((a, b) => (a.cancelled ? 1 : 0) - (b.cancelled ? 1 : 0) || (nextRenewal(a) || '9').localeCompare(nextRenewal(b) || '9'));
  const active = list.filter((s) => !s.cancelled);
  const mo = active.reduce((t, s) => t + monthlyCost(s), 0);
  const soon = D.addDays(D.todayKey(), 7);
  return h('div', { class: 'money-grid' },
    h('div', { class: 'money-side' },
      h('div', { class: 'big-total' }, money(mo)), h('div', { class: 'total-l' }, `a month, ${money(mo * 12)} a year, ${active.length} active`)),
    h('div', { class: 'money-list' }, list.length ? list.map((s) => {
      const nx = nextRenewal(s);
      return h('button', { class: `money-row ${s.cancelled ? 'off' : ''}`, onclick: () => editSub(sec, s) },
        h('span', { class: `mr-date ${nx && nx <= soon && !s.cancelled ? 'soon' : ''}` }, s.cancelled ? 'Cancelled' : nx ? `Renews ${D.fmtShort(nx)}` : ''),
        h('span', { class: 'mr-what' }, s.title || 'Subscription', h('span', { class: 'mr-cat' }, s.cycle || 'monthly')),
        h('span', { class: 'mr-amt' }, money(s.price)));
    }) : h('p', { class: 'collage-empty' }, 'Add Spotify, Netflix, iCloud and the rest to see what they cost you.')));
}

function editBuy(sec, b = null) {
  const f = { title: '', amount: '', category: 'Shopping', date: D.todayKey(), note: '', ...(b || {}) };
  const body = h('div', { class: 'form' },
    h('label', {}, 'What', h('input', { value: f.title, placeholder: 'e.g. Sephora haul', oninput: (e) => { f.title = e.target.value; } })),
    h('label', {}, 'Amount', h('input', { value: f.amount, inputmode: 'decimal', placeholder: '0.00', oninput: (e) => { f.amount = e.target.value.replace(/[^\d.]/g, ''); } })),
    h('label', {}, 'Category', h('select', { onchange: (e) => { f.category = e.target.value; } }, CATEGORIES.map((c) => h('option', { value: c, selected: f.category === c }, c)))),
    h('label', {}, 'Day', dateButton(f.date, (d) => { f.date = d || D.todayKey(); }, { allowClear: false })),
    h('label', {}, 'Note', h('input', { value: f.note || '', oninput: (e) => { f.note = e.target.value; } })));
  sheet(b ? 'Purchase' : 'Add a purchase', body, { actions: [
    b ? { label: 'Delete', run: async () => { if (!(await confirmSheet('Delete this purchase?', '', 'Delete'))) return false; store.remove('notes', b.id); bus.rerender(); } } : { label: 'Cancel' },
    { label: 'Save', kind: 'primary', run: () => {
      if (!f.title.trim() || !Number(f.amount)) { toast('Add what it was and how much'); return false; }
      store.put('notes', { id: b?.id || store.uid(), section: sec.id, kind: 'buy', createdAt: b?.createdAt || Date.now(), title: f.title.trim(), amount: Number(f.amount), category: f.category, date: f.date, note: f.note });
    } }] });
}

function editSub(sec, s = null) {
  const f = { title: '', price: '', cycle: 'monthly', renews: null, cancelled: false, ...(s || {}) };
  const body = h('div', { class: 'form' },
    h('label', {}, 'Name', h('input', { value: f.title, placeholder: 'e.g. Spotify', oninput: (e) => { f.title = e.target.value; } })),
    h('label', {}, 'Price', h('input', { value: f.price, inputmode: 'decimal', placeholder: '0.00', oninput: (e) => { f.price = e.target.value.replace(/[^\d.]/g, ''); } })),
    h('label', {}, 'Billed', h('select', { onchange: (e) => { f.cycle = e.target.value; } }, ['weekly', 'monthly', 'yearly'].map((c) => h('option', { value: c, selected: f.cycle === c }, c)))),
    h('label', {}, 'Next renewal', dateButton(f.renews, (d) => { f.renews = d; }, { placeholder: 'Pick a day' })),
    s ? h('label', { class: 'check-row' }, h('input', { type: 'checkbox', checked: !!f.cancelled, onchange: (e) => { f.cancelled = e.target.checked; } }), 'I cancelled this') : null);
  sheet(s ? (s.title || 'Subscription') : 'Add a subscription', body, { actions: [
    s ? { label: 'Delete', run: async () => { if (!(await confirmSheet('Delete this subscription?', '', 'Delete'))) return false; store.remove('notes', s.id); bus.rerender(); } } : { label: 'Cancel' },
    { label: 'Save', kind: 'primary', run: () => {
      if (!f.title.trim() || !Number(f.price)) { toast('Add a name and price'); return false; }
      store.put('notes', { id: s?.id || store.uid(), section: sec.id, kind: 'sub', createdAt: s?.createdAt || Date.now(), title: f.title.trim(), price: Number(f.price), cycle: f.cycle, renews: f.renews, cancelled: !!f.cancelled });
    } }] });
}

function summary(sec) {
  const m = D.todayKey().slice(0, 7);
  const spent = of(sec.id, 'buy').filter((b) => (b.date || '').startsWith(m)).reduce((t, b) => t + (Number(b.amount) || 0), 0);
  const mo = of(sec.id, 'sub').filter((s) => !s.cancelled).reduce((t, s) => t + monthlyCost(s), 0);
  return h('div', { class: 'job-summary' },
    h('div', { class: 'job-stat' }, h('div', { class: 'job-stat-n' }, money(spent)), h('div', { class: 'job-stat-l' }, 'Spent this month')),
    h('div', { class: 'job-stat' }, h('div', { class: 'job-stat-n' }, money(mo)), h('div', { class: 'job-stat-l' }, 'Subscriptions a month')));
}

// ---------- statement import (CSV from your bank or Apple Card) ----------
function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
function toKey(v) {
  const s = String(v || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  const d = new Date(s); return isNaN(d) ? null : D.key(d);
}
const num = (v) => { const s = String(v || '').replace(/[$,\s]/g, ''); if (!s) return NaN; const neg = /^\(.*\)$/.test(s) || s.startsWith('-'); const n = Number(s.replace(/[()\-]/g, '')); return neg ? -n : n; };

export function readStatement(text) {
  const rows = parseCSV(text);
  const hi = rows.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /amount|debit|charge/i.test(c)));
  if (hi < 0) return { error: 'I couldn’t find date and amount columns in that file.' };
  const head = rows[hi].map((c) => c.trim().toLowerCase());
  const col = (re) => head.findIndex((c) => re.test(c));
  const iDate = col(/^(transaction )?date$|trans(action)?\.? date|posted date|date/);
  const iDesc = col(/merchant/) >= 0 ? col(/merchant/) : col(/description|payee|name|details|memo/);
  const iAmt = col(/^amount|amount \(usd\)|^amount$/); const iDebit = col(/debit|charge|withdrawal/); const iCredit = col(/credit|deposit|payment/);
  const iType = col(/^type$|transaction type/); const iCat = col(/category/);
  const body = rows.slice(hi + 1);
  let parsed = body.map((r) => {
    let amt;
    if (iAmt >= 0) amt = num(r[iAmt]);
    else { const d = num(r[iDebit]); const c = num(r[iCredit]); amt = !isNaN(d) && d ? Math.abs(d) : (!isNaN(c) && c ? -Math.abs(c) : NaN); }
    return { date: toKey(r[iDate]), desc: (r[iDesc] || '').trim(), amt, type: (r[iType] || '').trim(), cat: (r[iCat] || '').trim() };
  }).filter((x) => x.date && !isNaN(x.amt) && x.amt !== 0);
  // which sign means a purchase? use the type column if there is one, else the more common sign
  const negs = parsed.filter((x) => x.amt < 0).length;
  const spendNegative = iAmt >= 0 && negs > parsed.length / 2;
  const skip = /payment|thank you|autopay|transfer|deposit|refund|credit|interest paid|cashback|cash back|reward/i;
  parsed = parsed.filter((x) => {
    if (x.type && /payment|credit|refund|return|transfer|deposit/i.test(x.type)) return false;
    if (skip.test(x.desc) && !/purchase/i.test(x.desc)) return false;
    return spendNegative ? x.amt < 0 : x.amt > 0;
  }).map((x) => ({ date: x.date, title: cleanMerchant(x.desc), amount: Math.abs(x.amt), category: guessCategory(`${x.desc} ${x.cat}`) }));
  return { items: parsed };
}

function importStatement(sec) {
  const input = h('input', { type: 'file', accept: '.csv,text/csv', style: { display: 'none' } });
  document.body.append(input);
  input.onchange = async () => {
    const file = input.files[0]; input.remove();
    if (!file) return;
    const { items, error } = readStatement(await file.text());
    if (error || !items?.length) { toast(error || 'No purchases found in that file.'); return; }
    const existing = of(sec.id, 'buy');
    const same = (a, b) => a.date === b.date && Math.abs((Number(a.amount) || 0) - b.amount) < 0.01;
    const fresh = items.filter((x) => !existing.some((e) => same(e, x)));
    const total = fresh.reduce((t, x) => t + x.amount, 0);
    sheet('Import statement', h('div', { class: 'form' },
      h('p', {}, `${fresh.length} new purchase${fresh.length === 1 ? '' : 's'}, ${money(total)} in all.${items.length - fresh.length ? ` ${items.length - fresh.length} already logged, skipped.` : ''}`),
      h('div', { class: 'import-preview' }, fresh.slice(0, 8).map((x) => h('div', { class: 'money-row static' }, h('span', { class: 'mr-date' }, D.fmtShort(x.date)), h('span', { class: 'mr-what' }, x.title, h('span', { class: 'mr-cat' }, x.category)), h('span', { class: 'mr-amt' }, money(x.amount))))),
      fresh.length > 8 ? h('p', { class: 'mr-cat' }, `and ${fresh.length - 8} more`) : null), {
      actions: [{ label: 'Cancel' }, { label: `Import ${fresh.length}`, kind: 'primary', run: () => {
        for (const x of fresh) store.put('notes', { id: store.uid(), section: sec.id, kind: 'buy', source: 'statement', createdAt: Date.now(), ...x }, { quiet: true });
        state.month = D.startOfMonth(fresh[0]?.date || D.todayKey());
        toast(`Imported ${fresh.length} purchases`); bus.rerender();
      } }],
    });
  };
  input.click();
}

// ---------- auto-log: the private key for the email script and the iPhone shortcut ----------
async function autoLogSheet() {
  if (!G.session()) { toast('Connect Google in Settings first'); return; }
  const keyBox = h('code', { class: 'spend-key' }, 'Loading…');
  let key = '';
  const load = async (reset = false) => {
    try {
      const r = await fetch(`${G.authServer()}/spend-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: G.session(), reset }) });
      key = (await r.json()).key || ''; keyBox.textContent = key ? `${key.slice(0, 6)}••••••••${key.slice(-4)}` : 'Couldn’t load';
    } catch { keyBox.textContent = 'Couldn’t reach your server'; }
  };
  load();
  sheet('Auto-log purchases', h('div', { class: 'form auto-log' },
    h('p', {}, 'Your bank’s alert emails and texts can log purchases here on their own. Both use this private key. Keep it to yourself.'),
    h('div', { class: 'key-row' }, keyBox,
      h('button', { class: 'btn sm', onclick: async () => { try { await navigator.clipboard.writeText(key); toast('Key copied'); } catch { toast('Couldn’t copy'); } } }, 'Copy key'),
      h('button', { class: 'btn sm', onclick: async () => { await load(true); toast('New key made. Update your email script and shortcut.'); } }, 'Make a new key')),
    h('p', { class: 'mr-cat' }, `Address: ${G.authServer()}/spend`)), { actions: [{ label: 'Done', kind: 'primary' }] });
}
