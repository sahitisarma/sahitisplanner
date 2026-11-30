// Dashboard overview: four small charts across the top.
// One hue per chart (magnitude only), thin bars with rounded ends, hover for exact values.
import { h } from '../ui.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import * as model from '../model.js';
import { bus } from '../bus.js';
import { CATEGORIES, catOf } from './money.js';
import { STAGES } from './board.js';
import { JOB_STAGES } from './jobs.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const money = (n) => `$${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const svg = (w, hgt) => { const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('viewBox', `0 0 ${w} ${hgt}`); s.setAttribute('class', 'ov-svg'); return s; };
const el = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
// a bar with a rounded top, flat on the baseline
function bar(x, y, w, hgt, color, tip) {
  const r = Math.min(4, w / 2, hgt);
  const d = hgt <= 0 ? '' : `M${x},${y + hgt} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + hgt} Z`;
  const g = el('g', { class: 'ov-bar' });
  if (d) g.append(el('path', { d, fill: color }));
  const hit = el('rect', { x: x - 1, y: 0, width: w + 2, height: y + hgt + 1, fill: 'transparent' });
  const t = el('title', {}); t.textContent = tip; hit.append(t); g.append(hit);
  return g;
}

function columns(values, labels, { color, height = 90, fmt = String, every = 1 }) {
  const W = 300, H = height, base = H - 18, top = 8;
  const max = Math.max(1, ...values);
  const n = values.length, gap = 2, bw = Math.max(2, (W - gap * (n - 1)) / n);
  const s = svg(W, H);
  s.append(el('line', { x1: 0, x2: W, y1: base + 0.5, y2: base + 0.5, class: 'ov-axis' }));
  values.forEach((v, i) => {
    const hh = Math.round((v / max) * (base - top));
    s.append(bar(i * (bw + gap), base - hh, bw, hh, color, `${labels[i]}: ${fmt(v)}`));
    if (i % every === 0) { const t = el('text', { x: i * (bw + gap) + bw / 2, y: H - 4, class: 'ov-tick', 'text-anchor': 'middle' }); t.textContent = labels[i].split(' ')[labels[i].split(' ').length - 1]; s.append(t); }
  });
  return s;
}

function rows(items, { color, fmt = String, go }) {
  const max = Math.max(1, ...items.map(([, v]) => v));
  return h('div', { class: 'ov-rows' }, items.map(([label, v]) => h(go ? 'button' : 'div', { class: `ov-row ${go ? 'tap' : ''}`, title: `${label}: ${fmt(v)}`, onclick: go ? (e) => { e.stopPropagation(); go(label); } : null },
    h('span', { class: 'ov-rl' }, label),
    h('span', { class: 'ov-rb' }, h('span', { style: { width: `${Math.max(v ? 3 : 0, Math.round((v / max) * 100))}%`, background: color } })),
    h('span', { class: 'ov-rv' }, fmt(v)))));
}

const card = (title, big, sub, chart, go) => h('div', { class: 'ov-card', role: 'button', tabindex: 0, onclick: go },
  h('div', { class: 'ov-title' }, title),
  big != null ? h('div', { class: 'ov-big' }, big) : null,
  sub ? h('div', { class: 'ov-sub' }, sub) : null,
  chart);

export function overview() {
  const today = D.todayKey();
  const secs = model.sections();
  const moneySec = secs.find((s) => s.type === 'money');
  const contentSec = secs.find((s) => s.type === 'content');
  const jobsSec = secs.find((s) => s.type === 'jobs');
  const notes = store.all('notes');
  const cards = [];

  if (moneySec) {
    const buys = notes.filter((n) => n.section === moneySec.id && n.kind === 'buy');
    const days = Array.from({ length: 30 }, (_, i) => D.addDays(today, i - 29));
    const perDay = days.map((d) => buys.filter((b) => b.date === d).reduce((t, b) => t + (Number(b.amount) || 0), 0));
    const month = today.slice(0, 7);
    const spent = buys.filter((b) => (b.date || '').startsWith(month)).reduce((t, b) => t + (Number(b.amount) || 0), 0);
    const budget = Number(store.get('sections', moneySec.id)?.budget) || 0;
    cards.push(card('Spending, last 30 days', money(spent), budget ? `${money(Math.max(0, budget - spent))} left of ${money(budget)} this month` : 'spent this month',
      columns(perDay, days.map((d) => D.fmtShort(d)), { color: '#8C6A5D', fmt: money, every: 7 }), () => bus.navigate(moneySec.id)));
    const byCat = CATEGORIES.map((c) => [c, buys.filter((b) => (b.date || '').startsWith(month) && catOf(b) === c).reduce((t, b) => t + (Number(b.amount) || 0), 0)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    cards.push(card('Where it went this month', null, byCat.length ? null : 'Nothing logged yet', byCat.length ? rows(byCat, { color: '#8C6A5D', fmt: money }) : null, () => bus.navigate(moneySec.id)));
  }

  // lines checked off on any list, by the day they were checked
  const week = Array.from({ length: 7 }, (_, i) => D.addDays(today, i - 6));
  const done = week.map(() => 0);
  for (const rec of store.all('ink')) {
    if (!rec.checked) continue;
    for (const d of Object.values(rec.checked)) { const i = week.indexOf(d); if (i >= 0) done[i]++; }
  }
  cards.push(card('Checked off this week', String(done.reduce((a, b) => a + b, 0)), 'tasks, chores and errands',
    columns(done, week.map((d) => D.DOW_SHORT[D.parseKey(d).getDay()]), { color: '#C0283A' }), () => bus.navigate('review')));

  const pipe = [];
  if (contentSec) {
    const posts = notes.filter((n) => n.section === contentSec.id && n.kind === 'idea' && (!n.role || n.role === 'post'));
    const wk = posts.filter((n) => n.date && n.date >= today && n.date <= D.addDays(today, 6) && n.stage !== 'Posted').length;
    pipe.push(h('div', { class: 'ov-half' }, h('div', { class: 'ov-sub2' }, `Content  ·  ${wk} this week`), rows(STAGES.map((s) => [s, posts.filter((n) => (n.stage || 'Idea') === s).length]), { color: '#C9536B', go: () => { localStorage.setItem('sp-content-tab', 'plan'); bus.navigate(contentSec.id); } })));
  }
  if (jobsSec) {
    const jobs = notes.filter((n) => n.section === jobsSec.id && n.kind === 'job');
    pipe.push(h('div', { class: 'ov-half' }, h('div', { class: 'ov-sub2' }, 'Job search'), rows(JOB_STAGES.map((s) => [s, jobs.filter((j) => (j.stage === 'Closed' ? 'Rejected' : j.stage || 'Saved') === s).length]), { color: '#5B6C8F', go: () => bus.navigate(jobsSec.id) })));
  }
  if (pipe.length) cards.push(card('Pipelines', null, null, h('div', { class: 'ov-pipes' }, pipe), null));

  return h('div', { class: 'overview' }, cards);
}
