// Money: what I bought, my subscriptions, and simple monthly totals.
import { h, fill, sheet, confirmSheet, dateButton, toast } from '../ui.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { icon } from '../icons.js';
import { bus } from '../bus.js';
import { syncCal } from '../calsync.js';
import * as G from '../google.js';

export const CATEGORIES = ['Coffee/cafes', 'Restaurants', 'Shopping', 'Groceries', 'Subscriptions', 'Other'];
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
const SUB_WORDS = /netflix|spotify|hulu|disney\s?\+|disney plus|hbo|\bmax\b|apple\.com\/bill|apple music|apple tv|icloud|youtube (?:premium|tv)|amazon prime|prime video|audible|kindle unlimited|peacock|paramount|crunchyroll|adobe|canva|figma|notion|chatgpt|openai|claude|anthropic|duolingo|headspace|calm\b|noom|classpass|equinox|planet fitness|peloton|patreon|substack|nyt|new york times|wsj|linkedin premium|dropbox|google one|google storage|microsoft 365|xbox game pass|playstation plus|nintendo online|rent the runway|ipsy|birchbox|fabfitfun|hellofresh|blue apron|factor\b|verizon|at&t|t-mobile|mint mobile/i;
const CAT_WORDS = [
  ['Subscriptions', SUB_WORDS],
  ['Coffee/cafes', /starbucks|dunkin|coffee|cafe|café|espresso|blue bottle|la colombe|joe & the juice|bluestone lane|ralph'?s coffee|matcha|boba|bubble tea|tea house|chai|pret\b|bakery|patisserie|bagel|donut|doughnut|tim hortons|gregorys|birch coffee|think coffee|devocion/i],
  ['Groceries', /trader joe|whole foods|wegmans|safeway|kroger|aldi|costco|fairway|key food|h ?mart|instacart|publix|stop ?& ?shop|shoprite|food bazaar|grocery|supermarket|market\b|patel brothers|morton williams|gristedes|food emporium|fresh direct|freshdirect|amazon fresh|sprouts|bj'?s wholesale|sam'?s club/i],
  ['Restaurants', /doordash|uber ?eats|grubhub|seamless|caviar|chipotle|sweetgreen|pizza|restaurant|\bbar\b|grill|kitchen|sushi|taco|ramen|mcdonald|shake shack|\bdig\b|cava|panera|chick-?fil-?a|wendy|burger|five guys|popeyes|kfc|subway|domino|diner|bistro|trattoria|cantina|eatery|thai|indian|halal|noodle|dumpling|bbq|steakhouse|wingstop|sbarro|panda express|naya|just salad|tst\*|toast/i],
  ['Shopping', /amazon|target|walmart|zara|h&m|uniqlo|nike|aritzia|macy|nordstrom|old navy|\bgap\b|shein|etsy|best buy|apple store|tj ?maxx|marshalls|urban outfitters|anthropologie|sephora|ulta|glossier|bluemercury|lush|mac cosmetics|ikea|home depot|lowe|wayfair|crate|west elm|homegoods|container store|cvs|walgreens|duane reade|rite aid|kendra scott|madewell|coach|aerie|american eagle|lululemon|abercrombie|free people|michaels|joann|ebay|calpak|ugg|mango|cos\b|everlane|skims|revolve|bloomingdale|saks|marshall|burlington|ross\b|kohl|dillard|jcpenney|five below|dollar tree|daiso|muji|barnes|staples/i],
];
export function guessCategory(name) {
  for (const [c, re] of CAT_WORDS) if (re.test(name || '')) return c;
  return 'Other';
}
// older entries used a longer list of categories
const OLD_CATS = { Food: null, Beauty: 'Shopping', Home: 'Shopping', Transport: 'Other', Fun: 'Other', Health: 'Other', Bills: null };
export function catOf(b) {
  const c = b.category || 'Other';
  if (CATEGORIES.includes(c)) return c;
  if (c in OLD_CATS) {
    if (OLD_CATS[c]) return OLD_CATS[c];
    const g = guessCategory(b.title);
    return g !== 'Other' ? g : c === 'Food' ? 'Restaurants' : 'Other';
  }
  return 'Other';
}
const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const sameName = (a, b) => { const x = norm(a), y = norm(b); return !x || !y || x === 'purchase' || y === 'purchase' || x.slice(0, 6) === y.slice(0, 6) || x.includes(y) || y.includes(x); };
// Is this purchase already logged? Same day and amount, and the same store (or it came in another way, like a text and an email for one purchase)
export function findTwin(list, p) {
  return list.find((b) => b.id !== p.id && b.date === p.date && Math.abs((Number(b.amount) || 0) - (Number(p.amount) || 0)) < 0.01
    && (sameName(b.title, p.title) || (b.source || 'manual') !== (p.source || 'manual')));
}
// The first email script picked up store promo emails by mistake: those entries came in before this time.
const BAD_EMAIL_BEFORE = 1795994223134;
// One-time and ongoing tidy up: drop promo-email junk, merge doubles, move old categories, list subscriptions.
export function tidyMoney(sec) {
  if (!sec) return;
  const buys = store.all('notes').filter((n) => n.section === sec.id && n.kind === 'buy');
  const keep = [];
  for (const b of buys.sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0))) {
    if (b.source === 'email' && b.auto && ((b.createdAt || 0) < BAD_EMAIL_BEFORE || /bonus|offer|reward|statement/i.test(b.title || ''))) { store.remove('notes', b.id); continue; }
    const twin = findTwin(keep, b);
    if (twin) {
      if (norm(twin.title) === 'purchase' && norm(b.title) !== 'purchase') store.put('notes', { id: twin.id, title: b.title, category: catOf(b) });
      store.remove('notes', b.id);
      continue;
    }
    if (!CATEGORIES.includes(b.category)) store.put('notes', { id: b.id, category: catOf(b) });
    keep.push(b);
  }
  for (const b of keep) if (catOf(b) === 'Subscriptions') trackSub(sec, b);
}
// A subscription charge shows up: make sure it's on the subscriptions list
export function trackSub(sec, b) {
  const subsList = store.all('notes').filter((n) => n.section === sec.id && n.kind === 'sub');
  const s = subsList.find((x) => sameName(x.title, b.title) && norm(x.title) !== 'purchase');
  const next = b.date ? D.addMonths(b.date, 1) : null;
  if (!s) { store.put('notes', { id: `sub:${norm(b.title).slice(0, 24)}`, section: sec.id, kind: 'sub', auto: true, createdAt: Date.now(), title: b.title, price: Number(b.amount) || 0, cycle: 'monthly', renews: next, lastCharged: b.date }); return; }
  if (b.date && (!s.lastCharged || b.date > s.lastCharged)) store.put('notes', { id: s.id, lastCharged: b.date, renews: s.cycle === 'monthly' ? next : s.renews, price: s.auto ? Number(b.amount) || s.price : s.price, cancelled: false });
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

// ---------- monthly budget ----------
const monthSpent = (sid, m) => of(sid, 'buy').filter((b) => (b.date || '').startsWith(m)).reduce((t, b) => t + (Number(b.amount) || 0), 0);
const budgetOf = (sec) => Number(store.get('sections', sec.id)?.budget) || 0;
function daysLeftIn(monthKey) {
  const today = D.todayKey();
  if (!today.startsWith(monthKey)) return 0;
  const last = D.addDays(D.addMonths(D.startOfMonth(today), 1), -1);
  return Number(last.slice(8, 10)) - Number(today.slice(8, 10)) + 1;
}
function budgetCard(sec, m, { compact = false } = {}) {
  const budget = budgetOf(sec);
  if (!budget) return h('div', { class: 'budget-card empty' },
    h('div', { class: 'budget-top' }, h('span', { class: 'budget-label' }, 'Monthly budget'), h('button', { class: 'btn sm', onclick: () => editBudget(sec) }, 'Set a budget')),
    compact ? null : h('p', { class: 'subs-empty' }, 'Pick how much you want to spend each month. You will see what is left and get a heads up before you go over.'));
  const spent = monthSpent(sec.id, m);
  const left = budget - spent;
  const pct = spent / budget;
  const days = daysLeftIn(m);
  const state = pct >= 1 ? 'over' : pct >= 0.8 ? 'close' : 'ok';
  const line = pct >= 1 ? `Over by ${money(-left)}` : `${money(left)} left of ${money(budget)}`;
  const daily = days && left > 0 ? `About ${money(left / days)} a day for ${days} more day${days === 1 ? '' : 's'}` : pct >= 1 ? 'Try to pause extra spending until next month' : '';
  return h('div', { class: `budget-card ${state}` },
    h('div', { class: 'budget-top' }, h('span', { class: 'budget-label' }, 'Monthly budget'), h('button', { class: 'link-btn', onclick: () => editBudget(sec) }, 'Edit')),
    h('div', { class: 'budget-line' }, line),
    h('div', { class: 'budget-bar' }, h('span', { style: { width: `${Math.min(100, Math.round(pct * 100))}%` } })),
    h('div', { class: 'budget-sub' }, `${money(spent)} spent${daily ? `  ·  ${daily}` : ''}`));
}
const catBudgetsOf = (sec) => store.get('sections', sec.id)?.catBudgets || {};
function editBudget(sec) {
  let v = String(budgetOf(sec) || '');
  const cats = { ...catBudgetsOf(sec) };
  sheet('Budget', h('div', { class: 'form' },
    h('label', {}, 'Whole month', h('input', { value: v, inputmode: 'decimal', placeholder: 'e.g. 1500', oninput: (e) => { v = e.target.value.replace(/[^\d.]/g, ''); } })),
    h('p', { class: 'job-hint' }, 'Optional: a limit for any category. Leave blank for no limit.'),
    h('div', { class: 'cat-budget-grid' }, CATEGORIES.filter((c) => c !== 'Subscriptions').map((c) => h('label', {}, c,
      h('input', { value: cats[c] ? String(cats[c]) : '', inputmode: 'decimal', placeholder: 'No limit', oninput: (e) => { const n = Number(e.target.value.replace(/[^\d.]/g, '')); if (n) cats[c] = n; else delete cats[c]; } }))))), {
    actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', run: () => { store.put('sections', { id: sec.id, budget: Number(v) || 0, catBudgets: cats }); bus.rerender(); } }],
  });
}
// After a purchase is logged: heads up at 80% and when you go over.
export function budgetWarn(sec, before, after, rec) {
  if (rec) {
    const lim = catBudgetsOf(sec)[catOf(rec)];
    if (lim) {
      const m = (rec.date || '').slice(0, 7);
      const spent = of(sec.id, 'buy').filter((b) => (b.date || '').startsWith(m) && catOf(b) === catOf(rec)).reduce((t, b) => t + (Number(b.amount) || 0), 0);
      const prev = spent - (Number(rec.amount) || 0);
      if (prev < lim && spent >= lim) { toast(`Over your ${catOf(rec)} budget by ${money(spent - lim)}`); return; }
    }
  }
  const budget = budgetOf(sec);
  if (!budget) return;
  if (before < budget && after >= budget) toast(`Over your monthly budget by ${money(after - budget)}`);
  else if (before < budget * 0.8 && after >= budget * 0.8) toast(`Heads up: ${money(budget - after)} left in your budget this month`);
}
export const spentThisMonth = (sec) => monthSpent(sec.id, D.todayKey().slice(0, 7));

export function renderMoney(host, sec, { compact = false } = {}) {
  tidyMoney(sec);
  if (compact) { host.append(summary(sec)); return; }
  const tabs = h('div', { class: 'seg' });
  const body = h('div', {});
  const addBtn = h('span', {});
  const draw = () => {
    fill(addBtn, h('div', { class: 'head-btns' },
      state.tab === 'spending' ? h('button', { class: 'btn', onclick: () => autoLogSheet() }, 'Auto-log') : null,
      state.tab === 'spending' ? h('button', { class: 'btn', onclick: () => importStatement(sec) }, 'Import statement') : null,
      h('button', { class: 'btn primary', onclick: () => (state.tab === 'subs' ? editSub(sec) : state.tab === 'goals' ? editGoal(sec) : editBuy(sec)) }, state.tab === 'subs' ? 'Add a subscription' : state.tab === 'goals' ? 'Add a goal' : 'Add a purchase')));
    fill(tabs, [['spending', 'Spending'], ['subs', 'Subscriptions'], ['goals', 'Savings goals']].map(([k, l]) => h('button', { class: state.tab === k ? 'on' : '', onclick: () => { state.tab = k; try { localStorage.setItem('sp-money-tab', k); } catch {} draw(); } }, l)));
    fill(body, state.tab === 'subs' ? subs(sec) : state.tab === 'goals' ? goals(sec) : spending(sec));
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
  const catB = catBudgetsOf(sec);
  const byCat = CATEGORIES.map((c) => [c, buys.filter((b) => catOf(b) === c).reduce((t, b) => t + (Number(b.amount) || 0), 0)]).filter(([c, v]) => v > 0 || catB[c]).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...byCat.map(([c, v]) => Math.max(v, catB[c] || 0)));
  return h('div', { class: 'money-grid' },
    h('div', { class: 'money-side' },
      h('div', { class: 'month-step' },
        h('button', { class: 'icon-btn', 'aria-label': 'Previous month', onclick: () => { state.month = D.addMonths(state.month, -1); bus.rerender(); } }, icon('left')),
        h('h3', {}, D.fmtMonth(state.month)),
        h('button', { class: 'icon-btn', 'aria-label': 'Next month', onclick: () => { state.month = D.addMonths(state.month, 1); bus.rerender(); } }, icon('right'))),
      h('div', { class: 'big-total' }, money(total)),
      h('div', { class: 'total-l' }, 'spent this month'),
      budgetCard(sec, m),
      h('div', { class: 'cat-bars' }, byCat.map(([c, v]) => {
        const lim = catB[c];
        const over = lim && v > lim;
        return h('div', { class: `cat-row ${over ? 'over' : ''}`, title: lim ? `${money(v)} of ${money(lim)}` : money(v) },
          h('span', { class: 'cat-name' }, c),
          h('span', { class: 'cat-bar' }, h('span', { style: { width: `${Math.round(v / max * 100)}%` } }), lim ? h('i', { class: 'cat-limit', style: { left: `${Math.round(lim / max * 100)}%` } }) : null),
          h('span', { class: 'cat-amt' }, lim ? `${money(v)} / ${money(lim)}` : money(v)));
      })),
      subsBlock(sec, subsMonthly)),
    h('div', { class: 'money-list' }, buys.length ? buys.map((b) => h('button', { class: 'money-row', onclick: () => editBuy(sec, b) },
      h('span', { class: 'mr-date' }, b.date ? D.fmtShort(b.date) : ''),
      h('span', { class: 'mr-what' }, b.title || 'Purchase', h('span', { class: 'mr-cat' }, [catOf(b), b.card || null, b.source === 'email' ? 'from email' : b.source === 'text' ? 'from a text' : b.source === 'statement' ? 'from statement' : null].filter(Boolean).join('  ·  '))),
      h('span', { class: 'mr-amt' }, money(b.amount)))) : h('p', { class: 'collage-empty' }, 'Nothing logged this month.')));
}

function subsBlock(sec, mo) {
  const list = of(sec.id, 'sub').filter((s) => !s.cancelled).sort((a, b) => (nextRenewal(a) || '9').localeCompare(nextRenewal(b) || '9'));
  const soon = D.addDays(D.todayKey(), 7);
  return h('div', { class: 'subs-block' },
    h('div', { class: 'subs-block-head' }, h('h4', {}, 'Subscriptions'), h('span', {}, `${money(mo)} a month`)),
    list.length ? list.map((s) => { const nx = nextRenewal(s); return h('button', { class: 'subs-line', onclick: () => editSub(sec, s) },
      h('span', { class: 'sl-name' }, s.title || 'Subscription'),
      h('span', { class: `sl-when ${nx && nx <= soon ? 'soon' : ''}` }, nx ? `renews ${D.fmtShort(nx)}` : ''),
      h('span', { class: 'sl-amt' }, money(s.price))); })
      : h('p', { class: 'subs-empty' }, 'Subscription charges show up here on their own. You can also add them by hand.'));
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
        h('span', { class: `mr-date ${(nx && nx <= soon && !s.cancelled) || s.plan === 'cancel' ? 'soon' : ''}` }, s.cancelled ? 'Cancelled' : s.plan === 'cancel' && nx ? `Cancel by ${D.fmtShort(D.addDays(nx, -1))}` : nx ? `Renews ${D.fmtShort(nx)}` : ''),
        h('span', { class: 'mr-what' }, s.title || 'Subscription', h('span', { class: 'mr-cat' }, s.cycle || 'monthly')),
        h('span', { class: 'mr-amt' }, money(s.price)));
    }) : h('p', { class: 'collage-empty' }, 'Add Spotify, Netflix, iCloud and the rest to see what they cost you.')));
}

