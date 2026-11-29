// Job Search: a tracker of applications by stage, plus a lined to-do page.
import { h, fill, sheet, confirmSheet, dateButton, toast, debounce } from '../ui.js';
import { thumbnail } from '../ink.js';
import { inkPad } from './inkpad.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { checklistPage } from './checklist.js';
import { bus } from '../bus.js';

export const JOB_STAGES = ['Saved', 'Applied', 'Interviewing', 'Offer', 'Rejected'];
const stageOf = (j) => (j.stage === 'Closed' ? 'Rejected' : j.stage || 'Saved');
const state = { tab: localStorage.getItem('sp-jobs-tab') || 'tracker' };
const jobsOf = (sid) => store.all('notes').filter((n) => n.section === sid && n.kind === 'job').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

export function renderJobs(host, sec, { compact = false } = {}) {
  if (compact) { host.append(summary(sec)); return; }
  const tabs = h('div', { class: 'seg' });
  const body = h('div', {});
  const addBtn = h('span', {});
  const draw = () => {
    fill(addBtn, state.tab === 'tracker' ? h('button', { class: 'btn primary', onclick: () => newJob(sec) }, 'Add a job') : null);
    fill(tabs, [['tracker', 'Applications'], ['todo', 'To-do']].map(([k, l]) => h('button', { class: state.tab === k ? 'on' : '', onclick: () => { state.tab = k; try { localStorage.setItem('sp-jobs-tab', k); } catch {} draw(); } }, l)));
    fill(body, state.tab === 'todo' ? checklistPage(`list:${sec.id}`, { minRows: 30, label: 'Job search to-do page' }) : tracker(sec));
  };
  draw();
  host.append(h('div', { class: 'jobs-view' }, h('div', { class: 'sub-head' }, tabs, addBtn), body));
}

function tracker(sec) {
  const jobs = jobsOf(sec.id);
  return h('div', { class: 'job-board' }, JOB_STAGES.map((st) => {
    const list = jobs.filter((j) => stageOf(j) === st);
    return h('div', { class: 'job-col', 'data-stage': st },
      h('div', { class: 'job-col-head' }, h('span', {}, st), h('span', { class: 'job-count' }, String(list.length))),
      list.map((j) => jobCard(sec, j)));
  }));
}

function jobCard(sec, j) {
  const ink = store.get('ink', `job:${j.id}`);
  const hasInk = ink?.strokes?.length;
  const el = h('button', { class: 'job-card' },
    j.company ? h('div', { class: 'job-co' }, j.company) : null,
    j.role ? h('div', { class: 'job-role' }, j.role) : null,
    hasInk ? h('div', { class: 'job-ink' }) : null,
    !j.company && !hasInk ? h('div', { class: 'job-role faint' }, 'Empty') : null,
    h('div', { class: 'job-meta' }, [j.applied ? `Applied ${D.fmtShort(j.applied)}` : null, j.next ? `Next: ${j.next}` : null].filter(Boolean).join('  ·  ')));
  if (hasInk) queueMicrotask(() => { const w = el.querySelector('.job-ink'); if (w) w.append(thumbnail(ink.strokes.slice(0, 500), Math.max(140, w.clientWidth || 180), 1000, 300)); });
  dragToStage(el, sec, j);
  return el;
}

