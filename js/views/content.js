// Content: a pipeline of posts, a content calendar linked to Google, idea boards and hooks.
import { h, fill, sheet, toast, menu, confirmSheet } from '../ui.js';
import { dragTo } from '../drag.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { icon } from '../icons.js';
import { notesOf, newCard, openCard, NOTE_COLORS, STAGES, pillarsOf, PLATFORMS, nextPostSlot } from './board.js';
import { syncPostEvent } from './contentcal.js';
import { occurrences, eventColor } from '../events.js';
import { bus } from '../bus.js';
import { inkPad } from './inkpad.js';
import { thumbnail, inkPreview } from '../ink.js';

const state = { tab: localStorage.getItem('sp-content-tab') || 'plan', month: D.startOfMonth(D.todayKey()) };
if (state.tab === 'ideas') state.tab = 'brainstorm';
if (state.tab === 'todo') state.tab = 'plan';
const allIdeas = (sec) => notesOf(sec.id, 'idea');
const pillarsOfN = (n) => (n.pillars?.length ? n.pillars : n.pillar ? [n.pillar] : []);
const platformsOfN = (n) => (n.platforms?.length ? n.platforms : [n.platform, ...(n.repurpose || [])].filter(Boolean));
const posts = (sec) => allIdeas(sec).filter((n) => !n.role || n.role === 'post');
const stageOf = (n) => n.stage || 'Idea';
const thumbOf = (n, w) => { const ink = store.get('ink', `postit:${n.id}`); return ink?.strokes?.length ? inkPreview(ink.strokes.slice(0, 600), w) : null; };
const open = (n) => openCard(n, { content: true });

export function renderContent(host, sec, { compact = false } = {}) {
  drainSocialsInbox(sec);
  if (compact) { host.append(miniUpcoming(sec)); return; }
  const tabJump = localStorage.getItem('sp-content-jump');
  if (tabJump) { localStorage.removeItem('sp-content-jump'); state.tab = tabJump; }
  const jump = localStorage.getItem('sp-idea-open');
  if (jump) { localStorage.removeItem('sp-idea-open'); const n = store.get('notes', jump); if (n) setTimeout(() => open(n), 50); }
  const setTab = (t) => { state.tab = t; try { localStorage.setItem('sp-content-tab', t); } catch {} draw(); };
  const tabs = h('div', { class: 'seg' });
  const btns = h('span', {});
  const body = h('div', {});
  const draw = () => {
    fill(tabs, [['plan', 'Pipeline'], ['calendar', 'Calendar'], ['brainstorm', 'Idea boards'], ['hooks', 'Hooks'], ['results', 'Results']].map(([k, l]) => h('button', { class: state.tab === k ? 'on' : '', onclick: () => setTab(k) }, l)));
    fill(btns, h('div', { class: 'head-btns' },
      state.tab === 'plan' ? h('button', { class: 'btn', onclick: () => editPillars(sec) }, 'Pillars') : null,
      ['plan', 'calendar'].includes(state.tab) ? h('button', { class: 'btn', onclick: () => importSocials(sec) }, 'Import from socials') : null,
      ['plan', 'calendar'].includes(state.tab) ? h('button', { class: 'btn primary', onclick: () => open(newCard(sec.id, 'idea', { stage: 'Idea', role: 'post' })) }, 'New post') : null));
    fill(body,
      state.tab === 'plan' ? pipeline(sec)
        : state.tab === 'brainstorm' ? ideaBoard(sec)
          : state.tab === 'hooks' ? hooks(sec)
            : state.tab === 'results' ? results(sec)
            : calendar(sec));
  };
  draw();
  host.append(h('div', { class: 'content-view' }, h('div', { class: 'sub-head' }, tabs, btns), body));
}