function editBuy(sec, b = null) {
  const f = { title: '', amount: '', category: 'Shopping', ...(b ? { category: catOf(b) } : {}), date: D.todayKey(), note: '', ...(b || {}) };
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
      const rec = { id: b?.id || store.uid(), section: sec.id, kind: 'buy', createdAt: b?.createdAt || Date.now(), title: f.title.trim(), amount: Number(f.amount), category: f.category, date: f.date, note: f.note };
      const before = spentThisMonth(sec);
      store.put('notes', rec);
      if (!b && rec.date.startsWith(D.todayKey().slice(0, 7))) budgetWarn(sec, before, spentThisMonth(sec), rec);
      if (f.category === 'Subscriptions') trackSub(sec, rec);
    } }] });
}

function editSub(sec, s = null) {
  const f = { title: '', price: '', cycle: 'monthly', renews: null, cancelled: false, plan: 'keep', ...(s || {}) };
  if (f.cancelled) f.plan = 'cancelled';
  const planRow = h('div', { class: 'stage-pick' });
  const PLANS = [['keep', 'Keep it'], ['cancel', 'Cancel before it renews'], ['cancelled', 'Already cancelled']];
  const drawPlan = () => fill(planRow, PLANS.map(([k, l]) => h('button', { class: f.plan === k ? 'on' : '', onclick: () => { f.plan = k; drawPlan(); } }, l)));
  drawPlan();
  const body = h('div', { class: 'form' },
    h('label', {}, 'Name', h('input', { value: f.title, placeholder: 'e.g. Spotify', oninput: (e) => { f.title = e.target.value; } })),
    h('label', {}, 'Price', h('input', { value: f.price, inputmode: 'decimal', placeholder: '0.00', oninput: (e) => { f.price = e.target.value.replace(/[^\d.]/g, ''); } })),
    h('label', {}, 'Billed', h('select', { onchange: (e) => { f.cycle = e.target.value; } }, ['weekly', 'monthly', 'yearly'].map((c) => h('option', { value: c, selected: f.cycle === c }, c)))),
    h('label', {}, 'Next renewal (or when a free trial ends)', dateButton(f.renews, (d) => { f.renews = d; }, { placeholder: 'Pick a day' })),
    h('div', { class: 'pick-field col' }, h('span', { class: 'pick-label' }, 'Plan'), planRow),
    h('p', { class: 'job-hint' }, 'Pick "Cancel before it renews" and you will get a reminder on your calendar 3 days before.'));
  sheet(s ? (s.title || 'Subscription') : 'Add a subscription', body, { actions: [
    s ? { label: 'Delete', run: async () => { if (!(await confirmSheet('Delete this subscription?', '', 'Delete'))) return false; syncCal(s.id, 'cancel', null); store.remove('notes', s.id); bus.rerender(); } } : { label: 'Cancel' },
    { label: 'Save', kind: 'primary', run: () => {
      if (!f.title.trim() || !Number(f.price)) { toast('Add a name and price'); return false; }
      const rec = store.put('notes', { id: s?.id || store.uid(), section: sec.id, kind: 'sub', createdAt: s?.createdAt || Date.now(), title: f.title.trim(), price: Number(f.price), cycle: f.cycle, renews: f.renews, cancelled: f.plan === 'cancelled', plan: f.plan });
      const nx = nextRenewal(rec);
      syncCal(rec.id, 'cancel', f.plan === 'cancel' && nx ? { date: D.addDays(nx, -3) < D.todayKey() ? D.todayKey() : D.addDays(nx, -3), summary: `Cancel ${rec.title} before it renews` } : null);
      bus.rerender();
    } }] });
}

