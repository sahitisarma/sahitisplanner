// Job Search: applications by stage, follow-ups, interviews, contacts and stats.
import { h, fill, sheet, confirmSheet, dateButton, toast, debounce } from '../ui.js';
import { filesStrip } from './files.js';
import { thumbnail, inkPreview } from '../ink.js';
import { dragTo } from '../drag.js';
import { inkPad } from './inkpad.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { checklistPage } from './checklist.js';
import { bus } from '../bus.js';
import { syncCal, removeAllCal } from '../calsync.js';

export const JOB_STAGES = ['Saved', 'Applied', 'Interviewing', 'Offer', 'Rejected'];
export const ROUND_TYPES = ['Recruiter call', 'Phone screen', 'Portfolio review', 'Hiring manager', 'Design challenge', 'Panel', 'Final'];
const CONTACT_ROLES = ['Recruiter', 'Referral', 'Hiring manager', 'Interviewer', 'Other'];
const WHERE = ['Remote', 'Hybrid', 'On-site'];
const NUDGE_DAYS = 7;
const label = (j) => j.company || 'this job';
// Applied a week ago, nothing since, no follow-up planned (or the follow-up day has come)
export function needsNudge(j, today = D.todayKey()) {
  const st = j.stage === 'Closed' ? 'Rejected' : j.stage || 'Saved';
  if (st !== 'Applied') return false;
  if (j.followUp) return j.followUp <= today && !j.followedUp;
  return !!j.applied && D.addDays(j.applied, NUDGE_DAYS) <= today;
}
const nextRound = (j, today = D.todayKey()) => (j.rounds || []).filter((r) => r.date && r.date >= today).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))[0];
const stageOf = (j) => (j.stage === 'Closed' ? 'Rejected' : j.stage || 'Saved');
const state = { tab: localStorage.getItem('sp-jobs-tab') || 'tracker' };
const jobsOf = (sid) => store.all('notes').filter((n) => n.section === sid && n.kind === 'job').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

