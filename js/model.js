// Planner data model: defaults, palettes, fonts, and the task rules (rollover etc).
import * as store from './store.js';
import { todayKey, diffDays } from './dates.js';
import { migrateRows } from './rows.js';

// ---------- palettes pulled from the inspiration board ----------
export const PALETTES = {
  winner: {
    name: 'Winner', pattern: 'stripes',
    paper: '#FDF9F5', ink: '#3A1C22', line: '#F2E4E1', fill: '#F6ECE9', card: '#FFFFFF', muted: '#8B7074', backdrop: ['#F7D9E0', '#FDF2F4'],
    swatches: ['#C0283A', '#7A1F2E', '#E58FA5', '#B8868F', '#3A1C22', '#5B6C8F', '#D8B4A0', '#9A9693'],
    sections: { calendar: '#7A1F2E', todos: '#C0283A', errands: '#B8868F', tobuy: '#E58FA5', notes: '#D97F95', voice: '#A8506A' },
  },
  retro: {
    name: 'Modern Retro', pattern: 'checker',
    paper: '#FAF6EF', ink: '#2F2B27', line: '#ECE4D6', backdrop: ['#C9D3C0', '#E6DCCB'],
    swatches: ['#D9663F', '#7E9C76', '#E2A93B', '#6F8FB3', '#D98B9C', '#7A4B6B', '#A9A3CF', '#8A8F4A'],
    sections: { calendar: '#6F8FB3', todos: '#D9663F', errands: '#7E9C76', tobuy: '#E2A93B', notes: '#D98B9C', voice: '#7A4B6B' },
  },
  vibrant: {
    name: 'Vibrant', pattern: 'checker',
    paper: '#FBF4E6', ink: '#2B2320', line: '#E7D9C1', backdrop: ['#6F9A74', '#A9C4E2'],
    swatches: ['#E4572E', '#3E8E3E', '#EC6AA0', '#F39237', '#3D5DA8', '#7B1E2E', '#B9B4DE', '#F4C542'],
  },
  candy: {
    name: 'Candy Stripe', pattern: 'stripes',
    paper: '#FCF5EA', ink: '#3A1219', line: '#EED9CF', backdrop: ['#F4B6C2', '#B3263A'],
    swatches: ['#B3263A', '#7B1E2E', '#F4B6C2', '#E87A5D', '#F2C14E', '#5C7F4E', '#6C8EBF', '#2F2A44'],
  },
  pistachio: {
    name: 'Pistachio Pink', pattern: 'wobble',
    paper: '#FDF6EF', ink: '#2F3524', line: '#E9DCCD', backdrop: ['#F7CAD5', '#779A55'],
    swatches: ['#779A55', '#E78AA2', '#D9534F', '#F0A04B', '#4F7CAC', '#8E5BA6', '#3D4A2E', '#F2D16B'],
  },
  patchwork: {
    name: 'Papier Patchwork', pattern: 'patchwork',
    paper: '#FAF3E1', ink: '#2A2230', line: '#E8DCC4', backdrop: ['#BCB7E0', '#E8A0AC', '#EE8B3A', '#F5EDD6'],
    swatches: ['#EE8B3A', '#8E2C6B', '#D9415B', '#6A62B8', '#E8A0AC', '#5E8C4A', '#F2B33D', '#3B3355'],
  },
  dusty: {
    name: 'Dusty Blue', pattern: 'pinstripe',
    paper: '#F8F1E6', ink: '#4A2A24', line: '#E6D8C6', backdrop: ['#93A8BE', '#F3EADB', '#A0453A'],
    swatches: ['#A0453A', '#C9A24A', '#6E86A1', '#7F9C7A', '#D98A7A', '#5B4B7A', '#3E3A36', '#E0B7A8'],
  },
};

export const FONTS = {
  display: ['Cormorant Garamond', 'Playfair Display', 'Bodoni Moda', 'Fraunces', 'DM Serif Display', 'Gloock', 'Shrikhand'],
  body: ['Inter', 'DM Sans', 'Outfit', 'Fraunces', 'Space Grotesk', 'Caveat', 'Patrick Hand', 'Kalam', 'Gaegu'],
};
export const FONT_SIZES = [14, 16, 18, 20, 24, 28];
export const PAPERS = ['blank', 'lined', 'dotted', 'grid'];