function summary(sec) {
  const m = D.todayKey().slice(0, 7);
  const spent = monthSpent(sec.id, m);
  const active = of(sec.id, 'sub').filter((x) => !x.cancelled);
  const mo = active.reduce((t, x) => t + monthlyCost(x), 0);
  const soon = D.addDays(D.todayKey(), 7);
  const renewing = active.map((x) => [x, nextRenewal(x)]).filter(([, d]) => d && d <= soon).sort((a, b) => a[1].localeCompare(b[1]));
  const recent = of(sec.id, 'buy').sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 3);
  return h('div', { class: 'money-dash' },
    budgetCard(sec, m, { compact: true }),
    h('div', { class: 'job-summary' },
      h('div', { class: 'job-stat' }, h('div', { class: 'job-stat-n' }, money(spent)), h('div', { class: 'job-stat-l' }, 'Spent this month')),
      h('div', { class: 'job-stat' }, h('div', { class: 'job-stat-n' }, money(mo)), h('div', { class: 'job-stat-l' }, 'Subscriptions a month'))),
    renewing.length ? h('div', { class: 'dash-renew' }, renewing.map(([x, d]) => h('div', { class: 'subs-line static' }, h('span', { class: 'sl-name' }, x.title), h('span', { class: 'sl-when soon' }, `renews ${D.fmtShort(d)}`), h('span', { class: 'sl-amt' }, money(x.price))))) : null,
    of(sec.id, 'goal').length ? h('div', { class: 'dash-goals' }, of(sec.id, 'goal').slice(0, 2).map((g) => { const m = goalMath(g); return h('div', { class: 'subs-line static' }, h('span', { class: 'sl-name' }, g.title), h('span', { class: 'budget-bar proj-bar', style: { width: '80px', '--pc': '#6F9A74' } }, h('span', { style: { width: `${Math.round(m.pct * 100)}%`, background: '#6F9A74' } })), h('span', { class: 'sl-amt' }, `${Math.round(m.pct * 100)}%`)); })) : null,
    recent.length ? h('div', { class: 'dash-recent' }, recent.map((r) => h('div', { class: 'subs-line static' }, h('span', { class: 'sl-name' }, r.title || 'Purchase'), h('span', { class: 'sl-when' }, r.date ? D.fmtShort(r.date) : ''), h('span', { class: 'sl-amt' }, money(r.amount))))) : null);
}