// Press and hold a card (or drag it with the mouse or Pencil), then drop it on another stage.
function dragToStage(el, sec, j) {
  let timer = null, drag = null, start = null, moved = false;
  const cols = () => [...document.querySelectorAll('.job-col')];
  const colAt = (x, y) => cols().find((c) => { const r = c.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
  const begin = (e) => {
    const r = el.getBoundingClientRect();
    const ghost = el.cloneNode(true);
    ghost.classList.add('job-ghost');
    Object.assign(ghost.style, { width: `${r.width}px`, left: `${r.left}px`, top: `${r.top}px` });
    document.body.append(ghost);
    el.classList.add('dragging');
    drag = { ghost, dx: e.clientX - r.left, dy: e.clientY - r.top };
    navigator.vibrate?.(10);
  };
  const move = (e) => {
    if (!drag) return;
    drag.ghost.style.left = `${e.clientX - drag.dx}px`; drag.ghost.style.top = `${e.clientY - drag.dy}px`;
    const c = colAt(e.clientX, e.clientY);
    cols().forEach((x) => x.classList.toggle('drop', x === c));
  };
  const end = (e) => {
    clearTimeout(timer);
    if (!drag) return;
    const c = colAt(e.clientX, e.clientY);
    drag.ghost.remove(); el.classList.remove('dragging'); cols().forEach((x) => x.classList.remove('drop'));
    drag = null;
    const st = c?.dataset.stage;
    if (st && st !== stageOf(j)) {
      store.put('notes', { id: j.id, stage: st, ...(st === 'Applied' && !j.applied ? { applied: D.todayKey() } : {}) });
      toast(`Moved to ${st}`); bus.rerender();
    }
    setTimeout(() => { moved = false; }, 50);
  };
  el.addEventListener('pointerdown', (e) => {
    start = { x: e.clientX, y: e.clientY, type: e.pointerType }; moved = false;
    if (e.pointerType === 'touch') timer = setTimeout(() => { moved = true; begin(e); try { el.setPointerCapture(e.pointerId); } catch {} }, 280);
  });
  el.addEventListener('pointermove', (e) => {
    if (!start) return;
    const far = Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8;
    if (!drag && far) {
      if (start.type === 'touch') { clearTimeout(timer); start = null; return; } // a finger swipe scrolls
      moved = true; begin(e); try { el.setPointerCapture(e.pointerId); } catch {}
    }
    move(e);
  });
  el.addEventListener('pointerup', (e) => { const was = !!drag; end(e); start = null; if (!was && !moved) editJob(sec, j); });
  el.addEventListener('pointercancel', (e) => { end(e); start = null; });
  // once a held card is moving, stop the page from scrolling under it
  el.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
  el.addEventListener('click', (e) => e.preventDefault());
}

function newJob(sec) {
  const j = store.put('notes', { id: store.uid(), section: sec.id, kind: 'job', createdAt: Date.now(), company: '', role: '', link: '', stage: 'Saved', applied: null, next: '', notes: '', fresh: true });
  editJob(sec, j);
}

// Write it by hand: company, role, notes. Stage and dates are taps.
function editJob(sec, j) {
  const save = (f) => { Object.assign(j, f); store.put('notes', { id: j.id, ...f }, { quiet: true }); };
  const saveLater = debounce((f) => save(f), 350);
  const stageRow = h('div', { class: 'stage-pick' });
  const drawStages = () => fill(stageRow, JOB_STAGES.map((st) => h('button', { class: stageOf(j) === st ? 'on' : '', onclick: () => {
    save({ stage: st, ...(st === 'Applied' && !j.applied ? { applied: D.todayKey() } : {}) }); drawStages(); fill(dates, datesRow());
  } }, st)));
  const dates = h('div', {});
  const datesRow = () => h('div', { class: 'content-fields' },
    h('label', { class: 'mini-field' }, 'Applied on', dateButton(j.applied, (d) => save({ applied: d }), { placeholder: 'Not yet' })),
    h('label', { class: 'mini-field' }, 'Link', h('input', { value: j.link || '', placeholder: 'Paste the posting link', oninput: (e) => saveLater({ link: e.target.value.trim() }) })),
    j.link ? h('a', { class: 'link-add', href: j.link, target: '_blank', rel: 'noopener' }, 'Open posting') : null);
  drawStages(); fill(dates, datesRow());
  const pad = h('div', { class: 'job-pad paper-dots' });
  const typed = (j.company || j.role || j.next || j.notes) ? h('div', { class: 'job-typed' },
    [j.company, j.role, j.next ? `Next: ${j.next}` : '', j.notes].filter(Boolean).map((t) => h('div', {}, t))) : null;
  const body = h('div', { class: 'job-editor' }, stageRow, dates, typed,
    h('p', { class: 'job-hint' }, 'Write the company, the role, and any notes'), pad);
  sheet(j.company || 'Job', body, {
    wide: true,
    onClose: () => {
      const ink = store.get('ink', `job:${j.id}`);
      if (j.fresh && !ink?.strokes?.length && !j.company) store.remove('notes', j.id);
      else if (j.fresh) store.put('notes', { id: j.id, fresh: false }, { quiet: true });
      bus.rerender();
    },
    actions: [
      { label: 'Delete', run: async () => { if (!(await confirmSheet('Delete this job?', 'Its handwriting goes too.', 'Delete'))) return false; store.remove('notes', j.id); store.remove('ink', `job:${j.id}`); } },
      { label: 'Done', kind: 'primary' },
    ],
  });
  queueMicrotask(() => inkPad(pad, `job:${j.id}`, { logicalH: 600, grow: true, minH: 600, label: 'Job handwriting' }));
}

function summary(sec) {
  const jobs = jobsOf(sec.id);
  return h('div', { class: 'job-summary' }, JOB_STAGES.slice(0, 4).map((s) => h('div', { class: 'job-stat' },
    h('div', { class: 'job-stat-n' }, String(jobs.filter((j) => stageOf(j) === s).length)), h('div', { class: 'job-stat-l' }, s))));
}
