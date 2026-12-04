// Clients: who you work with, what they want, and the work you can show in your portfolio.
// Everything is handwritten. Notes link to the people at the client, to projects and to days.
import { h, fill, sheet, confirmSheet, dateButton, toast } from '../ui.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { icon } from '../icons.js';
import { inkPad } from './inkpad.js';
import { inkPreview } from '../ink.js';
import { bus } from '../bus.js';
import { filesStrip, filesFor, openFilesSheet } from './files.js';
import { briefCount, BRIEF } from './ideaflow.js';
import { projLabel } from '../projlabel.js';

export const CLIENT_STATUS = ['Prospective', 'Active', 'Wrapped'];
const statusOf = (c) => (c.status === 'Lead' ? 'Prospective' : c.status || 'Active');
const COLORS = ['#7A1F2E', '#5B6C8F', '#C9536B', '#8C6A5D', '#6A2463', '#6F9A74', '#E0A458', '#D9849A'];
// what you write down from them, one handwritten area each
const CLIENT_BRIEF = [
  ['overview', 'The ask', 'What they came to you for, in a sentence or two', 160],
  ['reqs', 'Requirements', 'Must-haves, sizes, formats, quantities, colors, wording', 340],
  ['deliver', 'Deliverables', 'Exactly what you hand over', 220],
  ['timeline', 'Timeline and key dates', 'Kickoff, drafts, proofs, print, event day, final due', 280],
  ['budget', 'Budget and quote', 'What they can spend, what you quoted, deposit, payments', 160],
  ['style', 'Style and references', 'Vibe, colors, fonts, inspo they shared, what they hate', 240],
  ['feedback', 'Feedback and revisions', 'Rounds, changes asked for, what was approved', 280],
];
const PORTFOLIO = [['problem', 'The problem', 200], ['did', 'What I did', 300], ['result', 'The result', 200]];
const state = { open: null, filter: localStorage.getItem('sp-client-filter') || 'Active', biz: localStorage.getItem('sp-client-biz') || 'freelance' };
// two businesses, each with its own clients
export const BIZ = [
  { id: 'freelance', name: 'Freelance design', short: 'Freelance', ico: 'folder' },
  { id: 'aure', name: 'The Aure Edit', short: 'Aure Edit', ico: 'star', note: 'Event branding and stationery' },
];
const bizOf = (c) => c.biz || 'freelance';

const clientsSec = () => store.all('sections').find((s) => s.type === 'clients' && !s.deleted);
export const clientsOf = () => store.all('notes').filter((n) => n.kind === 'client').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
const notesOf = (cid) => store.all('notes').filter((n) => n.kind === 'cnote' && n.client === cid).sort((a, b) => (b.day || '').localeCompare(a.day || '') || (b.createdAt || 0) - (a.createdAt || 0));
const peopleOf = (cid) => store.all('notes').filter((n) => n.kind === 'contact' && n.client === cid).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
const projectsFor = (cid) => store.all('notes').filter((n) => n.kind === 'project' && n.client === cid);
export const clientNotesOn = (day) => store.all('notes').filter((n) => n.kind === 'cnote' && n.day === day);

// a name: the handwriting, shrunk into a line
function inkLabel(inkId, fallback, { w = 180, maxH = 30 } = {}) {
  const t = store.get('ink', inkId);
  const c = t?.strokes?.length ? inkPreview(t.strokes, w, { maxH, maxScale: 0.6 }) : null;
  if (c) c.classList.add('ink-label');
  return c || h('span', { class: 'ink-label-empty' }, fallback);
}
export const clientLabel = (c, o) => (c.name ? h('span', { class: 'client-typed' }, c.name) : inkLabel(`client:${c.id}:name`, 'Unnamed client', o));
const personLabel = (p, o) => inkLabel(`contact:${p.id}:name`, 'Someone', o);