// ---------- savings goals ----------
function goalMath(g) {
  const saved = Number(g.saved) || 0, target = Number(g.target) || 0;
  const left = Math.max(0, target - saved);
  const months = g.by ? Math.max(1, Math.ceil((D.parseKey(g.by) - D.parseKey(D.todayKey())) / (30.4 * 86400000))) : 0;
  return { saved, target, left, pct: target ? Math.min(1, saved / target) : 0, perMonth: months ? left / months : 0, months };
}
function goals(sec) {
  const list = of(sec.id, 'goal').sort((a, b) => (a.by || '9').localeCompare(b.by || '9'));
  if (!list.length) return h('p', { class: 'collage-empty' }, 'Saving for a trip, an emergency fund, a new iPad? Add a goal and see how much to set aside each month.');
  return h('div', { class: 'goal-grid' }, list.map((g) => {
    const m = goalMath(g);
    return h('div', { class: 'goal-card' },
      h('div', { class: 'goal-top' }, h('span', { class: 'goal-name' }, g.title || 'Goal'), h('button', { class: 'link-btn', onclick: () => editGoal(sec, g) }, 'Edit')),
      h('div', { class: 'budget-line' }, `${money(m.saved)} of ${money(m.target)}`),
      h('div', { class: 'budget-bar' }, h('span', { style: { width: `${Math.round(m.pct * 100)}%`, background: '#6F9A74' } })),
      h('div', { class: 'budget-sub' }, m.left <= 0 ? 'You did it.' : m.perMonth ? `Set aside about ${money(m.perMonth)} a month to reach it by ${D.fmtShort(g.by)}` : `${money(m.left)} to go`),
      h('div', { class: 'goal-add' },
        h('button', { class: 'btn sm', onclick: () => addToGoal(g) }, 'Add money')));
  }));
}
function addToGoal(g) {
  let v = '';
  sheet(`Add to ${g.title || 'goal'}`, h('div', { class: 'form' }, h('label', {}, 'How much did you put away?', h('input', { inputmode: 'decimal', placeholder: '50', oninput: (e) => { v = e.target.value.replace(/[^\d.]/g, ''); } }))), {
    actions: [{ label: 'Cancel' }, { label: 'Add', kind: 'primary', run: () => { const n = Number(v); if (!n) return false; store.put('notes', { id: g.id, saved: (Number(g.saved) || 0) + n }); toast(`Added ${money(n)}`); bus.rerender(); } }],
  });
}
function editGoal(sec, g = null) {
  const f = { title: '', target: '', saved: '', by: null, ...(g || {}) };
  sheet(g ? 'Edit goal' : 'New savings goal', h('div', { class: 'form' },
    h('label', {}, 'What for', h('input', { value: f.title, placeholder: 'e.g. Japan trip', oninput: (e) => { f.title = e.target.value; } })),
    h('label', {}, 'Goal amount', h('input', { value: f.target, inputmode: 'decimal', placeholder: '3000', oninput: (e) => { f.target = e.target.value.replace(/[^\d.]/g, ''); } })),
    h('label', {}, 'Saved so far', h('input', { value: f.saved, inputmode: 'decimal', placeholder: '0', oninput: (e) => { f.saved = e.target.value.replace(/[^\d.]/g, ''); } })),
    h('label', {}, 'By when (optional)', dateButton(f.by, (d) => { f.by = d; }, { placeholder: 'Pick a day' }))), {
    actions: [
      g ? { label: 'Delete', run: async () => { if (!(await confirmSheet('Delete this goal?', '', 'Delete'))) return false; store.remove('notes', g.id); bus.rerender(); } } : { label: 'Cancel' },
      { label: 'Save', kind: 'primary', run: () => {
        if (!f.title.trim() || !Number(f.target)) { toast('Add a name and an amount'); return false; }
        store.put('notes', { id: g?.id || store.uid(), section: sec.id, kind: 'goal', createdAt: g?.createdAt || Date.now(), title: f.title.trim(), target: Number(f.target), saved: Number(f.saved) || 0, by: f.by });
        bus.rerender();
      } }],
  });
}
export const goalsOf = (sid) => of(sid, 'goal');
export { goalMath };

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
