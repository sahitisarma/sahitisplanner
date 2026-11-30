// Job Search: a tracker of applications by stage, plus a lined to-do page.
import { h, fill, sheet, confirmSheet, dateButton, toast, debounce } from '../ui.js';
import { thumbnail, inkPreview } from '../ink.js';
import { dragTo } from '../drag.js';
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
  const inkOf = (k) => store.get('ink', `job:${j.id}${k}`)?.strokes || [];
  const co = inkOf(':company'), ro = inkOf(':role'), notes = inkOf('');
  const hasInk = co.length || ro.length || notes.length;
  const el = h('div', { class: 'job-card', role: 'button', tabindex: 0 },
    j.company ? h('div', { class: 'job-co' }, j.company) : co.length ? h('div', { class: 'job-ink co' }) : null,
    j.role ? h('div', { class: 'job-role' }, j.role) : ro.length ? h('div', { class: 'job-ink ro' }) : null,
    !j.company && !co.length && !ro.length && notes.length ? h('div', { class: 'job-ink nt' }) : null,
    !j.company && !hasInk ? h('div', { class: 'job-role faint' }, 'Empty') : null,
    h('div', { class: 'job-meta' }, [j.applied ? `Applied ${D.fmtShort(j.applied)}` : null, j.link ? 'Has link' : null].filter(Boolean).join('  ·  ')));
  queueMicrotask(() => {
    const w = Math.max(120, (el.clientWidth || 170) - 24);
    for (const [cls, strokes, mh] of [['co', co, 46], ['ro', ro, 36], ['nt', notes, 90]]) {
      const box = el.querySelector(`.job-ink.${cls}`);
      if (box && strokes.length) { const t = inkPreview(strokes, w, { maxH: mh, maxScale: 0.45 }); if (t) box.append(t); }
    }
  });
  dragToStage(el, sec, j);
  return el;
}

// Press and hold a card (or drag it with the mouse or Pencil), then drop it on another stage.
function dragToStage(el, sec, j) {
  dragTo(el, { targets: '.jobs-view .job-col', onTap: () => editJob(sec, j), onDrop: (c) => {
    const st = c.dataset.stage;
    if (!st || st === stageOf(j)) return;
    store.put('notes', { id: j.id, stage: st, ...(st === 'Applied' && !j.applied ? { applied: D.todayKey() } : {}) });
    toast(`Moved to ${st}`); bus.rerender();
  } });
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
  // A lined strip to write each part by hand
  const FIELDS = [['company', 'Company', 110], ['role', 'Role', 110], ['next', 'Next step', 110], ['notes', 'Notes', 360]];
  const strips = FIELDS.map(([k, label, hgt]) => {
    const pad = h('div', { class: 'job-strip lined' });
    queueMicrotask(() => inkPad(pad, k === 'notes' ? `job:${j.id}` : `job:${j.id}:${k}`, { logicalH: hgt, grow: k === 'notes', minH: hgt, label: `${label}, handwritten` }));
    return h('div', { class: 'job-field' }, h('span', { class: 'pick-label' }, label), pad);
  });
  const typed = (j.company || j.role || j.next || j.notes) ? h('div', { class: 'job-typed' },
    [j.company, j.role, j.next ? `Next: ${j.next}` : '', j.notes].filter(Boolean).map((t) => h('div', {}, t))) : null;
  const body = h('div', { class: 'job-editor' }, stageRow, dates, typed, ...strips);
  sheet(j.company || 'Job', body, {
    wide: true,
    onClose: () => {
      const any = ['', ':company', ':role', ':next'].some((k) => store.get('ink', `job:${j.id}${k}`)?.strokes?.length);
      if (j.fresh && !any && !j.company) store.remove('notes', j.id);
      else if (j.fresh) store.put('notes', { id: j.id, fresh: false }, { quiet: true });
      bus.rerender();
    },
    actions: [
      { label: 'Delete', run: async () => { if (!(await confirmSheet('Delete this job?', 'Its handwriting goes too.', 'Delete'))) return false; store.remove('notes', j.id); ['', ':company', ':role', ':next'].forEach((k) => store.remove('ink', `job:${j.id}${k}`)); } },
      { label: 'Done', kind: 'primary' },
    ],
  });
}

function summary(sec) {
  const jobs = jobsOf(sec.id);
  return h('div', { class: 'job-summary' }, JOB_STAGES.slice(0, 4).map((s) => h('div', { class: 'job-stat' },
    h('div', { class: 'job-stat-n' }, String(jobs.filter((j) => stageOf(j) === s).length)), h('div', { class: 'job-stat-l' }, s))));
}
