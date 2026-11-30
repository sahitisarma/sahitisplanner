// Projects: ongoing things with steps. Each project has a handwritten checklist of steps
// and a dotted notes page. The list shows how far along each one is.
import { h, fill, sheet, confirmSheet, dateButton, toast, debounce } from '../ui.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { icon } from '../icons.js';
import { checklistPage, usedRows } from './checklist.js';
import { inkPad } from './inkpad.js';
import { inkPreview } from '../ink.js';
import { bus } from '../bus.js';

export const PROJECT_STATUS = ['Active', 'Paused', 'Done'];
const COLORS = ['#C0283A', '#5B6C8F', '#8C6A5D', '#D9849A', '#7A1F2E', '#6F9A74', '#E0A458', '#9C4A5E'];
const state = { open: null, filter: localStorage.getItem('sp-proj-filter') || 'Active' };
const projectsOf = (sid) => store.all('notes').filter((n) => n.section === sid && n.kind === 'project')
  .sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || (b.createdAt || 0) - (a.createdAt || 0));

export function progressOf(p) {
  const rec = store.get('ink', `list:proj:${p.id}`);
  const rows = usedRows(rec);
  const done = rows.filter((r) => rec?.checked?.[r]).length;
  return { total: rows.length, done, pct: rows.length ? done / rows.length : 0 };
}

export function renderProjects(host, sec, { compact = false } = {}) {
  if (compact) { host.append(miniList(sec)); return; }
  const jump = localStorage.getItem('sp-proj-open');
  if (jump) { localStorage.removeItem('sp-proj-open'); state.open = jump; }
  const p = state.open && store.get('notes', state.open);
  if (p && p.section === sec.id) { host.append(projectPage(sec, p)); return; }
  state.open = null;
  const list = projectsOf(sec.id);
  const shown = state.filter === 'All' ? list : list.filter((x) => (x.status || 'Active') === state.filter);
  const tabs = h('div', { class: 'seg' }, ['Active', 'Paused', 'Done', 'All'].map((f) => h('button', { class: state.filter === f ? 'on' : '', onclick: () => { state.filter = f; try { localStorage.setItem('sp-proj-filter', f); } catch {} bus.rerender(); } },
    f === 'All' ? 'All' : `${f} ${list.filter((x) => (x.status || 'Active') === f).length}`)));
  host.append(h('div', { class: 'projects-view' },
    h('div', { class: 'sub-head' }, tabs, h('button', { class: 'btn primary', onclick: () => newProject(sec) }, 'New project')),
    shown.length ? h('div', { class: 'proj-grid' }, shown.map((x) => card(x))) : h('p', { class: 'collage-empty' }, state.filter === 'Active' ? 'Start a project to track its steps here.' : 'Nothing here.')));
}

function card(p) {
  const pr = progressOf(p);
  const title = store.get('ink', `proj:${p.id}:title`);
  const today = D.todayKey();
  const late = p.due && p.due < today && (p.status || 'Active') !== 'Done';
  const el = h('button', { class: 'proj-card', style: { '--pc': p.color || COLORS[0] }, onclick: () => { state.open = p.id; bus.rerender(); } },
    p.name ? h('div', { class: 'proj-name' }, p.name) : h('div', { class: 'proj-title-ink' }),
    !p.name && !title?.strokes?.length ? h('div', { class: 'proj-name faint' }, 'Untitled project') : null,
    h('div', { class: 'budget-bar proj-bar' }, h('span', { style: { width: `${Math.round(pr.pct * 100)}%` } })),
    h('div', { class: 'proj-meta' },
      h('span', {}, pr.total ? `${pr.done} of ${pr.total} steps` : 'No steps yet'),
      p.due ? h('span', { class: late ? 'late' : '' }, `${late ? 'Was due' : 'Due'} ${D.fmtShort(p.due)}`) : null));
  if (!p.name && title?.strokes?.length) queueMicrotask(() => { const t = inkPreview(title.strokes, 240, { maxH: 70, maxScale: 0.5 }); if (t) el.querySelector('.proj-title-ink')?.append(t); });
  return el;
}

