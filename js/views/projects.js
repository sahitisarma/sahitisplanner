// Projects: ongoing things with steps. Each project has a handwritten checklist of steps
// and a dotted notes page. The list shows how far along each one is.
import { h, fill, sheet, confirmSheet, dateButton, toast, debounce } from '../ui.js';
import { linkedPagesRow } from './notes.js';
import { clientLabel } from './clients.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { icon } from '../icons.js';
import { checklistPage, usedRows } from './checklist.js';
import { inkPad } from './inkpad.js';
import { inkPreview } from '../ink.js';
import { bus } from '../bus.js';
import { collage } from './board.js';
import { filesStrip, filesFor } from './files.js';
import { copyInk, sendToContent, ensureProjectBoard, openContentBoard, contentSection, briefBlock, briefCount, copyBrief, removeBrief, BRIEF } from './ideaflow.js';
import { recognize } from '../ink.js';
import { projLabel } from '../projlabel.js';

export const PROJECT_STATUS = ['Active', 'Paused', 'Done'];
const ACTIVE_LIMIT = 3;
const activeCount = (sid) => store.all('notes').filter((n) => n.section === sid && n.kind === 'project' && (n.status || 'Active') === 'Active').length;
// you start too many things at once: past the limit, ask first
async function roomForOne(sid) {
  if (activeCount(sid) < ACTIVE_LIMIT) return true;
  return confirmSheet(`You already have ${ACTIVE_LIMIT} active projects`, 'Starting another usually means none of them get finished. Finish or pause one first, or start this anyway.', 'Start anyway', 'primary');
}
const ideaFoot = (n) => [(n.tags || []).join(', '), briefCount(n.id) ? `Brief ${briefCount(n.id)}/${BRIEF.length}` : ''].filter(Boolean).join('  ·  ');
const COLORS = ['#C0283A', '#5B6C8F', '#8C6A5D', '#D9849A', '#7A1F2E', '#6F9A74', '#E0A458', '#9C4A5E'];
const state = { open: null, filter: (() => { try { const v = JSON.parse(localStorage.getItem('sp-proj-filter2') || '["Active"]'); return new Set(v); } catch { return new Set(['Active']); } })(), view: localStorage.getItem('sp-proj-view') || 'projects' };
const projectsOf = (sid) => store.all('notes').filter((n) => n.section === sid && n.kind === 'project')
  .sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || (b.createdAt || 0) - (a.createdAt || 0));

export function progressOf(p) {
  const rec = store.get('ink', `list:proj:${p.id}`);
  const rows = usedRows(rec);
  const old = rec?.doneCount || 0; // steps finished on earlier days (cleared off the page)
  const done = rows.filter((r) => rec?.checked?.[r]).length + old;
  const total = rows.length + old;
  return { total, done, pct: total ? done / total : 0 };
}