export function renderClients(host, sec, { compact = false } = {}) {
  const jump = localStorage.getItem('sp-client-open');
  if (jump) { localStorage.removeItem('sp-client-open'); state.open = jump; }
  const c = state.open && store.get('notes', state.open);
  if (c && c.kind === 'client' && !compact) { host.append(clientPage(sec, c)); return; }
  state.open = null;
  const everyone = clientsOf();
  const all = everyone.filter((x) => bizOf(x) === state.biz);
  const shown = state.filter === 'All' ? all : state.filter === 'Portfolio' ? all.filter((x) => x.portfolio) : all.filter((x) => statusOf(x) === state.filter);
  const seg = h('div', { class: 'seg' }, ['Prospective', 'Active', 'Wrapped', 'Portfolio', 'All'].map((f) => {
    const n = f === 'All' ? all.length : f === 'Portfolio' ? all.filter((x) => x.portfolio).length : all.filter((x) => statusOf(x) === f).length;
    return h('button', { class: state.filter === f ? 'on' : '', onclick: () => { state.filter = f; try { localStorage.setItem('sp-client-filter', f); } catch {} bus.rerender(); } }, f, n ? h('b', { class: 'seg-n' }, String(n)) : null);
  }));
  const bizTabs = h('div', { class: 'proj-flow' }, BIZ.map((b) => {
    const n = everyone.filter((x) => bizOf(x) === b.id).length;
    return h('button', { class: state.biz === b.id ? 'on' : '', onclick: () => { state.biz = b.id; try { localStorage.setItem('sp-client-biz', b.id); } catch {} bus.rerender(); } }, icon(b.ico, 17), compact ? b.short : b.name, n ? h('b', {}, String(n)) : null);
  }));
  const bizInfo = BIZ.find((b) => b.id === state.biz);
  host.append(h('div', { class: 'clients-view' },
    bizTabs,
    !compact && bizInfo.note ? h('p', { class: 'job-hint biz-note' }, bizInfo.note) : null,
    compact ? null : h('div', { class: 'sub-head' }, seg, h('button', { class: 'btn primary', onclick: () => newClient(sec) }, 'New client')),
    shown.length ? h('div', { class: 'client-grid' }, shown.map(card))
      : h('div', { class: 'collage-empty' }, h('p', {}, state.filter === 'Portfolio' ? 'Mark a client as a portfolio piece and it shows up here.' : 'Add a client to keep what they want, who you talk to and every meeting note in one place.'))));
}

function card(c) {
  const notes = notesOf(c.id);
  const last = notes[0]?.day;
  const projects = projectsFor(c.id).length;
  return h('button', { class: 'client-card', style: { '--pc': c.color || COLORS[0] }, onclick: () => { state.open = c.id; bus.rerender(); } },
    h('div', { class: 'client-card-top' }, h('span', { class: 'client-status' }, statusOf(c)), c.portfolio ? h('span', { class: 'client-star', title: 'Portfolio piece' }, icon('star', 16)) : null),
    h('div', { class: 'client-name' }, clientLabel(c, { w: 220, maxH: 44 })),
    h('div', { class: 'client-meta' },
      h('span', {}, `${notes.length} note${notes.length === 1 ? '' : 's'}`),
      projects ? h('span', {}, `${projects} project${projects === 1 ? '' : 's'}`) : null,
      last ? h('span', {}, `Last ${D.fmtShort(last)}`) : null));
}

function newClient(sec) {
  const n = clientsOf().filter((x) => bizOf(x) === state.biz).length;
  const c = store.put('notes', { id: store.uid(), section: sec.id, kind: 'client', biz: state.biz, status: 'Active', color: COLORS[n % COLORS.length], createdAt: Date.now() });
  state.open = c.id;
  try { localStorage.setItem(`sp-client-tab-${c.id}`, 'brief'); } catch {}
  bus.rerender();
}