export const SECTION_TYPES = {
  calendar: { label: 'Calendar', icon: '◷' },
  todos: { label: 'To-Dos', icon: '☑' },
  errands: { label: 'Errands', icon: '➜' },
  tobuy: { label: 'To Buy', icon: '◍' },
  notes: { label: 'Notes', icon: '✎' },
  voice: { label: 'Voice Notes', icon: '◉' },
  list: { label: 'List', icon: '☰' },
  board: { label: 'Post-its', icon: '▢' },
  content: { label: 'Content', icon: '✦' },
  jobs: { label: 'Job Search', icon: '◇' },
  money: { label: 'Finances', icon: '$' },
  projects: { label: 'Projects', icon: '◧' },
};

const DEFAULT_SECTIONS = [
  { id: 'calendar', type: 'calendar', name: 'Calendar', color: '#7A1F2E' },
  { id: 'todos', type: 'todos', name: 'To-Dos', color: '#C0283A' },
  { id: 'errands', type: 'errands', name: 'Errands', color: '#B8868F' },
  { id: 'tobuy', type: 'tobuy', name: 'To Buy', color: '#E58FA5' },
  { id: 'notes', type: 'notes', name: 'Notes', color: '#D97F95' },
  { id: 'voice', type: 'voice', name: 'Voice Notes', color: '#A8506A' },
];

const NEW_SECTIONS = [
  { id: 'content', type: 'content', name: 'Content', color: '#C9536B' },
  { id: 'jobs', type: 'jobs', name: 'Job Search', color: '#5B6C8F' },
  { id: 'money', type: 'money', name: 'Finances', color: '#8C6A5D' },
  { id: 'chores', type: 'list', name: 'Chores', color: '#9C4A5E' },
  { id: 'projects', type: 'projects', name: 'Projects', color: '#5E7A6B' },
  { id: 'clients', type: 'clients', name: 'Clients', color: '#6A2463' },
];

export const DEFAULT_SETTINGS = {
  palette: 'winner',
  fontDisplay: 'Cormorant Garamond',
  fontBody: 'Inter',
  fontSize: 18,
  paper: 'lined',
  fingerDraw: false,
  favColors: ['#3A1C22', '#C0283A', '#7A1F2E', '#E58FA5', '#5B6C8F', '#9A9693'],
  penPresets: [
    { id: 'p1', tool: 'pen', color: '#3A1C22', w: 2, name: 'Fine ink' },
    { id: 'p2', tool: 'pen', color: '#C0283A', w: 3, name: 'Cherry red' },
    { id: 'p3', tool: 'hl', color: '#F3B7C6', w: 16, name: 'Pink highlight' },
  ],
  pen: { tool: 'pen', color: '#3A1C22', w: 2 },
  sectionStyles: {}, // sectionId -> {font,size,color,b,i}
  googleClientId: '',
  authServer: 'https://sahitis-planner-auth.sahitisarma.workers.dev', // always-connected server URL (see /server)
  hiddenCalendars: [],
  defaultCalendar: '',
  newTaskList: '', // Google Tasks list for new to-dos ('' = keep in planner only)
  hourStart: 7,
  hourEnd: 22,
};

export const DEFAULT_LAYOUT = {
  // Everything view: two pages like an open planner.
  left: ['calendar', 'content', 'money', 'projects'],
  right: ['todos', 'chores', 'errands', 'tobuy'],
  split: 0.48, // left page width share (landscape)
  sizes: {}, // panelId -> flex-grow weight
  collapsed: {}, // panelId -> true
};

export function settings() {
  return { ...DEFAULT_SETTINGS, ...(store.meta('settings', {}) || {}) };
}
export function saveSettings(patch, opts) {
  store.setMeta('settings', { ...(store.meta('settings', {}) || {}), ...patch }, opts);
}
export function layout() {
  return { ...DEFAULT_LAYOUT, ...(store.meta('layout', {}) || {}) };
}
export function saveLayout(patch) {
  store.setMeta('layout', { ...(store.meta('layout', {}) || {}), ...patch });
}