export function renderProjects(host, sec, { compact = false } = {}) {
  if (compact) { host.append(miniList(sec)); return; }
  const vj = localStorage.getItem('sp-proj-view-jump');
  if (vj) { localStorage.removeItem('sp-proj-view-jump'); state.view = vj; state.open = null; }
  const jump = localStorage.getItem('sp-proj-open');
  if (jump) { localStorage.removeItem('sp-proj-open'); state.open = jump; }
  const p = state.open && store.get('notes', state.open);
  if (p && p.section === sec.id) { host.append(projectPage(sec, p)); return; }
  state.open = null;
  const list = projectsOf(sec.id);
  const shown = !state.filter.size ? list : list.filter((x) => state.filter.has(x.status || 'Active'));
  const ideas = store.all('notes').filter((n) => n.section === sec.id && n.kind === 'postit');
  const setView = (v) => { state.view = v; try { localStorage.setItem('sp-proj-view', v); } catch {} bus.rerender(); };
  const vtab = (k, label, ic, count) => h('button', { class: state.view === k ? 'on' : '', onclick: () => setView(k) }, icon(ic, 17), label, count ? h('b', {}, String(count)) : null);
  const views = h('div', { class: 'proj-flow proj-views' }, vtab('projects', 'Projects', 'folder', list.length), vtab('brainstorm', 'Brainstorm', 'board', ideas.length));
  if (state.view === 'brainstorm') {
    host.append(h('div', { class: 'projects-view' }, views,
      h('p', { class: 'job-hint' }, 'Dump every idea on a post-it. Open one to tag it and write the brief. Once the brief is filled in, tap Make it a project.'),
      collage(sec.id, 'postit', { handOnly: true, newLabel: 'New idea', empty: 'Nothing here yet. Tap New idea and write whatever is in your head.',
        extra: (n, save) => briefBlock(n, save), foot: ideaFoot,
        more: (n) => [
          { label: 'Make it a project', run: () => promote(sec, n) },
          { label: 'Send to Content', run: () => { toContent(n, 'main'); } },
        ] })));
    return;
  }
  const tabs = h('div', { class: 'seg' }, ['Active', 'Paused', 'Done', 'All'].map((f) => h('button', { class: (f === 'All' ? !state.filter.size : state.filter.has(f)) ? 'on' : '', onclick: () => {
    if (f === 'All') state.filter.clear(); else state.filter.has(f) ? state.filter.delete(f) : state.filter.add(f);
    try { localStorage.setItem('sp-proj-filter2', JSON.stringify([...state.filter])); } catch {} bus.rerender(); } },
    f === 'All' ? 'All' : `${f} ${list.filter((x) => (x.status || 'Active') === f).length}`)));
  host.append(h('div', { class: 'projects-view' }, views,
    h('div', { class: 'sub-head' }, tabs, h('button', { class: 'btn primary', onclick: () => newProject(sec) }, 'New project')),
    activeCount(sec.id) >= ACTIVE_LIMIT ? h('p', { class: 'job-hint limit-note' }, `${activeCount(sec.id)} active projects. That is your limit: finish or pause one before starting another. New ideas can wait in Brainstorm.`) : null,
    shown.length ? h('div', { class: 'proj-collage' }, shown.map((x) => card(x))) : h('p', { class: 'collage-empty' }, state.filter.has('Active') ? 'No projects yet. Make one from a brainstorm idea, or tap New project.' : 'Nothing here.')));
}

// brainstorm idea -> project. The idea's writing becomes the name and the first notes.
async function promote(sec, n) {
  if (briefCount(n.id) < 2 && !(await confirmSheet('The brief is pretty empty', 'Projects go better once the brief and plan are written down. Make it a project anyway?', 'Make it a project', 'primary'))) return false;
  if (!(await roomForOne(sec.id))) return false;
  const n0 = projectsOf(sec.id).length;
  const p = store.put('notes', { id: store.uid(), section: sec.id, kind: 'project', name: '', status: 'Active', color: COLORS[n0 % COLORS.length], due: null, createdAt: Date.now() });
  copyInk(`postit:${n.id}`, `proj:${p.id}:title`, { fitH: 100 });
  copyInk(`postit:${n.id}`, `proj:${p.id}:notes`);
  copyBrief(n.id, p.id); removeBrief(n.id);
  if (n.tags?.length) store.put('notes', { id: p.id, tags: n.tags });
  store.remove('notes', n.id); store.remove('ink', `postit:${n.id}`);
  state.open = p.id; state.view = 'projects'; state.filter.add('Active');
  try { localStorage.setItem('sp-proj-view', 'projects'); localStorage.setItem(`sp-proj-tab-${p.id}`, 'brief'); } catch {}
  toast('Now a project');
  return true;
}

function toContent(n, board) {
  const r = sendToContent(`postit:${n.id}`, { board, color: n.color });
  if (!r) { toast('Add a Content section first'); return; }
  toast('Sent to Content idea boards');
}