// A client page is a profile card on the left and a timeline of every note on the right.
function clientPage(sec, c) {
  const save = (f) => { Object.assign(c, f); store.put('notes', { id: c.id, ...f }, { quiet: true }); };
  const back = () => { state.open = null; bus.rerender(); };
  const rerender = () => bus.rerender();
  const pick = (opts, cur, onPick, cls = '') => {
    const row = h('div', { class: `cl-pick ${cls}` });
    const draw = (v) => fill(row, opts.map(([k, l]) => h('button', { class: v === k ? 'on' : '', onclick: () => { onPick(k); draw(k); } }, l)));
    draw(cur);
    return row;
  };
  const star = h('button', { class: `btn pf-toggle ${c.portfolio ? 'on' : ''}` });
  const drawStar = () => { fill(star, [icon('star', 16), c.portfolio ? 'Portfolio piece' : 'Add to portfolio']); star.classList.toggle('on', !!c.portfolio); };
  star.onclick = () => { save({ portfolio: !c.portfolio }); drawStar(); toast(c.portfolio ? 'Marked as a portfolio piece' : 'Taken off the portfolio list'); };
  drawStar();
  const colorRow = h('div', { class: 'proj-colors' });
  const drawColors = () => fill(colorRow, COLORS.map((col) => h('button', { class: `pillar-dot ${c.color === col ? 'sel' : ''}`, style: { background: col }, 'aria-label': 'Client color', onclick: () => { save({ color: col }); page.style.setProperty('--pc', col); drawColors(); } })));
  drawColors();
  const fit = (el) => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; };
  const namePad = h('textarea', { class: 'client-name-input', rows: 1, placeholder: 'Client or company name', 'aria-label': 'Client or company name', oninput: (e) => { fit(e.target); save({ name: e.target.value.replace(/\s+/g, ' ').trim() }); } });
  namePad.value = c.name || '';
  queueMicrotask(() => fit(namePad));
  const people = peopleOf(c.id), projects = projectsFor(c.id), files = filesFor({ owner: c.id }).length;
  const mini = (title, items, addLabel, onAdd) => h('div', { class: 'cp-mini' },
    h('div', { class: 'cp-mini-head' }, h('span', { class: 'cp-mini-title' }, title), h('button', { class: 'link-btn', onclick: onAdd }, `+ ${addLabel}`)),
    items.length ? items : h('span', { class: 'ink-label-empty' }, 'None yet'));
  const profile = h('aside', { class: 'client-profile' },
    h('div', { class: 'cp-avatar' }, icon(BIZ.find((b) => b.id === bizOf(c)).ico, 20)),
    namePad,
    pick(BIZ.map((b) => [b.id, b.short]), bizOf(c), (k) => { save({ biz: k }); state.biz = k; try { localStorage.setItem('sp-client-biz', k); } catch {} }),
    pick(CLIENT_STATUS.map((x) => [x, x]), statusOf(c), (k) => save({ status: k })),
    colorRow,
    star,
    mini('People', people.map((p) => h('button', { class: 'cp-person', onclick: () => editPerson(p, rerender) }, icon('user', 15), personLabel(p, { w: 150, maxH: 24 }))), 'Add', () => { const p = store.put('notes', { id: store.uid(), section: c.section, kind: 'contact', client: c.id, createdAt: Date.now() }); editPerson(p, rerender); }),
    mini('Projects', projects.map((p) => h('button', { class: 'cp-person', onclick: () => { localStorage.setItem('sp-proj-open', p.id); bus.navigate(p.section); } }, icon('folder', 15), projLabel(p, { w: 150, maxH: 24 }), h('span', { class: 'cp-status' }, p.status || 'Active'))), 'New', () => newProjectFor(c)),
    h('button', { class: 'cp-files', onclick: () => openFilesSheet({ owner: c.id, section: sec.id }, 'Client files') }, icon('clip', 16), files ? `${files} file${files === 1 ? '' : 's'}` : 'Add files'));
  const page = h('div', { class: 'client-page2', style: { '--pc': c.color || COLORS[0] } },
    h('div', { class: 'proj-top' },
      h('button', { class: 'btn', onclick: back }, icon('left', 16), ` ${BIZ.find((b) => b.id === bizOf(c)).short} clients`),
      h('div', { class: 'head-btns' },
        h('button', { class: 'btn', onclick: async () => {
          if (!(await confirmSheet('Delete this client?', 'Their notes and people go too. Linked projects stay.', 'Delete'))) return;
          for (const n of store.all('notes').filter((x) => x.client === c.id)) { if (n.kind === 'project') store.put('notes', { id: n.id, client: null }); else store.remove('notes', n.id); }
          store.remove('notes', c.id);
          back();
        } }, 'Delete'))),
    h('div', { class: 'client-split' }, profile, mainArea(sec, c)));
  return page;
}

function mainArea(sec, c) {
  let tab = localStorage.getItem(`sp-client-tab-${c.id}`) || 'brief';
  if (!['timeline', 'brief', 'portfolio'].includes(tab)) tab = tab === 'notes' ? 'timeline' : 'brief';
  const nav = h('div', { class: 'client-nav' });
  const body = h('div', { class: 'client-main-body' });
  const draw = () => {
    fill(nav, [['brief', 'Brief and requirements', 'list'], ['timeline', 'Meeting notes', 'note'], ['portfolio', 'Portfolio', 'star']].map(([k, l, ic]) =>
      h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; try { localStorage.setItem(`sp-client-tab-${c.id}`, k); } catch {} draw(); } }, icon(ic, 16), l)));
    if (tab === 'timeline') fill(body, timeline(c, draw));
    else if (tab === 'brief') fill(body, clientBrief(c));
    else fill(body, portfolioTab(c, draw));
  };
  draw();
  return h('section', { class: 'client-main' }, nav, body);
}