const OLD_DEFAULTS = ['#3D5DA8', '#E4572E', '#3E8E3E', '#F39237', '#EC6AA0', '#7B1E2E', '#6F8FB3', '#D9663F', '#7E9C76', '#E2A93B', '#D98B9C', '#7A4B6B'];

// Choosing a palette also recolors the built-in sections to match.
export function applyPalette(id) {
  const p = PALETTES[id];
  if (!p) return;
  saveSettings({ palette: id, favColors: [p.ink, ...p.swatches.filter((c) => c !== p.ink)].slice(0, 6) });
  for (const sec of sections({ includeHidden: true })) {
    const c = p.sections?.[sec.type] || p.swatches[(sec.order || 0) % p.swatches.length];
    if (c && sec.color !== c) store.put('sections', { id: sec.id, color: c });
  }
}

export function seed() {
  // Move older installs to the new look once
  if (!store.meta('local:migr-winner')) {
    const st = store.meta('settings', {}) || {};
    if (!st.palette || ['vibrant', 'retro'].includes(st.palette)) {
      store.setMeta('settings', { ...st, palette: 'winner', fontDisplay: 'Playfair Display', fontBody: 'Inter', pen: DEFAULT_SETTINGS.pen, favColors: DEFAULT_SETTINGS.favColors, penPresets: DEFAULT_SETTINGS.penPresets }, { silent: true });
      for (const sec of store.all('sections')) {
        const d = DEFAULT_SECTIONS.find((x) => x.id === sec.id);
        if (d && OLD_DEFAULTS.includes(sec.color)) store.put('sections', { id: sec.id, color: d.color }, { silent: true });
      }
    }
    store.setMeta('local:migr-winner', true, { silent: true });
  }
  // Headings moved to a thinner serif
  if (!store.meta('local:migr-cormorant')) {
    const st = store.meta('settings', {}) || {};
    if (!st.fontDisplay || st.fontDisplay === 'Playfair Display') store.setMeta('settings', { ...st, fontDisplay: 'Cormorant Garamond' }, { silent: true });
    store.setMeta('local:migr-cormorant', true, { silent: true });
  }
  // Voice Notes moved from gray to raspberry
  const voice = store.get('sections', 'voice');
  if (voice && voice.color === '#9A9693') store.put('sections', { id: 'voice', color: '#A8506A' }, { silent: true });
  if (!store.all('sections', true).length) {
    [...DEFAULT_SECTIONS, ...NEW_SECTIONS].forEach((s, i) => store.put('sections', { ...s, order: i, hidden: false }, { silent: true }));
    store.setMeta('local:migr-sections-nov', true, { silent: true });
  }
  // New sections: Post-its, Content, Job Search, Money (added once)
  if (!store.meta('local:migr-sections-nov')) {
    const have = store.all('sections', true);
    let order = have.reduce((m, x) => Math.max(m, x.order ?? 0), 0) + 1;
    const dup = (s) => have.some((x) => !x.deleted && (x.id === s.id || (s.id === 'chores' && /chore/i.test(x.name || '')) || (s.type !== 'list' && x.type === s.type)));
    for (const s of NEW_SECTIONS) if (!dup(s)) store.put('sections', { ...s, order: order++, hidden: false }, { silent: true });
    store.setMeta('local:migr-sections-nov', true, { silent: true });
  }
  // Money is now called Finances
  if (!store.meta('local:migr-finances')) {
    for (const sec of store.all('sections')) if (sec.type === 'money' && sec.name === 'Money') store.put('sections', { id: sec.id, name: 'Finances' });
    store.setMeta('local:migr-finances', true, { silent: true });
  }
  // Only one Chores list: if a second, empty one got added, remove it
  {
    const chores = store.all('sections').filter((x) => /^chores?$/i.test((x.name || '').trim()));
    if (chores.length > 1) {
      const used = (x) => store.get('ink', `list:${x.id}`)?.strokes?.length || store.all('items').some((i) => i.section === x.id);
      const keep = chores.find(used) || chores.find((x) => x.id !== 'chores') || chores[0];
      for (const x of chores) if (x.id !== keep.id && !used(x)) {
        store.remove('sections', x.id);
        const L = layout();
        saveLayout({ left: L.left.map((v) => (v === x.id ? keep.id : v)).filter((v, i, a) => a.indexOf(v) === i), right: L.right.map((v) => (v === x.id ? keep.id : v)).filter((v, i, a) => a.indexOf(v) === i) });
      }
    }
  }
  // Dashboard shows what matters most: chores and finances up top
  if (!store.meta('local:migr-dash-dec')) {
    const all = store.all('sections', true);
    let chores = all.find((x) => !x.deleted && /chore/i.test(x.name || ''));
    if (!chores) {
      const order = all.reduce((m, x) => Math.max(m, x.order ?? 0), 0) + 1;
      chores = store.put('sections', { id: 'chores', type: 'list', name: 'Chores', color: '#9C4A5E', order, hidden: false });
    } else if (chores.hidden) store.put('sections', { id: chores.id, hidden: false });
    if (!all.some((x) => x.type === 'projects' && !x.deleted)) store.put('sections', { id: 'projects', type: 'projects', name: 'Projects', color: '#5E7A6B', order: 999, hidden: false });
    const L = layout();
    const left = L.left.filter((x) => x !== chores.id && x !== 'money' && x !== 'projects');
    const right = L.right.filter((x) => x !== chores.id && x !== 'money' && x !== 'projects');
    left.splice(Math.min(1, left.length), 0, 'money', 'projects');
    const at = right.indexOf('todos');
    right.splice(at >= 0 ? at + 1 : 0, 0, chores.id);
    saveLayout({ left, right });
    // tabs follow the dashboard order
    const dash = [...left, ...right];
    const secs = store.all('sections').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    [...dash.map((d) => secs.find((x) => x.id === d)).filter(Boolean), ...secs.filter((x) => !dash.includes(x.id))]
      .forEach((x, k) => { if (x.order !== k) store.put('sections', { id: x.id, order: k }); });
    store.setMeta('local:migr-dash-dec', true, { silent: true });
  }
  // Checklists moved to college-ruled lines
  for (const rec of store.all('ink')) { const m = migrateRows(rec); if (m) store.replace('ink', { ...m, localDirty: true, updatedAt: Date.now() }, { silent: true }); }
  // Post-its folded into Content: they move to a "Post-its" board there, and the tab goes away
  // Clients section (added once, right after Projects)
  if (!store.meta('local:migr-clients')) {
    const all = store.all('sections', true);
    if (!all.some((x) => x.type === 'clients' && !x.deleted)) {
      const proj = all.find((x) => x.type === 'projects' && !x.deleted);
      const at = (proj?.order ?? 900) + 0.5;
      store.put('sections', { id: 'clients', type: 'clients', name: 'Clients', color: '#6A2463', order: at, hidden: false }, { silent: true });
    }
    store.setMeta('local:migr-clients', true, { silent: true });
  }
  if (!store.meta('local:migr-postits-content')) {
    const pi = store.get('sections', 'postits');
    const content = store.all('sections').find((x) => x.type === 'content');
    if (pi && content) {
      const notes = store.all('notes').filter((n) => n.section === 'postits' && n.kind === 'postit');
      if (notes.length) {
        notes.forEach((n, i) => store.put('notes', { id: n.id, section: content.id, kind: 'idea', role: 'note', board: 'postits', x: 200 + (i % 5) * 250, y: 200 + Math.floor(i / 5) * 260 }));
        const boards = content.boards || [{ id: 'main', name: 'Main board' }];
        if (!boards.some((b) => b.id === 'postits')) store.put('sections', { id: content.id, boards: [...boards, { id: 'postits', name: 'Post-its' }] });
      }
      store.put('sections', { id: 'postits', hidden: true });
      const L = layout();
      saveLayout({ left: L.left.filter((x) => x !== 'postits'), right: L.right.filter((x) => x !== 'postits') });
    }
    store.setMeta('local:migr-postits-content', true, { silent: true });
  }
  // Content shows up on the dashboard
  if (!store.meta('local:migr-dash-content')) {
    const content = store.all('sections').find((x) => x.type === 'content' && !x.hidden);
    const L = layout();
    if (content && !L.left.includes(content.id) && !L.right.includes(content.id)) {
      const left = [...L.left]; const at = left.indexOf('calendar');
      left.splice(at >= 0 ? at + 1 : 0, 0, content.id);
      saveLayout({ left });
    }
    store.setMeta('local:migr-dash-content', true, { silent: true });
  }
  if (!store.all('stores', true).length) {
    ['Target', 'Trader Joe’s', 'Pharmacy'].forEach((name, i) =>
      store.put('stores', { id: store.uid(), name, order: i }, { silent: true }));
  }
}