// Each project is a sticky note in its color, with your handwritten name.
function card(p) {
  const pr = progressOf(p);
  const title = store.get('ink', `proj:${p.id}:title`);
  const today = D.todayKey();
  const late = p.due && p.due < today && (p.status || 'Active') !== 'Done';
  const notes = store.all('notes').filter((n) => n.section === p.id && n.kind === 'postit').length;
  const el = h('button', { class: `proj-sticky ${(p.status || 'Active') === 'Done' ? 'done' : ''}`, style: { '--pc': p.color || COLORS[0] }, onclick: () => { state.open = p.id; bus.rerender(); } },
    p.name ? h('div', { class: 'proj-name' }, p.name) : h('div', { class: 'proj-title-ink' }),
    !p.name && !title?.strokes?.length ? h('div', { class: 'proj-name faint' }, 'Untitled project') : null,
    h('div', { class: 'proj-steps-line' },
      h('span', { class: 'proj-dots' }, Array.from({ length: Math.min(pr.total, 12) }, (_, i) => h('i', { class: i < Math.round((pr.done / Math.max(1, pr.total)) * Math.min(pr.total, 12)) ? 'on' : '' }))),
      h('span', {}, pr.total ? `${pr.done} of ${pr.total} steps` : 'No steps yet')),
    (p.tags?.length || briefCount(p.id)) ? h('div', { class: 'proj-tags' }, [(p.tags || []).join(', '), `Brief ${briefCount(p.id)}/${BRIEF.length}`].filter(Boolean).join('  ·  ')) : null,
    h('div', { class: 'proj-meta' },
      notes ? h('span', {}, `${notes} post-it${notes === 1 ? '' : 's'}`) : h('span', {}),
      p.due ? h('span', { class: late ? 'late' : '' }, `${late ? 'Was due' : 'Due'} ${D.fmtShort(p.due)}`) : null));
  if (!p.name && title?.strokes?.length) queueMicrotask(() => { const t = inkPreview(title.strokes, 260, { maxH: 110, maxScale: 0.9 }); if (t) el.querySelector('.proj-title-ink')?.append(t); });
  return el;
}

async function newProject(sec) {
  if (!(await roomForOne(sec.id))) return;
  const n = projectsOf(sec.id).length;
  const p = store.put('notes', { id: store.uid(), section: sec.id, kind: 'project', name: '', status: 'Active', color: COLORS[n % COLORS.length], due: null, createdAt: Date.now() });
  state.open = p.id; state.filter.add('Active');
  try { localStorage.setItem(`sp-proj-tab-${p.id}`, 'brief'); } catch {}
  bus.rerender();
}

function projectPage(sec, p) {
  const save = (f) => { Object.assign(p, f); store.put('notes', { id: p.id, ...f }, { quiet: true }); };
  const back = () => { state.open = null; bus.rerender(); };
  const statusRow = h('div', { class: 'stage-pick' });
  const drawStatus = () => fill(statusRow, PROJECT_STATUS.map((st) => h('button', { class: (p.status || 'Active') === st ? 'on' : '', onclick: async () => { if (st === 'Active' && (p.status || 'Active') !== 'Active' && !(await roomForOne(sec.id))) return; save({ status: st }); drawStatus(); if (st === 'Done') toast('Nice work'); } }, st)));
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
          removeBrief(p.id);
          for (const n of store.all('notes').filter((x) => x.section === p.id)) { store.remove('notes', n.id); store.remove('ink', `postit:${n.id}`); }
          back();
        } }, 'Delete'))),
    h('div', { class: 'proj-title-box' }, titlePad, h('span', { class: 'quick-tip' }, 'Write the project name')),
    linkedPagesRow(p.id),
    p.client && store.get('notes', p.client) ? h('button', { class: 'btn sm proj-client', onclick: () => { localStorage.setItem('sp-client-open', p.client); localStorage.setItem(`sp-client-tab-${p.client}`, 'projects'); bus.navigate(store.get('notes', p.client).section); } }, icon('users', 15), 'Client: ', clientLabel(store.get('notes', p.client), { w: 140, maxH: 22 })) : null,
    h('div', { class: 'proj-settings' }, statusRow,
      dateButton(p.due || null, (d) => save({ due: d }), { placeholder: 'Add a due date' }),
      colorRow),
    projTabs(p, pr));
  queueMicrotask(() => inkPad(titlePad, `proj:${p.id}:title`, { logicalH: 110, label: 'Project name, handwritten' }));
  return page;
}