// One card per post. It moves left to right as you make it, grouped by when it goes up.
const showAllPosted = new Set();
function pipeline(sec) {
  const pf = state.pillarSet || (state.pillarSet = new Set());
  const all = posts(sec).filter((n) => !pf.size || pillarsOfN(n).some((x) => pf.has(x)));
  const today = D.todayKey(), weekEnd = D.addDays(today, 6);
  const thisWeek = all.filter((n) => n.date && n.date >= today && n.date <= weekEnd && stageOf(n) !== 'Posted').length;
  const ready = all.filter((n) => ['Editing', 'Scheduled'].includes(stageOf(n))).length;
  const postedMonth = all.filter((n) => stageOf(n) === 'Posted' && (n.date || '').startsWith(today.slice(0, 7))).length;
  const pillars = pillarsOf(sec);
  const pColor = (name) => pillars.find((p) => p.name === name)?.color;
  const card = (n) => {
    const late = n.date && n.date < today && stageOf(n) !== 'Posted';
    const parts = store.get('ink', `parts:${n.id}`)?.strokes?.length;
    const el = h('div', { class: 'job-card pipe-card', role: 'button', tabindex: 0, style: { '--pc': pColor(n.pillar) || 'transparent' } },
      h('div', { class: 'pipe-top' },
        h('span', { class: `pipe-date ${late ? 'late' : ''}` }, n.date ? D.fmtShort(n.date) : 'No date'),
        n.platform ? h('span', { class: 'pipe-plat' }, n.platform) : null),
      n.title ? h('div', { class: 'job-co' }, n.title) : null,
      h('div', { class: 'job-ink' }),
      !n.title && !store.get('ink', `postit:${n.id}`)?.strokes?.length ? h('div', { class: 'job-role faint' }, 'Untitled post') : null,
      (pillarsOfN(n).length || parts) ? h('div', { class: 'job-meta' }, [pillarsOfN(n).join(', '), parts ? 'Has parts' : null].filter(Boolean).join('  ·  ')) : null);
    queueMicrotask(() => { const t = thumbOf(n, Math.max(140, el.clientWidth - 24 || 180)); if (t) el.querySelector('.job-ink').append(t); });
    dragTo(el, { targets: '.pipe-board .job-col', onTap: () => open(n), onDrop: (z) => {
      const st2 = z.dataset.stage; if (!st2 || st2 === stageOf(n)) return;
      const auto = st2 !== 'Idea' && st2 !== 'Posted' && !n.date ? nextPostSlot(n) : null;
      store.put('notes', { id: n.id, stage: st2, ...(auto ? { date: auto } : {}) }); if (auto) syncPostEvent(n.id);
      toast(auto ? `Moved to ${st2} and scheduled for ${D.fmtShort(auto)}` : `Moved to ${st2}`); bus.rerender();
    } });
    return el;
  };
  const groups = (list, st) => {
    if (st === 'Posted') {
      const sorted = list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const showAll = showAllPosted.has(sec.id);
      return [sorted.slice(0, showAll ? 999 : 4).map(card), sorted.length > 4 ? h('button', { class: 'link-btn', onclick: () => { showAll ? showAllPosted.delete(sec.id) : showAllPosted.add(sec.id); bus.rerender(); } }, showAll ? 'Show less' : `Show all ${sorted.length}`) : null];
    }
    const by = { week: [], later: [], none: [], late: [] };
    for (const n of list) by[!n.date ? 'none' : n.date < today ? 'late' : n.date <= weekEnd ? 'week' : 'later'].push(n);
    for (const k of Object.keys(by)) by[k].sort((a, b) => (a.date || '').localeCompare(b.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
    return [['late', 'Past due'], ['week', 'This week'], ['later', 'Later'], ['none', 'No date yet']].filter(([k]) => by[k].length)
      .map(([k, l]) => [h('div', { class: `pipe-group ${k}` }, l), by[k].map(card)]);
  };
  const filterRow = h('div', { class: 'pillar-filter' }, ['All', ...pillars.map((p) => p.name)].map((name) => h('button', {
    class: `pf ${(name === 'All' ? !pf.size : pf.has(name)) ? 'on' : ''}`, style: { '--pc': pColor(name) || 'var(--ink)' }, onclick: () => { if (name === 'All') pf.clear(); else pf.has(name) ? pf.delete(name) : pf.add(name); bus.rerender(); } }, name)));
  return h('div', {},
    filterRow,
    h('div', { class: 'job-summary content-stats' },
      stat(thisWeek, 'Posting this week'), stat(ready, 'Almost ready'), stat(all.filter((n) => stageOf(n) === 'Idea').length, 'Ideas waiting'), stat(postedMonth, 'Posted this month')),
    h('div', { class: 'pipe-scroll' }, h('div', { class: 'job-board pipe-board' }, STAGES.map((st) => {
      const list = all.filter((n) => stageOf(n) === st);
      return h('div', { class: 'job-col', 'data-stage': st },
        h('div', { class: 'job-col-head' }, h('span', {}, st), h('span', { class: 'job-count' }, String(list.length))),
        st === 'Idea' ? quickWrite(sec) : null,
        groups(list, st));
    }))),
    h('p', { class: 'ccal-tip' }, 'Drag a card to the next step. With your finger, press and hold first.'));
}

// Write an idea straight onto the board: when you stop writing, it becomes a card.
function quickWrite(sec) {
  const id = `quick:${sec.id}`;
  const pad = h('div', { class: 'quick-pad', 'data-nodrag': '' });
  const wrap = h('div', { class: 'quick-wrap' }, pad, h('div', { class: 'quick-tip' }, 'Write a post idea here'));
  let t = null;
  queueMicrotask(() => inkPad(pad, id, { logicalH: 640, label: 'Write a new post idea', onChange: (strokes) => {
    clearTimeout(t);
    if (!strokes.length) return;
    t = setTimeout(() => {
      const cur = store.get('ink', id);
      if (!cur?.strokes?.length) return;
      const n = newCard(sec.id, 'idea', { stage: 'Idea', role: 'post' });
      store.put('ink', { id: `postit:${n.id}`, strokes: cur.strokes, h: 500 });
      store.put('ink', { id, strokes: [] });
      bus.rerender();
    }, 1600);
  } }));
  return wrap;
}

const stat = (n, l) => h('div', { class: 'job-stat' }, h('div', { class: 'job-stat-n' }, String(n)), h('div', { class: 'job-stat-l' }, l));

// Content calendar: write on the days with your Pencil, drag posts around, see your Google events.
// A post with a day also goes on your Google Calendar.
function calendar(sec) {
  const all = posts(sec);
  const dated = all.filter((n) => n.date);
  const unscheduled = all.filter((n) => !n.date && stageOf(n) !== 'Posted');
  const m = state.month;
  const first = D.parseKey(m);
  const start = D.addDays(m, -first.getDay());
  const today = D.todayKey();
  const pillars = pillarsOf(sec);
  const pColor = (name) => pillars.find((p) => p.name === name)?.color;
  let gEvents = [];
  try { const mine = new Set(all.map((n) => n.eventId).filter(Boolean)); gEvents = occurrences(start, D.addDays(start, 41)).filter((o) => !mine.has(o.ev.id) && !/^Post: /.test(o.ev.summary || '')); } catch {}
  const evDay = (o) => D.key(o.start);
  const step = (k) => { state.month = D.addMonths(state.month, k); bus.rerender(); };
  const head = h('div', { class: 'ccal-head' },
    h('button', { class: 'icon-btn', 'aria-label': 'Previous month', onclick: () => step(-1) }, icon('left')),
    h('h3', { class: 'ccal-title' }, D.fmtMonth(m)),
    h('button', { class: 'icon-btn', 'aria-label': 'Next month', onclick: () => step(1) }, icon('right')),
    h('span', { class: 'ccal-legend' }, 'Posts sync to your Google Calendar'));
  const chip = (n) => {
    const el = h('div', { class: `ccal-post ${stageOf(n) === 'Posted' ? 'done' : ''}`, role: 'button', style: { background: n.color || NOTE_COLORS[0], '--pc': pColor(n.pillar) || 'transparent' } },
      h('span', { class: 'ccal-post-t' }, n.title || (n.platform ? `${n.platform} post` : 'Post')), h('span', { class: 'ccal-post-s' }, stageOf(n)));
    dragTo(el, { targets: '.ccal-cell[data-day], .ccal-tray', onTap: () => open(n), onDrop: (z) => {
      const day = z.dataset.day || null;
      if (day === (n.date || null)) return;
      store.put('notes', { id: n.id, date: day }); syncPostEvent(n.id);
      toast(day ? `Moved to ${D.fmtShort(day)}` : 'Moved to not scheduled'); bus.rerender();
    } });
    return el;
  };
  const cells = h('div', { class: 'ccal-cells' });
  for (let i = 0; i < 42; i++) {
    const day = D.addDays(start, i);
    const inMonth = day.slice(0, 7) === m.slice(0, 7);
    const evs = gEvents.filter((o) => evDay(o) === day).slice(0, 2);
    cells.append(h('div', { class: `ccal-cell ${inMonth ? '' : 'out'} ${day === today ? 'today' : ''}`, 'data-day': day,
      onclick: (e) => { if (e.target.closest('.ccal-post')) return; open(newCard(sec.id, 'idea', { date: day, stage: 'Idea', role: 'post' })); } },
      h('span', { class: 'ccal-num' }, String(D.parseKey(day).getDate())),
      evs.map((o) => h('span', { class: 'ccal-gev', style: { '--ec': eventColor(o.ev) } }, o.ev.summary || 'Event')),
      dated.filter((n) => n.date === day).map(chip)));
  }
  const grid = h('div', { class: 'ccal-gridwrap' },
    h('div', { class: 'ccal-dows' }, D.DOW_SHORT.map((d) => h('div', { class: 'ccal-dow' }, d))),
    h('div', { class: 'ccal-body' }, cells, h('div', { class: 'ink-overlay' })));
  queueMicrotask(() => {
    const ov = grid.querySelector('.ink-overlay');
    if (ov) inkPad(ov, `ccal:${sec.id}:${m.slice(0, 7)}`, { mode: 'fill', penOnly: true, eventTarget: grid.querySelector('.ccal-body'), label: 'Write on the content calendar' });
  });
  const tray = h('div', { class: 'ccal-tray' },
    h('h4', {}, 'Not scheduled yet'),
    unscheduled.length ? unscheduled.map(chip) : h('p', { class: 'subs-empty' }, 'Every post has a day.'));
  return h('div', { class: 'ccal' }, head, h('div', { class: 'ccal-split' }, grid, tray),
    h('p', { class: 'ccal-tip' }, 'Write on any day with your Pencil. Tap a day with your finger to plan a post there. Drag posts between days.'));
}

// Results: which pillars and platforms do best, from the numbers you log on posted posts.
function results(sec) {
  const done = posts(sec).filter((n) => n.results && Object.keys(n.results).length);
  if (!done.length) return h('p', { class: 'collage-empty' }, 'When a post goes up, open it and fill in its views, likes and saves. This page then shows which pillars and platforms do best.');
  const pillars = pillarsOf(sec);
  const avg = (list, k) => (list.length ? list.reduce((t, n) => t + (Number(n.results[k]) || 0), 0) / list.length : 0);
  const fmt = (v) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(Math.round(v)));
  const rowsBy = (keyOf, names, color) => {
    const data = names.map((name) => { const list = done.filter((n) => [].concat(keyOf(n)).includes(name)); return { name, n: list.length, views: avg(list, 'views'), saves: avg(list, 'saves') }; }).filter((d) => d.n).sort((a, b) => b.views - a.views);
    const max = Math.max(1, ...data.map((d) => d.views));
    return h('div', { class: 'ov-rows' }, data.map((d) => h('div', { class: 'ov-row res-row', title: `${d.n} post${d.n > 1 ? 's' : ''}` },
      h('span', { class: 'ov-rl' }, d.name), h('span', { class: 'ov-rb' }, h('span', { style: { width: `${Math.max(3, Math.round((d.views / max) * 100))}%`, background: typeof color === 'function' ? color(d.name) : color } })),
      h('span', { class: 'ov-rv' }, `${fmt(d.views)} views · ${fmt(d.saves)} saves`))));
  };
  const top = [...done].sort((a, b) => (Number(b.results.views) || 0) - (Number(a.results.views) || 0)).slice(0, 5);
  const card = (t, ...k) => h('section', { class: 'rv-card' }, h('h3', { class: 'proj-h' }, t), ...k);
  return h('div', { class: 'rv-grid' },
    card('Average by pillar', rowsBy((n) => (pillarsOfN(n).length ? pillarsOfN(n) : 'No pillar'), [...pillars.map((p) => p.name), 'No pillar'], (name) => pillars.find((p) => p.name === name)?.color || '#B8868F')),
    card('Average by platform', rowsBy((n) => (platformsOfN(n).length ? platformsOfN(n) : 'Not set'), [...PLATFORMS, 'Not set'], '#C9536B')),
    card('Top posts', h('div', { class: 'mini-list' }, top.map((n) => h('button', { class: 'mini-row', onclick: () => open(n) },
      h('span', { class: 'mini-date' }, n.date ? D.fmtShort(n.date) : ''), h('span', {}, n.title || n.platform || 'Post'), h('span', { class: 'mini-stage' }, `${fmt(Number(n.results.views) || 0)} views`))))),
    card('Totals', h('div', { class: 'job-summary' },
      ...[['views', 'Views'], ['likes', 'Likes'], ['saves', 'Saves'], ['follows', 'New followers']].map(([k, l]) => h('div', { class: 'job-stat' }, h('div', { class: 'job-stat-n' }, fmt(done.reduce((t, n) => t + (Number(n.results[k]) || 0), 0))), h('div', { class: 'job-stat-l' }, l))))));
}

// Hooks: a lined page to write on. No checkboxes.
function hooks(sec) {
  const pad = h('div', { class: 'hooks-page lined' });
  queueMicrotask(() => inkPad(pad, `hooks-page:${sec.id}`, { logicalH: 1400, grow: true, minH: 1400, label: 'Hooks page' }));
  return h('div', { class: 'hooks-view' },
    h('p', { class: 'job-hint' }, 'First lines, hooks, caption ideas and titles. Hooks you add on an idea board show up there too.'),
    hooksFromBoards(sec), pad);
}
function hooksFromBoards(sec) {
  const list = allIdeas(sec).filter((n) => n.role === 'hook');
  if (!list.length) return null;
  const boards = boardsOf(sec);
  return h('div', { class: 'hook-cards' }, list.map((n) => {
    const el = h('button', { class: 'hook-card', onclick: () => open(n) },
      n.title ? h('div', { class: 'hook-t' }, n.title) : h('div', { class: 'hook-ink' }),
      h('div', { class: 'hook-from' }, boards.find((b) => b.id === (n.board || 'main'))?.name || ''));
    queueMicrotask(() => { if (!n.title) { const t = thumbOf(n, 200); if (t) el.querySelector('.hook-ink')?.append(t); } });
    return el;
  }));
}

function editPillars(sec) {
  let list = pillarsOf(sec).map((p) => ({ ...p }));
  const COLORS = ['#5B6C8F', '#C9536B', '#8C6A5D', '#D9849A', '#7A1F2E', '#6F9A74', '#B8868F', '#E0A458'];
  const rows = h('div', { class: 'pillar-rows' });
  const draw = () => fill(rows, list.map((p, i) => h('div', { class: 'pillar-row' },
    h('button', { class: 'pillar-dot', style: { background: p.color }, 'aria-label': 'Change color', onclick: () => { p.color = COLORS[(COLORS.indexOf(p.color) + 1) % COLORS.length]; draw(); } }),
    h('input', { value: p.name, oninput: (e) => { p.name = e.target.value; } }),
    h('button', { class: 'link-btn', onclick: () => { list.splice(i, 1); draw(); } }, 'Remove'))),
  h('button', { class: 'btn sm', onclick: () => { list.push({ name: '', color: COLORS[list.length % COLORS.length] }); draw(); } }, 'Add a pillar'));
  draw();
  sheet('Content pillars', h('div', { class: 'form' }, h('p', { class: 'job-hint' }, 'The few themes your posts come back to. Tap a dot to change its color.'), rows), {
    actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', run: () => { store.put('sections', { id: sec.id, pillars: list.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), color: p.color })) }); bus.rerender(); } }],
  });
}

// Dashboard: the next 7 days of posts, then what's coming after.
function miniUpcoming(sec) {
  const today = D.todayKey();
  const all = posts(sec);
  const days = Array.from({ length: 7 }, (_, i) => D.addDays(today, i));
  const later = all.filter((n) => n.date && n.date > days[6] && stageOf(n) !== 'Posted').sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
  return h('div', { class: 'mini-content' },
    h('div', { class: 'week-strip' }, days.map((d) => {
      const list = all.filter((n) => n.date === d);
      return h('div', { class: `ws-day ${d === today ? 'today' : ''}` },
        h('div', { class: 'ws-head' }, h('span', {}, D.DOW_SHORT[D.parseKey(d).getDay()]), h('span', { class: 'ws-num' }, String(D.parseKey(d).getDate()))),
        list.map((n) => h('button', { class: `ws-post ${stageOf(n) === 'Posted' ? 'done' : ''}`, style: { background: n.color || NOTE_COLORS[0] }, onclick: () => open(n) }, n.title || n.platform || 'Post')));
    })),
    later.length ? h('div', { class: 'mini-list' }, later.map((n) => h('button', { class: 'mini-row', onclick: () => open(n) },
      h('span', { class: 'mini-date' }, D.fmtShort(n.date)), h('span', {}, n.title || n.platform || 'Post'), h('span', { class: 'mini-stage' }, stageOf(n))))) : null,
    !all.some((n) => n.date && n.date >= today) ? h('p', { class: 'collage-empty' }, 'No posts planned yet. Add them in Content.') : null);
}

// ---------- brainstorm boards: like a Miro board, one per project ----------
// Sticky notes sit anywhere and drag around. "Branch" grows a connected note.
// The Pencil draws on the board itself. Zoom with the buttons or pinch.
const WORLD_W = 4000, WORLD_H = 3000, NOTE_W = 210;
const tilt = (id) => { let x = 0; for (const c of id) x = (x * 31 + c.charCodeAt(0)) % 997; return ((x % 50) - 25) / 10; };
const boardsOf = (sec) => store.get('sections', sec.id)?.boards || [{ id: 'main', name: 'Main board' }];
const deskInk = (sec, b) => (b === 'main' ? `desk:${sec.id}` : `desk:${sec.id}:${b}`);
const zoomKey = (sec, b) => `sp-zoom-${sec.id}-${b}`;

function boardMenu(anchor, sec, cur, setBoard) {
  const boards = boardsOf(sec);
  menu(anchor, [
    ...boards.map((b) => ({ label: `${b.id === cur ? '✓  ' : ''}${b.name}`, run: () => setBoard(b.id) })),
    '-',
    { label: 'New board', run: () => nameSheet('New board', '', (name) => { const id = store.uid(); store.put('sections', { id: sec.id, boards: [...boards, { id, name }] }); setBoard(id); }) },
    { label: 'Rename this board', run: () => nameSheet('Rename board', boards.find((b) => b.id === cur)?.name || '', (name) => { store.put('sections', { id: sec.id, boards: boards.map((b) => (b.id === cur ? { ...b, name } : b)) }); bus.rerender(); }) },
    boards.length > 1 ? { label: 'Delete this board', danger: true, run: async () => {
      if (!(await confirmSheet('Delete this board?', 'Its notes and drawing go too.', 'Delete'))) return;
      for (const n of allIdeas(sec).filter((x) => (x.board || 'main') === cur)) { store.remove('notes', n.id); store.remove('ink', `postit:${n.id}`); }
      store.remove('ink', deskInk(sec, cur));
      store.put('sections', { id: sec.id, boards: boards.filter((b) => b.id !== cur) });
      setBoard(boards.find((b) => b.id !== cur).id);
    } } : null,
  ]);
}
function nameSheet(title, value, done) {
  let v = value;
  const input = h('input', { value: v, placeholder: 'e.g. Studio tour video, Holiday campaign', oninput: (e) => { v = e.target.value; } });
  sheet(title, h('div', { class: 'form' }, h('label', {}, 'Name', input)), { actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', run: () => { if (!v.trim()) { toast('Give it a name'); return false; } done(v.trim()); } }] });
  setTimeout(() => input.focus(), 50);
}

function ideaBoard(sec) {
  const boards = boardsOf(sec);
  let cur = localStorage.getItem(`sp-board-${sec.id}`) || 'main';
  if (!boards.some((b) => b.id === cur)) cur = boards[0].id;
  const setBoard = (id) => { try { localStorage.setItem(`sp-board-${sec.id}`, id); } catch {} state.deskScroll = null; bus.rerender(); };
  const ideas = allIdeas(sec).filter((n) => (n.board || 'main') === cur);
  let zoom = Number(localStorage.getItem(zoomKey(sec, cur))) || 0.8;

  const scroller = h('div', { class: 'desk-scroll' });
  const sizer = h('div', { class: 'desk-sizer' });
  const world = h('div', { class: 'desk', style: { width: `${WORLD_W}px`, height: `${WORLD_H}px` } });
  const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  lines.setAttribute('class', 'desk-lines'); lines.setAttribute('width', WORLD_W); lines.setAttribute('height', WORLD_H);
  const layer = h('div', { class: 'desk-notes' });
  world.append(lines, layer);
  sizer.append(world);
  scroller.append(sizer);
  const zoomLabel = h('span', { class: 'zoom-pct' });
  const applyZoom = (z, cx, cy) => {
    const old = zoom;
    zoom = Math.max(0.3, Math.min(2, z));
    // keep the point under the fingers (or the middle) in place
    const px = cx ?? scroller.clientWidth / 2, py = cy ?? scroller.clientHeight / 2;
    const wx = (scroller.scrollLeft + px) / old, wy = (scroller.scrollTop + py) / old;
    world.style.transform = `scale(${zoom})`;
    sizer.style.width = `${WORLD_W * zoom}px`; sizer.style.height = `${WORLD_H * zoom}px`;
    scroller.scrollLeft = wx * zoom - px; scroller.scrollTop = wy * zoom - py;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    try { localStorage.setItem(zoomKey(sec, cur), String(zoom)); } catch {}
  };

  ideas.forEach((n, i) => {
    if (n.x == null) { n.x = 200 + (i % 6) * 250; n.y = 200 + Math.floor(i / 6) * 260; store.put('notes', { id: n.id, x: n.x, y: n.y }, { quiet: true }); }
  });
  const els = new Map();
  const drawLines = () => {
    lines.replaceChildren();
    for (const n of ideas) {
      if (!n.parentId) continue;
      const a = els.get(n.parentId), b = els.get(n.id);
      if (!a || !b) continue;
      const ax = a.offsetLeft + a.offsetWidth / 2, ay = a.offsetTop + a.offsetHeight / 2;
      const bx = b.offsetLeft + b.offsetWidth / 2, by = b.offsetTop + b.offsetHeight / 2;
      const mx = (ax + bx) / 2;
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', `M${ax},${ay} C${mx},${ay} ${mx},${by} ${bx},${by}`);
      lines.append(p);
    }
  };
  const center = () => ({ x: Math.round((scroller.scrollLeft + scroller.clientWidth / 2) / zoom - NOTE_W / 2), y: Math.round((scroller.scrollTop + scroller.clientHeight / 2) / zoom - 100) });
  const freeSpot = (c = center()) => {
    const taken = (x, y) => ideas.some((n) => Math.abs(n.x - x) < NOTE_W && Math.abs(n.y - y) < 180);
    for (let r = 0; r < 8; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = Math.max(0, c.x + dx * (NOTE_W + 30)), y = Math.max(0, c.y + dy * 210);
      if (!taken(x, y)) return { x, y };
    }
    return c;
  };
  const ROLE_COLOR = { core: '#FFFFFF', post: '#FFF6C9', hook: '#FBD9E1', note: '#DDEFD9' };
  const add = (role = 'post', color) => {
    const c = role === 'core' && !ideas.some((n) => n.role === 'core') ? { x: Math.round(WORLD_W / 2 - 140), y: Math.round(WORLD_H / 2 - 120) } : freeSpot();
    openCard(newCard(sec.id, 'idea', { x: c.x, y: c.y, stage: 'Idea', role, board: cur, color: color || ROLE_COLOR[role] }), { content: true });
  };
  const branch = (parent, role = 'post') => {
    // look for an open spot to the right of the note first, then above and below it
    const taken = (x, y) => ideas.some((n) => Math.abs(n.x - x) < NOTE_W + 10 && Math.abs(n.y - y) < 190);
    let spot = null;
    for (const dx of [290, 580]) for (const dy of [0, -200, 200, -400, 400]) {
      const x = Math.min(WORLD_W - NOTE_W - 20, (parent.x || 0) + dx), y = Math.max(0, Math.min(WORLD_H - 200, (parent.y || 0) + dy));
      if (!spot && !taken(x, y)) spot = { x, y };
    }
    spot = spot || freeSpot({ x: (parent.x || 0) + 290, y: parent.y || 0 });
    openCard(newCard(sec.id, 'idea', { parentId: parent.id, board: cur, x: spot.x, y: spot.y, role, color: role === 'note' ? parent.color : ROLE_COLOR[role], stage: 'Idea' }), { content: true });
  };
  for (const n of ideas) {
    const ink = store.get('ink', `postit:${n.id}`);
    const role = n.role || 'post';
    const w = role === 'core' ? 280 : role === 'hook' ? 190 : NOTE_W;
    const btn = (label, r) => h('button', { class: 'desk-branch', onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); branch(n, r); } }, label);
    const el = h('div', { class: `desk-note role-${role}`, style: { left: `${n.x}px`, top: `${n.y}px`, width: `${w}px`, background: n.color || ROLE_COLOR[role], transform: role === 'core' ? 'none' : `rotate(${tilt(n.id)}deg)` } },
      role !== 'note' ? h('div', { class: 'desk-role' }, ({ core: 'Main piece', post: 'Post or video', hook: 'Hook' })[role]) : null,
      n.title ? h('div', { class: 'postit-title' }, n.title) : null,
      h('div', { class: 'postit-ink' }),
      n.text ? h('div', { class: 'postit-text' }, n.text) : null,
      !n.title && !n.text && !ink?.strokes?.length ? h('div', { class: 'postit-text faint' }, 'Tap to write') : null,
      role === 'post' && (n.platform || n.date) ? h('div', { class: 'postit-meta' }, [n.platform, n.date ? D.fmtShort(n.date) : null, stageOf(n) !== 'Idea' ? stageOf(n) : null].filter(Boolean).join('  ·  ')) : null,
      h('div', { class: 'desk-btns' },
        role === 'core' ? [btn('+ Post', 'post'), btn('+ Hook', 'hook')] : role === 'post' ? [btn('+ Hook', 'hook')] : role === 'note' ? [btn('+ Branch', 'note')] : null));
    if (ink?.strokes?.length) queueMicrotask(() => { const t = inkPreview(ink.strokes.slice(0, 600), w - 28, { maxH: 220 }); if (t) el.querySelector('.postit-ink').append(t); });
    let start = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.desk-branch')) return;
      e.stopPropagation();
      start = { px: e.clientX, py: e.clientY, x: n.x, y: n.y, moved: false, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = (e.clientX - start.px) / zoom, dy = (e.clientY - start.py) / zoom;
      if (!start.moved && Math.hypot(dx, dy) < 6) return;
      start.moved = true; el.classList.add('lifted');
      n.x = Math.max(0, Math.min(WORLD_W - w, start.x + dx)); n.y = Math.max(0, Math.min(WORLD_H - 120, start.y + dy));
      el.style.left = `${n.x}px`; el.style.top = `${n.y}px`;
      drawLines();
    });
    const end = (e) => {
      if (!start || e.pointerId !== start.id) return;
      const was = start; start = null; el.classList.remove('lifted');
      if (was.moved) store.put('notes', { id: n.id, x: Math.round(n.x), y: Math.round(n.y) }, { quiet: true });
      else openCard(n, { content: true });
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', () => { if (start) { start = null; el.classList.remove('lifted'); } });
    el.style.touchAction = 'none';
    els.set(n.id, el);
    layer.append(el);
  }
  // pinch to zoom with two fingers
  const touches = new Map(); let pinch = null;
  scroller.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom }; } }, true);
  scroller.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size === 2) { const [a, b] = [...touches.values()]; const r = scroller.getBoundingClientRect(); applyZoom(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top); }
  }, true);
  const lift = (e) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; };
  scroller.addEventListener('pointerup', lift, true); scroller.addEventListener('pointercancel', lift, true);
  scroller.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); const r = scroller.getBoundingClientRect(); applyZoom(zoom * (1 - e.deltaY / 300), e.clientX - r.left, e.clientY - r.top); }, { passive: false });

  queueMicrotask(() => {
    drawLines();
    inkPad(world, deskInk(sec, cur), { logicalH: 1000 * WORLD_H / WORLD_W, label: 'Board drawing' });
    world.style.transformOrigin = '0 0';
    applyZoom(zoom);
    const saved = state.deskScroll;
    if (saved) { scroller.scrollLeft = saved[0]; scroller.scrollTop = saved[1]; }
    else if (ideas.length) { const minX = Math.min(...ideas.map((n) => n.x)), minY = Math.min(...ideas.map((n) => n.y)); scroller.scrollLeft = Math.max(0, (minX - 60) * zoom); scroller.scrollTop = Math.max(0, (minY - 60) * zoom); }
    else { scroller.scrollLeft = 100 * zoom; scroller.scrollTop = 100 * zoom; }
  });
  scroller.addEventListener('scroll', () => { state.deskScroll = [scroller.scrollLeft, scroller.scrollTop]; }, { passive: true });
  const fit = () => {
    if (!ideas.length) { applyZoom(0.8); return; }
    const minX = Math.min(...ideas.map((n) => n.x)), minY = Math.min(...ideas.map((n) => n.y));
    const maxX = Math.max(...ideas.map((n) => n.x + NOTE_W)), maxY = Math.max(...ideas.map((n) => n.y + 260));
    const z = Math.min(1.2, (scroller.clientWidth - 40) / (maxX - minX), (scroller.clientHeight - 40) / (maxY - minY));
    applyZoom(z, 0, 0); scroller.scrollLeft = (minX - 20) * zoom; scroller.scrollTop = (minY - 20) * zoom;
  };
  const curName = boards.find((b) => b.id === cur)?.name || 'Main board';
  const swatch = (c) => h('button', { class: 'desk-swatch', style: { background: c }, 'aria-label': 'New sticky note in this color', onclick: () => add('note', c) });
  return h('div', { class: 'desk-wrap' },
    h('div', { class: 'desk-bar' },
      h('button', { class: 'board-pick', onclick: (e) => boardMenu(e.currentTarget, sec, cur, setBoard) }, curName, icon('down', 16)),
      h('span', { class: 'desk-count' }, `${boards.length} board${boards.length === 1 ? '' : 's'}`),
      h('div', { class: 'desk-tools' },
        !ideas.some((n) => n.role === 'core') ? h('button', { class: 'btn primary', onclick: () => add('core') }, 'Main piece') : null,
        h('button', { class: 'btn', onclick: () => add('post') }, 'Post idea'),
        h('button', { class: 'btn', onclick: () => add('hook') }, 'Hook'),
        h('div', { class: 'desk-swatches', title: 'Plain sticky note' }, NOTE_COLORS.slice(0, 6).map(swatch)),
        h('div', { class: 'desk-zoom' },
          h('button', { class: 'icon-btn', 'aria-label': 'Zoom out', onclick: () => applyZoom(zoom - 0.15) }, '−'),
          zoomLabel,
          h('button', { class: 'icon-btn', 'aria-label': 'Zoom in', onclick: () => applyZoom(zoom + 0.15) }, '+'),
          h('button', { class: 'btn sm', onclick: fit }, 'Fit')))),
    h('div', { class: 'desk-frame' }, scroller,
      !ideas.length ? h('div', { class: 'desk-empty' },
        h('h3', {}, 'Start with one piece of content'),
        h('p', {}, 'Put the main video, shoot or idea in the middle. Then branch out every post you can make from it, and the hooks you could open with.'),
        h('button', { class: 'btn primary', onclick: () => add('core') }, 'Add the main piece')) : null),
    h('p', { class: 'ccal-tip' }, 'Drag notes anywhere. Use + Post and + Hook to branch out. Posts you add here also show up in the Pipeline. Draw on the board with your Pencil. Pinch to zoom.'));
}