export function sections({ includeHidden = false } = {}) {
  return store.all('sections')
    .filter((s) => includeHidden || !s.hidden)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}
export function section(id) { return store.get('sections', id); }
export function sectionByType(type) { return sections({ includeHidden: true }).find((s) => s.type === type); }
export function sectionStyle(sectionId) {
  const s = settings();
  return { font: s.fontBody, size: s.fontSize, color: '', ...(s.sectionStyles[sectionId] || {}) };
}

// ---------- items (to-dos, errands, to-buy, custom lists) ----------
export function newItem(fields) {
  const siblings = store.all('items').filter((i) => i.section === fields.section && !i.parentId);
  return store.put('items', {
    id: store.uid(),
    title: '',
    ink: null,
    style: {},
    date: null, // planned day "YYYY-MM-DD" (drives rollover)
    due: null, // due date (stays visible when overdue)
    priority: 0,
    parentId: null,
    done: false,
    completedAt: null,
    rollover: true,
    store: null,
    order: (siblings.reduce((m, i) => Math.max(m, i.order ?? 0), 0) || 0) + 1,
    notes: '',
    createdAt: Date.now(),
    ...fields,
  });
}

export function setDone(item, done) {
  store.put('items', {
    id: item.id,
    done,
    completedAt: done ? todayKey() : null,
    gDirty: item.g ? true : undefined,
  });
}