export const clientBriefCount = (id) => CLIENT_BRIEF.filter(([k]) => store.get('ink', `cbrief:${id}:${k}`)?.strokes?.length).length;
function clientBrief(c) {
  const count = h('span', { class: 'brief-count' });
  const upd = () => { count.textContent = `${clientBriefCount(c.id)} of ${CLIENT_BRIEF.length} filled in`; };
  upd();
  return h('div', { class: 'cbrief' },
    h('div', { class: 'brief-head' }, h('p', { class: 'job-hint' }, 'Everything they told you, written down once. Update it as things change.'), count),
    ...CLIENT_BRIEF.map(([k, label, hint, ht]) => {
      const pad = h('div', { class: 'job-strip lined' });
      queueMicrotask(() => inkPad(pad, `cbrief:${c.id}:${k}`, { logicalH: ht, grow: true, minH: ht, label, onChange: () => setTimeout(upd, 0) }));
      return h('div', { class: 'cbrief-block' }, h('div', { class: 'cbrief-label' }, h('span', { class: 'cbrief-title' }, label), h('span', { class: 'cbrief-hint' }, hint)), pad);
    }));
}

function editPerson(p, done) {
  const strip = (inkId, label, ht = 70) => { const pad = h('div', { class: 'job-strip lined' }); queueMicrotask(() => inkPad(pad, inkId, { logicalH: ht, grow: true, minH: ht, label })); return h('div', { class: 'job-field' }, h('span', { class: 'pick-label' }, label), pad); };
  sheet('Person', h('div', { class: 'person-card plain' },
    strip(`contact:${p.id}:name`, 'Name'),
    strip(`contact:${p.id}:role`, 'Role'),
    strip(`contact:${p.id}:reach`, 'How to reach them', 100)), {
    onClose: done,
    actions: [
      { label: 'Remove', kind: 'danger', run: async () => { if (!(await confirmSheet('Remove this person?', '', 'Remove'))) return false; store.remove('notes', p.id); } },
      { label: 'Done', kind: 'primary' },
    ],
  });
}

function newProjectFor(c) {
  const projSec = store.all('sections').find((s) => s.type === 'projects' && !s.deleted);
  if (!projSec) { toast('Add a Projects section first'); return; }
  const p = store.put('notes', { id: store.uid(), section: projSec.id, kind: 'project', name: '', status: 'Active', color: c.color, client: c.id, createdAt: Date.now() });
  try { localStorage.setItem(`sp-proj-tab-${p.id}`, 'brief'); localStorage.setItem('sp-proj-open', p.id); } catch {}
  bus.navigate(projSec.id);
}

// every note, newest first, on a line with the dates down the side
function timeline(c, redraw) {
  const list = notesOf(c.id);
  const add = () => { const n = store.put('notes', { id: store.uid(), section: c.section, kind: 'cnote', client: c.id, day: D.todayKey(), people: [], projects: [], createdAt: Date.now() }); openClientNote(n, redraw); };
  return h('div', { class: 'tl' },
    h('button', { class: 'tl-add', onclick: add }, h('span', { class: 'tl-dot add' }, icon('plus', 14)), h('span', {}, 'New note'), h('span', { class: 'tl-add-hint' }, 'after a call, meeting or email')),
    list.length ? list.map((n) => h('div', { class: 'tl-item' },
      h('span', { class: 'tl-dot' }),
      h('div', { class: 'tl-when' }, n.day ? D.fmtShort(n.day) : 'No date'),
      noteCard(n, redraw)))
      : h('p', { class: 'collage-empty tl-empty' }, 'Your notes will line up here, newest on top.'));
}

// ---------- notes ----------
function notesTab(c, redraw) {
  const list = notesOf(c.id);
  return h('div', { class: 'cnotes' },
    h('div', { class: 'cnotes-bar' },
      h('p', { class: 'job-hint' }, 'One note per call, meeting or email. Link the people and projects it was about.'),
      h('button', { class: 'btn primary', onclick: () => { const n = store.put('notes', { id: store.uid(), section: c.section, kind: 'cnote', client: c.id, day: D.todayKey(), people: [], projects: [], createdAt: Date.now() }); openClientNote(n, redraw); } }, 'New note')),
    list.length ? h('div', { class: 'cnote-list' }, list.map((n) => noteCard(n, redraw))) : h('p', { class: 'collage-empty' }, 'No notes yet. Tap New note after your next call.'));
}

