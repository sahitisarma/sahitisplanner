// Job Search: a tracker of applications by stage, plus a lined to-do page.
import { h, fill, sheet, confirmSheet, dateButton, toast } from '../ui.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { checklistPage } from './checklist.js';
import { bus } from '../bus.js';

export const JOB_STAGES = ['Saved', 'Applied', 'Interviewing', 'Offer', 'Closed'];
const state = { tab: localStorage.getItem('sp-jobs-tab') || 'tracker' };
const jobsOf = (sid) => store.all('notes').filter((n) => n.section === sid && n.kind === 'job').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

export function renderJobs(host, sec, { compact = false } = {}) {
  if (compact) { host.append(summary(sec)); return; }
  const tabs = h('div', { class: 'seg' });
  const body = h('div', {});
  const addBtn = h('span', {});
  const draw = () => {
    fill(addBtn, state.tab === 'tracker' ? h('button', { class: 'btn primary', onclick: () => editJob(sec) }, 'Add a job') : null);
    fill(tabs, [['tracker', 'Applications'], ['todo', 'To-do']].map(([k, l]) => h('button', { class: state.tab === k ? 'on' : '', onclick: () => { state.tab = k; try { localStorage.setItem('sp-jobs-tab', k); } catch {} draw(); } }, l)));
    fill(body, state.tab === 'todo' ? checklistPage(`list:${sec.id}`, { minRows: 30, label: 'Job search to-do page' }) : tracker(sec));
  };
  draw();
  host.append(h('div', { class: 'jobs-view' }, h('div', { class: 'sub-head' }, tabs, addBtn), body));
}

function tracker(sec) {
  const jobs = jobsOf(sec.id);
  return h('div', { class: 'job-board' }, JOB_STAGES.map((st) => {
    const list = jobs.filter((j) => (j.stage || 'Saved') === st);
    return h('div', { class: 'job-col' },
      h('div', { class: 'job-col-head' }, h('span', {}, st), h('span', { class: 'job-count' }, String(list.length))),
      list.map((j) => h('button', { class: 'job-card', onclick: () => editJob(sec, j) },
        h('div', { class: 'job-co' }, j.company || 'Company'),
        j.role ? h('div', { class: 'job-role' }, j.role) : null,
        h('div', { class: 'job-meta' }, [j.applied ? `Applied ${D.fmtShort(j.applied)}` : null, j.next ? `Next: ${j.next}` : null].filter(Boolean).join('  ·  ')))));
  }));
}

function editJob(sec, j = null) {
  const f = { company: '', role: '', link: '', stage: 'Saved', applied: null, next: '', notes: '', ...(j || {}) };
  const inp = (label, key, ph = '') => h('label', {}, label, h('input', { value: f[key] || '', placeholder: ph, oninput: (e) => { f[key] = e.target.value; } }));
  const body = h('div', { class: 'form' },
    inp('Company', 'company', 'e.g. Nike'), inp('Role', 'role', 'e.g. Brand Designer'), inp('Link', 'link', 'Job posting link'),
    h('label', {}, 'Stage', h('select', { onchange: (e) => { f.stage = e.target.value; } }, JOB_STAGES.map((s) => h('option', { value: s, selected: f.stage === s }, s)))),
    h('label', {}, 'Applied on', dateButton(f.applied, (d) => { f.applied = d; }, { placeholder: 'Not yet' })),
    inp('Next step', 'next', 'e.g. Portfolio review Tue'),
    h('label', {}, 'Notes', (() => { const t = h('textarea', { rows: 4, oninput: (e) => { f.notes = e.target.value; } }); t.value = f.notes || ''; return t; })()),
    f.link ? h('a', { class: 'link-add', href: f.link, target: '_blank', rel: 'noopener' }, 'Open job posting') : null);
  sheet(j ? (j.company || 'Job') : 'Add a job', body, {
    actions: [
      j ? { label: 'Delete', run: async () => { if (!(await confirmSheet('Delete this job?', '', 'Delete'))) return false; store.remove('notes', j.id); bus.rerender(); } } : { label: 'Cancel' },
      { label: 'Save', kind: 'primary', run: () => {
        if (!f.company.trim()) { toast('Add the company name'); return false; }
        if (f.stage === 'Applied' && !f.applied) f.applied = D.todayKey();
        store.put('notes', { id: j?.id || store.uid(), section: sec.id, kind: 'job', createdAt: j?.createdAt || Date.now(), company: f.company.trim(), role: f.role.trim(), link: f.link.trim(), stage: f.stage, applied: f.applied, next: f.next.trim(), notes: f.notes });
      } },
    ],
  });
}

function summary(sec) {
  const jobs = jobsOf(sec.id);
  return h('div', { class: 'job-summary' }, JOB_STAGES.slice(0, 4).map((s) => h('div', { class: 'job-stat' },
    h('div', { class: 'job-stat-n' }, String(jobs.filter((j) => (j.stage || 'Saved') === s).length)), h('div', { class: 'job-stat-l' }, s))));
}