function newProject(sec) {
  const n = projectsOf(sec.id).length;
  const p = store.put('notes', { id: store.uid(), section: sec.id, kind: 'project', name: '', status: 'Active', color: COLORS[n % COLORS.length], due: null, createdAt: Date.now() });
  state.open = p.id; state.filter = 'Active'; bus.rerender();
}

function projectPage(sec, p) {
  const save = (f) => { Object.assign(p, f); store.put('notes', { id: p.id, ...f }, { quiet: true }); };
  const back = () => { state.open = null; bus.rerender(); };
  const statusRow = h('div', { class: 'stage-pick' });
  const drawStatus = () => fill(statusRow, PROJECT_STATUS.map((st) => h('button', { class: (p.status || 'Active') === st ? 'on' : '', onclick: () => { save({ status: st }); drawStatus(); if (st === 'Done') toast('Nice work'); } }, st)));
  drawStatus();
  const colorRow = h('div', { class: 'proj-colors' });
  const drawColors = () => fill(colorRow, COLORS.map((c) => h('button', { class: `pillar-dot ${p.color === c ? 'sel' : ''}`, style: { background: c }, 'aria-label': 'Project color', onclick: () => { save({ color: c }); drawColors(); } })));
  drawColors();
  const titlePad = h('div', { class: 'proj-title-pad' });
  const pr = progressOf(p);
  const page = h('div', { class: 'proj-page', style: { '--pc': p.color || COLORS[0] } },
    h('div', { class: 'proj-top' },
      h('button', { class: 'btn', onclick: back }, icon('left', 16), ' All projects'),
      h('div', { class: 'head-btns' },
        h('button', { class: 'btn', onclick: async () => {
          if (!(await confirmSheet('Delete this project?', 'Its steps and notes go too.', 'Delete'))) return;
          store.remove('notes', p.id); ['title', 'notes'].forEach((k) => store.remove('ink', `proj:${p.id}:${k}`)); store.remove('ink', `list:proj:${p.id}`);
          back();
        } }, 'Delete'))),
    h('div', { class: 'proj-title-box' }, titlePad, h('span', { class: 'quick-tip' }, 'Write the project name')),
    h('div', { class: 'proj-settings' }, statusRow,
      dateButton(p.due || null, (d) => save({ due: d }), { placeholder: 'Add a due date' }),
      colorRow),
    h('div', { class: 'proj-cols' },
      h('div', {}, h('h3', { class: 'proj-h' }, 'Steps', h('span', { class: 'proj-count' }, pr.total ? `${pr.done} of ${pr.total} done` : '')),
        checklistPage(`list:proj:${p.id}`, { minRows: 30, label: 'Project steps' })),
      h('div', {}, h('h3', { class: 'proj-h' }, 'Notes'), h('div', { class: 'proj-notes paper-dots' }))));
  queueMicrotask(() => {
    inkPad(titlePad, `proj:${p.id}:title`, { logicalH: 110, label: 'Project name, handwritten' });
    const notes = page.querySelector('.proj-notes');
    if (notes) inkPad(notes, `proj:${p.id}:notes`, { logicalH: 1200, grow: true, minH: 1200, label: 'Project notes' });
  });
  return page;
}

function miniList(sec) {
  const list = projectsOf(sec.id).filter((x) => (x.status || 'Active') === 'Active').slice(0, 5);
  if (!list.length) return h('p', { class: 'collage-empty' }, 'No active projects.');
  return h('div', { class: 'proj-mini' }, list.map((p) => {
    const pr = progressOf(p);
    return h('button', { class: 'proj-mini-row', style: { '--pc': p.color || COLORS[0] }, onclick: () => { state.open = p.id; bus.navigate(sec.id); } },
      h('span', { class: 'sl-name proj-mini-name' }, p.name || (() => { const t = store.get('ink', `proj:${p.id}:title`); const c = t?.strokes?.length ? inkPreview(t.strokes, 160, { maxH: 34, maxScale: 0.3 }) : null; return c || 'Untitled project'; })()),
      h('span', { class: 'budget-bar proj-bar' }, h('span', { style: { width: `${Math.round(pr.pct * 100)}%` } })),
      h('span', { class: 'sl-when' }, pr.total ? `${pr.done}/${pr.total}` : p.due ? D.fmtShort(p.due) : ''));
  }));
}