function linksLine(n) {
  const people = (n.people || []).map((id) => store.get('notes', id)).filter((x) => x && !x.deleted);
  const projects = (n.projects || []).map((id) => store.get('notes', id)).filter((x) => x && !x.deleted);
  if (!people.length && !projects.length) return null;
  return h('div', { class: 'cnote-links' },
    ...people.map((p) => h('span', { class: 'cnote-link' }, icon('user', 14), personLabel(p, { w: 110, maxH: 20 }))),
    ...projects.map((p) => h('span', { class: 'cnote-link' }, icon('folder', 14), projLabel(p, { w: 110, maxH: 20, fallback: 'Project' }))));
}

function noteCard(n, redraw) {
  const prev = h('div', { class: 'cnote-ink' });
  const t = store.get('ink', `cnote:${n.id}`);
  if (t?.strokes?.length) queueMicrotask(() => { const cv = inkPreview(t.strokes, 640, { maxH: 140, maxScale: 0.6 }); if (cv) prev.append(cv); });
  else prev.append(h('span', { class: 'ink-label-empty' }, 'Nothing written yet'));
  return h('button', { class: 'cnote-card', onclick: () => openClientNote(n, redraw) },
    h('div', { class: 'cnote-date' }, n.day ? D.fmtFull(n.day) : 'No date'),
    linksLine(n), prev);
}

export function openClientNote(n, redraw) {
  const c = store.get('notes', n.client);
  const save = (f) => { Object.assign(n, f); store.put('notes', { id: n.id, ...f }, { quiet: true }); };
  const chips = (label, items, key, lab) => {
    const row = h('div', { class: 'chip-row' });
    const draw = () => fill(row, items.length ? items.map((x) => h('button', { class: `pick ${(n[key] || []).includes(x.id) ? 'on' : ''}`, onclick: () => {
      const cur = new Set(n[key] || []); cur.has(x.id) ? cur.delete(x.id) : cur.add(x.id); save({ [key]: [...cur] }); draw();
    } }, lab(x))) : h('span', { class: 'job-hint' }, key === 'people' ? 'Add people in the People tab.' : 'No projects yet.'));
    draw();
    return h('div', { class: 'job-field' }, h('span', { class: 'pick-label' }, label), row);
  };
  const projects = [...projectsFor(n.client), ...store.all('notes').filter((p) => p.kind === 'project' && p.client !== n.client && (p.status || 'Active') !== 'Done')];
  const pad = h('div', { class: 'cnote-pad paper-lined' });
  const body = h('div', { class: 'cnote-editor' },
    h('div', { class: 'cnote-row' },
      c ? h('span', { class: 'cnote-client' }, clientLabel(c, { w: 160, maxH: 28 })) : null,
      dateButton(n.day || null, (d) => save({ day: d }), { placeholder: 'Pick a day' })),
    chips('People', peopleOf(n.client), 'people', (p) => personLabel(p, { w: 120, maxH: 22 })),
    chips('Projects', projects, 'projects', (p) => projLabel(p, { w: 120, maxH: 22, fallback: 'Untitled project' })),
    pad);
  queueMicrotask(() => inkPad(pad, `cnote:${n.id}`, { logicalH: 1100, grow: true, minH: 1100, label: 'Client note' }));
  sheet('Client note', body, {
    wide: true,
    onClose: () => { redraw?.(); bus.rerender(); },
    actions: [
      { label: 'Delete', kind: 'danger', run: async () => { if (!(await confirmSheet('Delete this note?', 'It goes to Recently deleted.', 'Delete'))) return false; store.remove('notes', n.id); } },
      c ? { label: 'Open client', run: () => { localStorage.setItem('sp-client-open', c.id); localStorage.setItem(`sp-client-tab-${c.id}`, 'notes'); bus.navigate(c.section); } } : null,
      { label: 'Done', kind: 'primary' },
    ].filter(Boolean),
  });
}