export function renderJobs(host, sec, { compact = false } = {}) {
  if (compact) { host.append(summary(sec)); return; }
  const jump = localStorage.getItem('sp-job-open');
  if (jump) { localStorage.removeItem('sp-job-open'); const j = store.get('notes', jump); if (j) { state.tab = 'tracker'; setTimeout(() => editJob(sec, j), 50); } }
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

function stats(jobs) {
  const sent = jobs.filter((j) => stageOf(j) !== 'Saved');
  const heard = sent.filter((j) => ['Interviewing', 'Offer', 'Rejected'].includes(stageOf(j)) || (j.rounds || []).length);
  const today = D.todayKey();
  const upcoming = jobs.flatMap((j) => (j.rounds || []).filter((r) => r.date && r.date >= today)).length;
  const waiting = jobs.filter((j) => needsNudge(j)).length;
  const stat = (n, l, warn) => h('div', { class: `job-stat ${warn ? 'warn' : ''}` }, h('div', { class: 'job-stat-n' }, String(n)), h('div', { class: 'job-stat-l' }, l));
  return h('div', { class: 'job-summary content-stats' },
    stat(sent.length, 'Applied'),
    stat(sent.length ? `${Math.round((heard.length / sent.length) * 100)}%` : '0%', 'Heard back'),
    stat(upcoming, 'Interviews coming up'),
    stat(waiting, 'Need a follow-up', waiting > 0));
}
function nudges(sec, jobs) {
  const list = jobs.filter((j) => needsNudge(j));
  if (!list.length) return null;
  const today = D.todayKey();
  return h('div', { class: 'nudge-box' },
    h('div', { class: 'carried-h' }, 'Time to follow up'),
    list.map((j) => h('div', { class: 'nudge-row' },
      h('button', { class: 'nudge-name', onclick: () => editJob(sec, j) }, nameNode(j)),
      h('span', { class: 'nudge-when' }, j.followUp ? `Follow-up was ${D.fmtShort(j.followUp)}` : `Applied ${Math.round((D.parseKey(today) - D.parseKey(j.applied)) / 86400000)} days ago`),
      h('button', { class: 'btn sm', onclick: () => { store.put('notes', { id: j.id, followedUp: today, followUp: D.addDays(today, NUDGE_DAYS) }); syncCal(j.id, 'follow', { date: D.addDays(today, NUDGE_DAYS), summary: `Follow up: ${label(j)}` }); toast('Nice. Next check in a week'); bus.rerender(); } }, 'I followed up'))));
}
// the company name, typed or handwritten
function nameNode(j, w = 160) {
  if (j.company) return j.company;
  const st = store.get('ink', `job:${j.id}:company`)?.strokes;
  const c = st?.length ? inkPreview(st, w, { maxH: 30, maxScale: 0.32 }) : null;
  return c || 'Untitled job';
}

function tracker(sec) {
  const jobs = jobsOf(sec.id);
  return h('div', {}, stats(jobs), nudges(sec, jobs),
    !jobs.length ? h('p', { class: 'empty-tip' }, 'Found a job you like? Tap Add a job and write the company and role. Drag it to the next stage as you hear back, and the planner reminds you to follow up after a week.') : null,
    h('div', { class: 'job-board' }, JOB_STAGES.map((st) => {
    const list = jobs.filter((j) => stageOf(j) === st);
    return h('div', { class: 'job-col', 'data-stage': st },
      h('div', { class: 'job-col-head' }, h('span', {}, st), h('span', { class: 'job-count' }, String(list.length))),
      list.map((j) => jobCard(sec, j)));
  })));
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
    (() => {
      const today = D.todayKey(); const nr = nextRound(j, today);
      const bits = [];
      if (nr) bits.push(h('span', { class: 'jm-int' }, `${nr.type || 'Interview'} ${D.fmtShort(nr.date)}${nr.time ? ` ${nr.time}` : ''}`));
      if (needsNudge(j, today)) bits.push(h('span', { class: 'jm-late' }, 'Follow up'));
      else if (j.followUp && stageOf(j) === 'Applied') bits.push(h('span', {}, `Follow up ${D.fmtShort(j.followUp)}`));
      if (j.applied) bits.push(h('span', {}, `Applied ${D.fmtShort(j.applied)}`));
      if (j.where || j.salary) bits.push(h('span', {}, [j.where, j.salary].filter(Boolean).join(', ')));
      return h('div', { class: 'job-meta stack' }, bits);
    })());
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

// Write it by hand: company, role, notes. Stage, dates and picks are taps.
function editJob(sec, j) {
  j = store.get('notes', j.id) || j;
  const save = (f) => { Object.assign(j, f); store.put('notes', { id: j.id, ...f }, { quiet: true }); };
  const saveLater = debounce((f) => save(f), 350);
  const chips = (opts, key, onPick) => {
    const row = h('div', { class: 'stage-pick' });
    const multi = key === 'where';
    const has = (o) => (multi ? (j[key] || '').split(', ').includes(o) : (key === 'stage' ? stageOf(j) : j[key]) === o);
    const draw = () => fill(row, opts.map((o) => h('button', { class: has(o) ? 'on' : '', onclick: () => {
      let v;
      if (multi) { const cur = new Set((j[key] || '').split(', ').filter(Boolean)); cur.has(o) ? cur.delete(o) : cur.add(o); v = opts.filter((x) => cur.has(x)).join(', '); }
      else v = key !== 'stage' && j[key] === o ? '' : o;
      save({ [key]: v }); onPick?.(v); draw();
    } }, o)));
    draw();
    return row;
  };
  const strip = (id, hgt, lbl, grow = false) => {
    const pad = h('div', { class: 'job-strip lined' });
    queueMicrotask(() => inkPad(pad, id, { logicalH: hgt, grow, minH: hgt, label: lbl }));
    return pad;
  };
  const field = (lbl, ...kids) => h('div', { class: 'job-field' }, h('span', { class: 'pick-label' }, lbl), ...kids);
  const section = (title, ...kids) => h('section', { class: 'job-sec' }, h('h4', { class: 'proj-h' }, title), ...kids);
  const followCal = () => syncCal(j.id, 'follow', j.followUp && stageOf(j) === 'Applied' ? { date: j.followUp, summary: `Follow up: ${label(j)}` } : null);

  // overview
  const overview = section('Status',
    chips(JOB_STAGES, 'stage', (st) => {
      if (st === 'Applied' && !j.applied) { save({ applied: D.todayKey(), followUp: j.followUp || D.addDays(D.todayKey(), NUDGE_DAYS) }); }
      followCal(); bus.rerender();
    }),
    h('div', { class: 'job-grid' },
      field('Applied on', dateButton(j.applied, (d) => { save({ applied: d, ...(d && !j.followUp ? { followUp: D.addDays(d, NUDGE_DAYS) } : {}) }); followCal(); }, { placeholder: 'Not yet' })),
      field('Follow up by', dateButton(j.followUp || null, (d) => { save({ followUp: d, followedUp: null }); followCal(); }, { placeholder: 'Pick a day' })),
      field('Where', chips(WHERE, 'where')),
      field('Salary', h('input', { value: j.salary || '', placeholder: 'e.g. $110–130k', oninput: (e) => saveLater({ salary: e.target.value.trim() }) })),
      field('Resume sent', h('input', { value: j.resume || '', list: 'resume-list', placeholder: 'e.g. Brand UX resume', oninput: (e) => saveLater({ resume: e.target.value.trim() }) }),
        h('datalist', { id: 'resume-list' }, [...new Set(jobsOf(sec.id).map((x) => x.resume).filter(Boolean))].map((r) => h('option', { value: r })))),
      field('Posting link', h('div', { class: 'link-row' }, h('input', { value: j.link || '', placeholder: 'Paste the link', oninput: (e) => saveLater({ link: e.target.value.trim() }) }),
        j.link ? h('a', { class: 'link-add', href: j.link, target: '_blank', rel: 'noopener' }, 'Open') : null))));

  const who = section('The job',
    field('Company', strip(`job:${j.id}:company`, 80, 'Company, handwritten')),
    field('Role', strip(`job:${j.id}:role`, 80, 'Role, handwritten')),
    field('Next step', strip(`job:${j.id}:next`, 80, 'Next step, handwritten')));

  // interviews
  const roundsBox = h('div', { class: 'rounds' });
  const roundCal = (r) => syncCal(j.id, `round:${r.id}`, r.date ? { date: r.date, time: r.time || null, minutes: 45, summary: `Interview: ${label(j)} (${r.type || 'Interview'})` } : null);
  const saveRounds = (rounds) => { save({ rounds }); };
  const drawRounds = () => fill(roundsBox, (j.rounds || []).map((r, i) => h('div', { class: 'round' },
    h('div', { class: 'round-top' },
      h('select', { onchange: (e) => { const rs = [...j.rounds]; rs[i] = { ...r, type: e.target.value }; saveRounds(rs); roundCal(rs[i]); } }, ROUND_TYPES.map((t) => h('option', { value: t, selected: (r.type || ROUND_TYPES[0]) === t }, t))),
      dateButton(r.date || null, (d) => { const rs = [...j.rounds]; rs[i] = { ...r, date: d }; saveRounds(rs); roundCal(rs[i]); }, { placeholder: 'Pick a day' }),
      h('input', { type: 'time', value: r.time || '', onchange: (e) => { const rs = [...j.rounds]; rs[i] = { ...r, time: e.target.value }; saveRounds(rs); roundCal(rs[i]); } }),
      h('button', { class: 'link-btn', onclick: () => { syncCal(j.id, `round:${r.id}`, null); store.remove('ink', `job:${j.id}:int:${r.id}`); saveRounds(j.rounds.filter((x) => x.id !== r.id)); drawRounds(); } }, 'Remove')),
    strip(`job:${j.id}:int:${r.id}`, 180, 'Interview notes', true))),
  h('button', { class: 'btn sm', onclick: () => {
    const r = { id: store.uid(), type: ROUND_TYPES[Math.min((j.rounds || []).length, ROUND_TYPES.length - 1)], date: null, time: '' };
    saveRounds([...(j.rounds || []), r]);
    if (stageOf(j) === 'Applied' || stageOf(j) === 'Saved') { save({ stage: 'Interviewing' }); followCal(); }
    drawRounds();
  } }, 'Add an interview'));
  drawRounds();

  // people
  const peopleBox = h('div', { class: 'people' });
  const drawPeople = () => fill(peopleBox, (j.contacts || []).map((c, i) => h('div', { class: 'person' },
    h('div', { class: 'round-top' },
      h('select', { onchange: (e) => { const cs = [...j.contacts]; cs[i] = { ...c, role: e.target.value }; save({ contacts: cs }); } }, CONTACT_ROLES.map((t) => h('option', { value: t, selected: (c.role || 'Recruiter') === t }, t))),
      h('input', { value: c.reach || '', placeholder: 'Email or LinkedIn', oninput: (e) => { const cs = [...j.contacts]; cs[i] = { ...c, reach: e.target.value.trim() }; saveLater({ contacts: cs }); } }),
      h('button', { class: 'link-btn', onclick: () => { store.remove('ink', `job:${j.id}:ct:${c.id}`); save({ contacts: j.contacts.filter((x) => x.id !== c.id) }); drawPeople(); } }, 'Remove')),
    strip(`job:${j.id}:ct:${c.id}`, 110, 'Name, handwritten'))),
  h('button', { class: 'btn sm', onclick: () => { save({ contacts: [...(j.contacts || []), { id: store.uid(), role: 'Recruiter', reach: '' }] }); drawPeople(); } }, 'Add a person'));
  drawPeople();

  const jd = section('Job description',
    h('p', { class: 'job-hint' }, 'Save it now, postings often come down before the interview.'),
    h('textarea', { class: 'jd-paste', rows: 5, placeholder: 'Paste the job description here', oninput: (e) => saveLater({ jd: e.target.value }) }, j.jd || ''),
    strip(`job:${j.id}:jd`, 220, 'Job description notes', true));

  const body = h('div', { class: 'job-editor' },
    overview, who,
    section('Interviews', roundsBox),
    section('Interview prep',
      field('Why this company', strip(`job:${j.id}:why`, 150, 'Why this company, handwritten', true)),
      field('Stories to tell', strip(`job:${j.id}:stories`, 220, 'Stories to tell, handwritten', true)),
      field('Questions to ask them', strip(`job:${j.id}:ask`, 150, 'Questions to ask, handwritten', true))),
    section('People', peopleBox),
    jd,
    section('Files', filesStrip({ owner: j.id, section: sec.id }, { title: '', empty: 'Attach the resume and cover letter you sent, the job post, offer letters.' })),
    section('Notes', strip(`job:${j.id}`, 360, 'Notes, handwritten', true)));
  sheet(j.company || 'Job', body, {
    wide: true,
    onClose: () => {
      const any = ['', ':company', ':role', ':next'].some((k) => store.get('ink', `job:${j.id}${k}`)?.strokes?.length);
      if (j.fresh && !any && !j.company && !j.link && !j.jd) store.remove('notes', j.id);
      else if (j.fresh) store.put('notes', { id: j.id, fresh: false }, { quiet: true });
      bus.rerender();
    },
    actions: [
      { label: 'Delete', run: async () => {
        if (!(await confirmSheet('Delete this job?', 'Its handwriting, interviews and calendar reminders go too.', 'Delete'))) return false;
        removeAllCal(j);
        for (const r of store.all('ink').filter((x) => x.id.startsWith(`job:${j.id}`))) store.remove('ink', r.id);
        store.remove('notes', j.id);
      } },
      { label: 'Done', kind: 'primary' },
    ],
  });
}

function summary(sec) {
  const jobs = jobsOf(sec.id);
  const today = D.todayKey();
  const up = jobs.flatMap((j) => (j.rounds || []).filter((r) => r.date && r.date >= today).map((r) => ({ j, r }))).sort((a, b) => (a.r.date + (a.r.time || '')).localeCompare(b.r.date + (b.r.time || ''))).slice(0, 3);
  const nud = jobs.filter((j) => needsNudge(j)).slice(0, 3);
  return h('div', {},
    h('div', { class: 'job-summary' }, JOB_STAGES.slice(0, 4).map((s) => h('div', { class: 'job-stat' },
      h('div', { class: 'job-stat-n' }, String(jobs.filter((j) => stageOf(j) === s).length)), h('div', { class: 'job-stat-l' }, s)))),
    up.length || nud.length ? h('div', { class: 'mini-list' },
      up.map(({ j, r }) => h('button', { class: 'mini-row', onclick: () => editJob(sec, j) }, h('span', { class: 'mini-date' }, D.fmtShort(r.date)), h('span', {}, nameNode(j, 120)), h('span', { class: 'mini-stage' }, r.type || 'Interview'))),
      nud.map((j) => h('button', { class: 'mini-row', onclick: () => editJob(sec, j) }, h('span', { class: 'mini-date late' }, 'Nudge'), h('span', {}, nameNode(j, 120)), h('span', { class: 'mini-stage' }, 'Follow up')))) : null);
}