export function children(id) {
  return store.all('items').filter((i) => i.parentId === id).sort(byOrder);
}
export const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);

// Rollover rule, computed (never copied), so an item can't duplicate:
//  - an unfinished item planned for an earlier day shows on every day from its
//    planned date up to today, until it is completed or rescheduled
//  - finished items show only on the day they were completed (history)
//  - items with rollover turned off stay on their own day
export function itemsForDay(sectionId, day, today = todayKey()) {
  return store.all('items').filter((i) => {
    if (i.parentId) return false;
    if (sectionId && i.section !== sectionId) return false;
    return showsOnDay(i, day, today);
  }).sort(dayOrder);
}
export function showsOnDay(i, day, today = todayKey()) {
  if (i.done) return i.completedAt === day;
  if (!i.date) return false;
  if (i.date === day) return true;
  if (i.rollover === false) return false;
  return i.date < day && day <= today;
}
export function carriedFrom(i, day) {
  if (!i.done && i.date && i.date < day) return diffDays(i.date, day);
  return 0;
}
export function isOverdue(i, today = todayKey()) {
  return !i.done && !!i.due && i.due < today;
}
function dayOrder(a, b) {
  if (a.done !== b.done) return a.done ? 1 : -1;
  if ((b.priority || 0) !== (a.priority || 0)) return (b.priority || 0) - (a.priority || 0);
  return byOrder(a, b);
}

// Main list of a section: everything unfinished, plus things finished in the last 2 days.
export function sectionItems(sectionId, today = todayKey()) {
  return store.all('items').filter((i) => {
    if (i.section !== sectionId || i.parentId) return false;
    if (!i.done) return true;
    return i.completedAt && diffDays(i.completedAt, today) <= 1;
  }).sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return byOrder(a, b);
  });
}

export function storesSorted() {
  return store.all('stores').sort(byOrder);
}