// ---------- people ----------
function peopleTab(c, redraw) {
  const list = peopleOf(c.id);
  const strip = (inkId, label, ht = 70) => { const pad = h('div', { class: 'job-strip lined' }); queueMicrotask(() => inkPad(pad, inkId, { logicalH: ht, grow: true, minH: ht, label })); return h('div', { class: 'job-field' }, h('span', { class: 'pick-label' }, label), pad); };
  return h('div', { class: 'people' },
    h('div', { class: 'cnotes-bar' }, h('p', { class: 'job-hint' }, 'Everyone you deal with at this client. Link them to notes so you remember who said what.'),
      h('button', { class: 'btn primary', onclick: () => { store.put('notes', { id: store.uid(), section: c.section, kind: 'contact', client: c.id, createdAt: Date.now() }); redraw(); } }, 'Add person')),
    list.length ? h('div', { class: 'people-list' }, list.map((p) => h('div', { class: 'person-card' },
      strip(`contact:${p.id}:name`, 'Name'),
      strip(`contact:${p.id}:role`, 'Role'),
      strip(`contact:${p.id}:reach`, 'How to reach them'),
      h('button', { class: 'btn sm person-del', onclick: async () => { if (!(await confirmSheet('Remove this person?', '', 'Remove'))) return; store.remove('notes', p.id); redraw(); } }, 'Remove'))))
      : h('p', { class: 'collage-empty' }, 'No people yet.'));
}

// ---------- projects ----------
function projectsTab(c, redraw) {
  const list = projectsFor(c.id);
  const projSec = store.all('sections').find((s) => s.type === 'projects' && !s.deleted);
  const open = (p) => { localStorage.setItem('sp-proj-open', p.id); bus.navigate(p.section); };
  const others = store.all('notes').filter((p) => p.kind === 'project' && !p.client);
  return h('div', { class: 'client-projects' },
    h('div', { class: 'cnotes-bar' }, h('p', { class: 'job-hint' }, 'The work you do for this client. Each project keeps its own steps, brief and files.'),
      h('div', { class: 'head-btns' },
        others.length ? h('button', { class: 'btn', onclick: () => pickProject(c, others, redraw) }, 'Link a project') : null,
        projSec ? h('button', { class: 'btn primary', onclick: () => {
          const p = store.put('notes', { id: store.uid(), section: projSec.id, kind: 'project', name: '', status: 'Active', color: c.color, client: c.id, createdAt: Date.now() });
          try { localStorage.setItem(`sp-proj-tab-${p.id}`, 'brief'); } catch {}
          open(p);
        } }, 'New project for this client') : null)),
    list.length ? h('div', { class: 'cp-list' }, list.map((p) => h('button', { class: 'cp-row', style: { '--pc': p.color || c.color }, onclick: () => open(p) },
      h('span', { class: 'cp-name' }, projLabel(p, { maxH: 30 })), h('span', { class: 'cp-status' }, p.status || 'Active'), icon('right', 16))))
      : h('p', { class: 'collage-empty' }, 'No projects linked yet.'));
}
function pickProject(c, others, redraw) {
  const body = h('div', { class: 'cp-list' }, others.map((p) => h('button', { class: 'cp-row', onclick: () => { store.put('notes', { id: p.id, client: c.id }); ui.close(); redraw(); toast('Project linked'); } }, h('span', { class: 'cp-name' }, projLabel(p, { maxH: 30 })), h('span', { class: 'cp-status' }, p.status || 'Active'))));
  const ui = sheet('Link a project', body, { actions: [{ label: 'Cancel' }] });
}

// ---------- portfolio ----------
function portfolioTab(c, redraw) {
  const strip = ([k, label, ht]) => { const pad = h('div', { class: 'job-strip lined' }); queueMicrotask(() => inkPad(pad, `client:${c.id}:pf:${k}`, { logicalH: ht, grow: true, minH: ht, label })); return h('div', { class: 'job-field' }, h('span', { class: 'pick-label' }, label), pad); };
  return h('div', { class: 'brief' },
    h('p', { class: 'job-hint' }, c.portfolio ? 'This is on your portfolio list. Write the story while it is fresh.' : 'Could this be a case study? Tap Add to portfolio up top, then write the story here.'),
    ...PORTFOLIO.map(strip),
    h('p', { class: 'job-hint' }, 'Images and final files go in the Files tab.'));
}

// for the dashboard
export function miniClients() {
  const list = clientsOf().filter((c) => statusOf(c) !== 'Wrapped').slice(0, 5);
  return h('div', { class: 'proj-mini' }, list.length ? list.map((c) => h('button', { class: 'sl-row', onclick: () => { localStorage.setItem('sp-client-open', c.id); bus.navigate(c.section); } },
    h('span', { class: 'sl-name' }, clientLabel(c, { maxH: 28 })), h('span', { class: 'sl-meta' }, statusOf(c)))) : h('p', { class: 'job-hint' }, 'No clients yet.'));
}