// Each project can have its own idea board in Content
async function linkBoard(p) {
  const cs = contentSection();
  if (!cs) return null;
  if ((cs.boards || []).some((b) => b.id === p.id)) return cs;
  let name = p.name;
  if (!name) { try { name = (await recognize(store.get('ink', `proj:${p.id}:title`)?.strokes || [])).trim(); } catch {} }
  return ensureProjectBoard(p, name || 'Project board');
}
function contentTab(p) {
  const cs = contentSection();
  if (!cs) return h('p', { class: 'collage-empty' }, 'Add a Content section in Edit sections to plan posts from this project.');
  const has = (cs.boards || []).some((b) => b.id === p.id);
  const ideas = store.all('notes').filter((n) => n.section === cs.id && n.kind === 'idea' && n.board === p.id);
  const posts = ideas.filter((n) => n.role === 'post');
  const go = async () => {
    await linkBoard(p);
    if (!has && !ideas.length) sendToContent(`proj:${p.id}:title`, { board: p.id });
    openContentBoard(p.id); bus.navigate(cs.id);
  };
  return h('div', { class: 'proj-content' },
    h('p', { class: 'job-hint' }, has ? `This project has its own idea board in Content: ${ideas.length} card${ideas.length === 1 ? '' : 's'}, ${posts.length} post idea${posts.length === 1 ? '' : 's'}.` : 'Turn this project into content. You get an idea board with the project in the middle, then branch posts and hooks off it.'),
    posts.length ? h('div', { class: 'proj-content-list' }, posts.slice(0, 8).map((n) => h('div', { class: 'proj-content-row' }, h('span', {}, n.stage || 'Idea'), h('span', {}, n.date ? D.fmtShort(n.date) : 'No date')))) : null,
    h('button', { class: 'btn primary', onclick: go }, has ? 'Open its idea board' : 'Make content from this'),
    h('p', { class: 'job-hint' }, 'Post-its in this project have a Send to Content button too.'));
}

// Inside a project: a post-it wall, the steps, and a notes page
function projTabs(p, pr) {
  let tab = localStorage.getItem(`sp-proj-tab-${p.id}`) || 'brief';
  const seg = h('div', { class: 'seg' });
  const body = h('div', { class: 'proj-tab-body' });
  const draw = () => {
    const nWall = store.all('notes').filter((n) => n.section === p.id && n.kind === 'postit').length;
    fill(seg, [['brief', `Brief ${briefCount(p.id)}/${BRIEF.length}`], ['wall', `Post-its${nWall ? ` ${nWall}` : ''}`], ['steps', `Steps${pr.total ? ` ${pr.done}/${pr.total}` : ''}`], ['notes', 'Notes'], ['files', `Files${filesFor({ owner: p.id }).length ? ` ${filesFor({ owner: p.id }).length}` : ''}`], ['content', 'Content']].map(([k, l]) => h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; try { localStorage.setItem(`sp-proj-tab-${p.id}`, k); } catch {} draw(); } }, l)));
    if (tab === 'brief') fill(body, briefBlock(p, (f) => store.put('notes', { id: p.id, ...f }, { quiet: true })));
    else if (tab === 'wall') fill(body, collage(p.id, 'postit', { handOnly: true, newLabel: 'New post-it', empty: 'Stick quick handwritten notes here: ideas, links to check, things to remember.',
      more: (n) => [{ label: 'Send to Content', run: () => { linkBoard(p).then(() => toContent(n, p.id)); } }] }));
    else if (tab === 'content') fill(body, contentTab(p));
    else if (tab === 'files') fill(body, filesStrip({ owner: p.id, section: p.section }, { title: '', empty: 'Attach briefs, references, inspo, contracts.' }));
    else if (tab === 'steps') fill(body, h('div', {}, h('p', { class: 'job-hint' }, 'Write one step per line. Unchecked steps also show up in To-Dos.'), checklistPage(`list:proj:${p.id}`, { minRows: 30, label: 'Project steps' })));
    else {
      const pad = h('div', { class: 'proj-notes paper-dots' });
      fill(body, pad);
      queueMicrotask(() => inkPad(pad, `proj:${p.id}:notes`, { logicalH: 1200, grow: true, minH: 1200, label: 'Project notes' }));
    }
  };
  draw();
  return h('div', { class: 'proj-tabs' }, seg, body);
}

function miniList(sec) {
  const list = projectsOf(sec.id).filter((x) => (x.status || 'Active') === 'Active').slice(0, 5);
  if (!list.length) return h('p', { class: 'collage-empty' }, 'No active projects.');
  return h('div', { class: 'proj-mini' }, list.map((p) => {
    const pr = progressOf(p);
    return h('button', { class: 'proj-mini-row', style: { '--pc': p.color || COLORS[0] }, onclick: () => { state.open = p.id; bus.navigate(sec.id); } },
      h('span', { class: 'sl-name proj-mini-name' }, projLabel(p, { maxH: 34 })),
      h('span', { class: 'budget-bar proj-bar' }, h('span', { style: { width: `${Math.round(pr.pct * 100)}%` } })),
      h('span', { class: 'sl-when' }, pr.total ? `${pr.done}/${pr.total}` : p.due ? D.fmtShort(p.due) : ''));
  }));
}