// Bring posts over from the tahitis.lab socials dashboard ("Copy for planner" there, paste here).
function importSocials(sec) {
  const box = h('textarea', { class: 'input', rows: 8, placeholder: 'Paste what you copied from the socials dashboard', style: { width: '100%', fontSize: '16px' } });
  const body = h('div', {}, h('p', {}, 'Posts you send from the socials dashboard on this site are added automatically when you open Content. If you copied them instead, paste here.'), box);
  sheet('Import from socials', body, { actions: [{ label: 'Cancel' }, { label: 'Import', kind: 'primary', run: () => {
    let list;
    try { list = JSON.parse(box.value); } catch { toast('That does not look like posts from the dashboard.'); return false; }
    if (!Array.isArray(list)) list = [list];
    const { added, updated } = importList(sec, list);
    if (!added && !updated) { toast('No posts found in what you pasted.'); return false; }
    toast(`Added ${added} post${added === 1 ? '' : 's'}${updated ? `, updated ${updated}` : ''}`);
    bus.rerender();
  } }] });
  setTimeout(() => box.focus(), 50);
}

function importList(sec, list) {
  const existing = posts(sec);
  let added = 0, updated = 0;
  for (const x of list) {
    if (!x || typeof x !== 'object' || !x.title) continue;
    const title = String(x.title).slice(0, 200);
    const platform = PLATFORMS.find((p) => p.toLowerCase() === String(x.platform || '').toLowerCase()) || 'Other';
    const stage = STAGES.includes(x.stage) ? x.stage : 'Idea';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(x.date || '') ? x.date : '';
    const pillar = x.pillar ? String(x.pillar) : '';
    const fields = { title, platform, stage, date: date || null, pillar: pillar || null, pillars: pillar ? [pillar] : [], text: x.text ? String(x.text) : '' };
    const twin = existing.find((n) => (n.title || '').trim().toLowerCase() === title.trim().toLowerCase() && (n.platform || '') === platform);
    if (twin) { store.put('notes', { id: twin.id, ...fields, stage: STAGES.indexOf(twin.stage) > STAGES.indexOf(stage) ? twin.stage : stage, date: fields.date || twin.date || null, text: fields.text || twin.text || '' }); syncPostEvent(twin.id); updated++; }
    else { const n = newCard(sec.id, 'idea', { role: 'post', ...fields }); syncPostEvent(n.id); added++; }
  }
  return { added, updated };
}

// Posts sent from the socials dashboard (same site) wait in localStorage until the Content view opens.
const INBOX = 'sp-socials-inbox';
let inboxBusy = false;
function drainSocialsInbox(sec) {
  if (inboxBusy) return;
  let list;
  try { list = JSON.parse(localStorage.getItem(INBOX) || '[]'); } catch { list = []; }
  if (!Array.isArray(list) || !list.length) return;
  inboxBusy = true;
  localStorage.removeItem(INBOX);
  setTimeout(() => {
    try {
      const { added, updated } = importList(sec, list);
      if (added || updated) { toast(`From socials: added ${added}${updated ? `, updated ${updated}` : ''}`); bus.rerender(); }
    } finally { inboxBusy = false; }
  }, 0);
}

