// This week: what got done, what's waiting, what's coming, and a page to reflect.
import { h } from '../ui.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import * as model from '../model.js';
import { thumbnail } from '../ink.js';
import { usedRows, ROW, TOP, rowOfStroke } from './checklist.js';
import { inkPad } from './inkpad.js';
import { needsNudge } from './jobs.js';
import { progressOf } from './projects.js';
import { occurrences } from '../events.js';
import { bus } from '../bus.js';
import { projLabel } from '../projlabel.js';

const money = (n) => `$${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

export function renderReview(host) {
  const today = D.todayKey();
  const start = D.addDays(today, -((D.parseKey(today).getDay() + 6) % 7)); // Monday
  const end = D.addDays(start, 6);
  const nextEnd = D.addDays(end, 7);
  const inWeek = (d) => d && d >= start && d <= end;
  const secs = model.sections({ includeHidden: true });
  const notes = store.all('notes');

  // done: lines checked this week, with a picture of each line
  const done = [];
  for (const rec of store.all('ink')) {
    if (!rec.checked || !rec.strokes?.length) continue;
    for (const [r, d] of Object.entries(rec.checked)) if (inWeek(d)) done.push({ rec, r: Number(r), d });
  }
  const placeName = (id) => {
    let m;
    if ((m = id.match(/^list:proj:(.+)$/))) return notes.find((n) => n.id === m[1])?.name || 'Project';
    if ((m = id.match(/^list:(.+)$/))) return secs.find((s) => s.id === m[1])?.name || 'List';
    if ((m = id.match(/^day:(\d{4}-\d\d-\d\d)/))) return `Day page ${D.fmtShort(m[1])}`;
    return 'List';
  };
  const lineThumb = (rec, r) => {
    const strokes = rec.strokes.filter((s) => rowOfStroke(s) === r).map((s) => ({ ...s, pts: s.pts.map((v, k) => (k % 3 === 1 ? v - (TOP + r * ROW) : v)) }));
    return thumbnail(strokes, 300, 1000, ROW);
  };

  // waiting
  const nudges = notes.filter((n) => n.kind === 'job' && needsNudge(n));
  const lateposts = notes.filter((n) => n.kind === 'idea' && (!n.role || n.role === 'post') && n.date && n.date < today && n.stage !== 'Posted');
  const projects = notes.filter((n) => n.kind === 'project' && (n.status || 'Active') === 'Active');
  const lateProjects = projects.filter((p) => p.due && p.due < today);

  // money
  const moneySec = secs.find((s) => s.type === 'money');
  const buys = notes.filter((n) => n.kind === 'buy' && inWeek(n.date));
  const spentWeek = buys.reduce((t, b) => t + (Number(b.amount) || 0), 0);
  const budget = Number(moneySec && store.get('sections', moneySec.id)?.budget) || 0;
  const weekPace = budget ? (budget * 12) / 52 : 0;

  // next week
  let nextEvents = [];
  try { nextEvents = occurrences(D.addDays(end, 1), nextEnd); } catch {}
  const nextPosts = notes.filter((n) => n.kind === 'idea' && n.date > end && n.date <= nextEnd && n.stage !== 'Posted');
  const nextInterviews = notes.filter((n) => n.kind === 'job').flatMap((j) => (j.rounds || []).filter((r) => r.date > end && r.date <= nextEnd));

  const card = (title, ...kids) => h('section', { class: 'rv-card' }, h('h3', { class: 'proj-h' }, title), ...kids);
  const stat = (n, l) => h('div', { class: 'job-stat' }, h('div', { class: 'job-stat-n' }, String(n)), h('div', { class: 'job-stat-l' }, l));
  const row = (text, sub, go) => h('button', { class: 'rv-row', onclick: go }, h('span', {}, text), h('span', { class: 'sr-where' }, sub));

  const reflect = h('div', { class: 'rv-pad lined' });
  const top3 = h('div', { class: 'rv-pad lined short' });
  queueMicrotask(() => {
    inkPad(reflect, `review:${start}:notes`, { logicalH: 420, grow: true, minH: 420, label: 'Notes on this week' });
    inkPad(top3, `review:${start}:next`, { logicalH: 160, label: 'Top 3 for next week' });
  });

  host.append(h('div', { class: 'review-view' },
    h('div', { class: 'page-head' }, h('h2', { class: 'page-title' }, 'This week'), h('span', { class: 'rv-range' }, `${D.fmtShort(start)} to ${D.fmtShort(end)}`)),
    h('div', { class: 'job-summary content-stats' },
      stat(done.length, 'Checked off'),
      stat(notes.filter((n) => n.kind === 'idea' && n.stage === 'Posted' && inWeek(n.date)).length, 'Posts went up'),
      stat(notes.filter((n) => n.kind === 'job' && inWeek(n.applied)).length, 'Jobs applied to'),
      stat(money(spentWeek), budget ? `Spent (about ${money(weekPace)} a week fits your budget)` : 'Spent')),
    h('div', { class: 'rv-grid' },
      card('Done',
        done.length ? h('div', { class: 'rv-done' }, done.sort((a, b) => b.d.localeCompare(a.d)).slice(0, 30).map(({ rec, r, d }) => h('div', { class: 'rv-line' },
          h('span', { class: 'cl-box static on' }), h('div', { class: 'carried-ink' }, lineThumb(rec, r)), h('span', { class: 'sr-where' }, `${placeName(rec.id)} · ${D.DOW_SHORT[D.parseKey(d).getDay()]}`))))
          : h('p', { class: 'job-hint' }, 'Nothing checked off yet this week.')),
      card('Waiting on you',
        !nudges.length && !lateposts.length && !lateProjects.length ? h('p', { class: 'job-hint' }, 'Nothing overdue. Nice.') : null,
        nudges.map((j) => row(j.company || 'A job', 'Follow up', () => { localStorage.setItem('sp-job-open', j.id); bus.navigate(j.section); })),
        lateposts.map((n) => row(n.title || 'A post', `Was planned ${D.fmtShort(n.date)}`, () => { localStorage.setItem('sp-idea-open', n.id); bus.navigate(n.section); })),
        lateProjects.map((p) => row(projLabel(p, { fallback: 'A project' }), `Was due ${D.fmtShort(p.due)}`, () => { localStorage.setItem('sp-proj-open', p.id); bus.navigate(p.section); }))),
      card('Projects',
        projects.length ? projects.map((p) => { const pr = progressOf(p); return h('button', { class: 'proj-mini-row', style: { '--pc': p.color }, onclick: () => { localStorage.setItem('sp-proj-open', p.id); bus.navigate(p.section); } },
          h('span', { class: 'sl-name' }, projLabel(p)), h('span', { class: 'budget-bar proj-bar' }, h('span', { style: { width: `${Math.round(pr.pct * 100)}%` } })), h('span', { class: 'sl-when' }, pr.total ? `${pr.done}/${pr.total}` : '')); })
          : h('p', { class: 'job-hint' }, 'No active projects.')),
      card('Coming up next week',
        h('div', { class: 'job-summary' }, stat(nextEvents.length, 'Events'), stat(nextPosts.length, 'Posts planned'), stat(nextInterviews.length, 'Interviews')),
        h('h4', { class: 'rv-sub' }, 'Top 3 for next week'), top3),
      card('Notes on this week', h('p', { class: 'job-hint' }, 'What worked, what didn’t, what to change.'), reflect))));
}
