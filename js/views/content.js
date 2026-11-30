// Content: ideas as a collage of cards, and a content calendar of what posts when.
import { h, fill, sheet, toast, menu, confirmSheet } from '../ui.js';
import { dragTo } from '../drag.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { icon } from '../icons.js';
import { notesOf, newCard, openCard, NOTE_COLORS, STAGES, pillarsOf } from './board.js';
import { checklistPage } from './checklist.js';
import { bus } from '../bus.js';
import { inkPad } from './inkpad.js';
import { thumbnail, inkPreview } from '../ink.js';

const state = { tab: localStorage.getItem('sp-content-tab') || 'plan', month: D.startOfMonth(D.todayKey()) };
if (state.tab === 'ideas') state.tab = 'brainstorm';
const posts = (sec) => notesOf(sec.id, 'idea');
const stageOf = (n) => n.stage || 'Idea';
const thumbOf = (n, w) => { const ink = store.get('ink', `postit:${n.id}`); return ink?.strokes?.length ? inkPreview(ink.strokes.slice(0, 600), w) : null; };
const open = (n) => openCard(n, { content: true });

export function renderContent(host, sec, { compact = false } = {}) {
  if (compact) { host.append(miniUpcoming(sec)); return; }
  const setTab = (t) => { state.tab = t; try { localStorage.setItem('sp-content-tab', t); } catch {} draw(); };
  const tabs = h('div', { class: 'seg' });
  const btns = h('span', {});
  const body = h('div', {});
  const draw = () => {
    fill(tabs, [['plan', 'Pipeline'], ['calendar', 'Calendar'], ['brainstorm', 'Brainstorm'], ['hooks', 'Hooks'], ['todo', 'To-do']].map(([k, l]) => h('button', { class: state.tab === k ? 'on' : '', onclick: () => setTab(k) }, l)));
    fill(btns, h('div', { class: 'head-btns' },
      state.tab === 'plan' ? h('button', { class: 'btn', onclick: () => editPillars(sec) }, 'Pillars') : null,
      ['plan', 'calendar'].includes(state.tab) ? h('button', { class: 'btn primary', onclick: () => open(newCard(sec.id, 'idea', { stage: 'Idea' })) }, 'New idea') : null));
    fill(body,
      state.tab === 'plan' ? pipeline(sec)
        : state.tab === 'brainstorm' ? ideaBoard(sec)
          : state.tab === 'hooks' ? hooks(sec)
            : state.tab === 'todo' ? checklistPage(`list:${sec.id}`, { minRows: 30, label: 'Content to-do page' })
              : calendar(sec));
  };
  draw();
  host.append(h('div', { class: 'content-view' }, h('div', { class: 'sub-head' }, tabs, btns), body));
}

// One card per post. It moves left to right as you make it.
function pipeline(sec) {
  const all = posts(sec);
  const today = D.todayKey(), weekEnd = D.addDays(today, 6);
  const thisWeek = all.filter((n) => n.date && n.date >= today && n.date <= weekEnd && stageOf(n) !== 'Posted').length;
  const ready = all.filter((n) => ['Editing', 'Scheduled'].includes(stageOf(n))).length;
  const postedMonth = all.filter((n) => stageOf(n) === 'Posted' && (n.date || '').startsWith(today.slice(0, 7))).length;
  const pillars = pillarsOf(sec);
  const pColor = (name) => pillars.find((p) => p.name === name)?.color;
  return h('div', {},
    h('div', { class: 'job-summary content-stats' },
      stat(thisWeek, 'Posting this week'), stat(ready, 'Almost ready'), stat(all.filter((n) => stageOf(n) === 'Idea').length, 'Ideas waiting'), stat(postedMonth, 'Posted this month')),
    h('div', { class: 'job-board pipe-board' }, STAGES.map((st) => {
      const list = all.filter((n) => stageOf(n) === st).sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || (b.createdAt || 0) - (a.createdAt || 0));
      return h('div', { class: 'job-col', 'data-stage': st },
        h('div', { class: 'job-col-head' }, h('span', {}, st), h('span', { class: 'job-count' }, String(list.length))),
        st === 'Idea' ? quickWrite(sec) : null,
        list.map((n) => {
          const el = h('div', { class: 'job-card pipe-card', role: 'button', tabindex: 0, style: { '--pc': pColor(n.pillar) || 'transparent' } },
            n.title ? h('div', { class: 'job-co' }, n.title) : null,
            h('div', { class: 'job-ink' }),
            !n.title && !store.get('ink', `postit:${n.id}`)?.strokes?.length ? h('div', { class: 'job-role faint' }, n.text?.slice(0, 60) || 'Untitled idea') : null,
            h('div', { class: 'job-meta' }, [n.platform, n.pillar, n.date ? D.fmtShort(n.date) : null].filter(Boolean).join('  ·  ')));
          queueMicrotask(() => { const t = thumbOf(n, Math.max(120, el.clientWidth - 24 || 150)); if (t) el.querySelector('.job-ink').append(t); });
          dragTo(el, { targets: '.pipe-board .job-col', onTap: () => open(n), onDrop: (z) => {
            const st2 = z.dataset.stage; if (!st2 || st2 === stageOf(n)) return;
            store.put('notes', { id: n.id, stage: st2 }); toast(`Moved to ${st2}`); bus.rerender();
          } });
          return el;
        }));
    })),
    h('p', { class: 'ccal-tip' }, 'Drag a card to the next step. Press and hold first if you are using your finger.'));
}
// Write an idea straight onto the board: when you stop writing, it becomes a card.
function quickWrite(sec) {
  const id = `quick:${sec.id}`;
  const pad = h('div', { class: 'quick-pad', 'data-nodrag': '' });
  const wrap = h('div', { class: 'quick-wrap' }, pad, h('div', { class: 'quick-tip' }, 'Write an idea here'));
  let t = null;
  queueMicrotask(() => inkPad(pad, id, { logicalH: 640, label: 'Write a new idea', onChange: (strokes) => {
    clearTimeout(t);
    if (!strokes.length) return;
    t = setTimeout(() => {
      const cur = store.get('ink', id);
      if (!cur?.strokes?.length) return;
      const n = newCard(sec.id, 'idea', { stage: 'Idea' });
      store.put('ink', { id: `postit:${n.id}`, strokes: cur.strokes, h: 500 });
      store.put('ink', { id, strokes: [] });
      bus.rerender();
    }, 1600);
  } }));
  return wrap;
}

const stat = (n, l) => h('div', { class: 'job-stat' }, h('div', { class: 'job-stat-n' }, String(n)), h('div', { class: 'job-stat-l' }, l));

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
  const step = (k) => { state.month = D.addMonths(state.month, k); bus.rerender(); };
  const head = h('div', { class: 'ccal-head' },
    h('button', { class: 'icon-btn', 'aria-label': 'Previous month', onclick: () => step(-1) }, icon('left')),
    h('h3', { class: 'ccal-title' }, D.fmtMonth(m)),
    h('button', { class: 'icon-btn', 'aria-label': 'Next month', onclick: () => step(1) }, icon('right')));
  const chip = (n) => {
    const el = h('div', { class: `ccal-post ${stageOf(n) === 'Posted' ? 'done' : ''}`, role: 'button', style: { background: n.color || NOTE_COLORS[0], '--pc': pColor(n.pillar) || 'transparent' } },
      h('span', { class: 'ccal-post-t' }, n.title || n.text?.slice(0, 30) || 'Untitled'), h('span', { class: 'ccal-post-s' }, [n.platform, stageOf(n) !== 'Idea' ? stageOf(n) : null].filter(Boolean).join(' · ')));
    dragTo(el, { targets: '.ccal-cell[data-day], .ccal-tray', onTap: () => open(n), onDrop: (z) => {
      const day = z.dataset.day || null;
      if (day === (n.date || null)) return;
      store.put('notes', { id: n.id, date: day }); toast(day ? `Moved to ${D.fmtShort(day)}` : 'Moved to unscheduled'); bus.rerender();
    } });
    return el;
  };
  const grid = h('div', { class: 'ccal-grid' }, D.DOW_SHORT.map((d) => h('div', { class: 'ccal-dow' }, d)));
  for (let i = 0; i < 42; i++) {
    const day = D.addDays(start, i);
    const inMonth = day.slice(0, 7) === m.slice(0, 7);
    grid.append(h('div', { class: `ccal-cell ${inMonth ? '' : 'out'} ${day === today ? 'today' : ''}`, 'data-day': day,
      onclick: (e) => { if (e.target.closest('.ccal-post')) return; open(newCard(sec.id, 'idea', { date: day, stage: 'Idea' })); } },
      h('span', { class: 'ccal-num' }, String(D.parseKey(day).getDate())),
      dated.filter((n) => n.date === day).map(chip)));
  }
  const tray = h('div', { class: 'ccal-tray' },
    h('h4', {}, 'Not scheduled yet'),
    unscheduled.length ? unscheduled.map(chip) : h('p', { class: 'subs-empty' }, 'Every idea has a day.'));
  return h('div', { class: 'ccal' }, head, h('div', { class: 'ccal-split' }, grid, tray),
    h('p', { class: 'ccal-tip' }, 'Tap a day to plan a post. Drag posts between days, or from the list onto a day.'));
}

// A lined page for hooks, caption lines and title ideas.
function hooks(sec) {
  return h('div', { class: 'hooks-view' },
    h('p', { class: 'job-hint' }, 'Hooks, first lines, caption ideas and titles. Check one off when you use it.'),
    checklistPage(`hooks:${sec.id}`, { minRows: 30, label: 'Hooks page' }));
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

function miniUpcoming(sec) {
  const today = D.todayKey();
  const all = posts(sec);
  const next = all.filter((n) => n.date && n.date >= today && stageOf(n) !== 'Posted').sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
  return h('div', {},
    h('div', { class: 'job-summary' }, stat(next.filter((n) => n.date <= D.addDays(today, 6)).length, 'This week'), stat(all.filter((n) => stageOf(n) === 'Idea').length, 'Ideas')),
    h('div', { class: 'mini-list' }, next.length ? next.map((n) => h('button', { class: 'mini-row', onclick: () => open(n) },
      h('span', { class: 'mini-date' }, D.fmtShort(n.date)), h('span', {}, n.title || 'Untitled'), h('span', { class: 'mini-stage' }, stageOf(n)))) : h('p', { class: 'collage-empty' }, 'No posts planned yet.')));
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
      for (const n of posts(sec).filter((x) => (x.board || 'main') === cur)) { store.remove('notes', n.id); store.remove('ink', `postit:${n.id}`); }
      store.remove('ink', deskInk(sec, cur));
      store.put('sections', { id: sec.id, boards: boards.filter((b) => b.id !== cur) });
      setBoard(boards.find((b) => b.id !== cur).id);
    } } : null,
  ]);
}
function nameSheet(title, value, done) {
  let v = value;
  const input = h('input', { value: v, placeholder: 'e.g. Holiday campaign, Brand refresh', oninput: (e) => { v = e.target.value; } });
  sheet(title, h('div', { class: 'form' }, h('label', {}, 'Name', input)), { actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', run: () => { if (!v.trim()) { toast('Give it a name'); return false; } done(v.trim()); } }] });
  setTimeout(() => input.focus(), 50);
}

function ideaBoard(sec) {
  const boards = boardsOf(sec);
  let cur = localStorage.getItem(`sp-board-${sec.id}`) || 'main';
  if (!boards.some((b) => b.id === cur)) cur = boards[0].id;
  const setBoard = (id) => { try { localStorage.setItem(`sp-board-${sec.id}`, id); } catch {} state.deskScroll = null; bus.rerender(); };
  const ideas = posts(sec).filter((n) => (n.board || 'main') === cur);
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
  const add = (color) => { const c = freeSpot(); openCard(newCard(sec.id, 'idea', { x: c.x, y: c.y, stage: 'Idea', board: cur, ...(color ? { color } : {}) }), { content: true }); };
  const branch = (parent) => {
    // look for an open spot to the right of the note first, then above and below it
    const taken = (x, y) => ideas.some((n) => Math.abs(n.x - x) < NOTE_W + 10 && Math.abs(n.y - y) < 190);
    let spot = null;
    for (const dx of [290, 580]) for (const dy of [0, -200, 200, -400, 400]) {
      const x = Math.min(WORLD_W - NOTE_W - 20, (parent.x || 0) + dx), y = Math.max(0, Math.min(WORLD_H - 200, (parent.y || 0) + dy));
      if (!spot && !taken(x, y)) spot = { x, y };
    }
    spot = spot || freeSpot({ x: (parent.x || 0) + 290, y: parent.y || 0 });
    openCard(newCard(sec.id, 'idea', { parentId: parent.id, board: cur, x: spot.x, y: spot.y, color: parent.color, stage: 'Idea' }), { content: true });
  };
  for (const n of ideas) {
    const ink = store.get('ink', `postit:${n.id}`);
    const el = h('div', { class: 'desk-note', style: { left: `${n.x}px`, top: `${n.y}px`, width: `${NOTE_W}px`, background: n.color || NOTE_COLORS[0], transform: `rotate(${tilt(n.id)}deg)` } },
      n.title ? h('div', { class: 'postit-title' }, n.title) : null,
      h('div', { class: 'postit-ink' }),
      n.text ? h('div', { class: 'postit-text' }, n.text) : null,
      !n.title && !n.text && !ink?.strokes?.length ? h('div', { class: 'postit-text faint' }, 'Tap to write') : null,
      h('button', { class: 'desk-branch', onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); branch(n); } }, '+ Branch'));
    if (ink?.strokes?.length) queueMicrotask(() => { const t = inkPreview(ink.strokes.slice(0, 600), NOTE_W - 28, { maxH: 220 }); if (t) el.querySelector('.postit-ink').append(t); });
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
      n.x = Math.max(0, Math.min(WORLD_W - NOTE_W, start.x + dx)); n.y = Math.max(0, Math.min(WORLD_H - 120, start.y + dy));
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
  const swatch = (c) => h('button', { class: 'desk-swatch', style: { background: c }, 'aria-label': 'New sticky note in this color', onclick: () => add(c) });
  return h('div', { class: 'desk-wrap' },
    h('div', { class: 'desk-bar' },
      h('button', { class: 'board-pick', onclick: (e) => boardMenu(e.currentTarget, sec, cur, setBoard) }, curName, icon('down', 16)),
      h('span', { class: 'desk-count' }, `${boards.length} board${boards.length === 1 ? '' : 's'}`),
      h('div', { class: 'desk-tools' },
        h('button', { class: 'btn primary', onclick: () => add() }, 'Sticky note'),
        h('div', { class: 'desk-swatches' }, NOTE_COLORS.slice(0, 6).map(swatch)),
        h('div', { class: 'desk-zoom' },
          h('button', { class: 'icon-btn', 'aria-label': 'Zoom out', onclick: () => applyZoom(zoom - 0.15) }, '−'),
          zoomLabel,
          h('button', { class: 'icon-btn', 'aria-label': 'Zoom in', onclick: () => applyZoom(zoom + 0.15) }, '+'),
          h('button', { class: 'btn sm', onclick: fit }, 'Fit')))),
    scroller,
    h('p', { class: 'ccal-tip' }, 'Drag notes anywhere. Tap + Branch to grow an idea. Draw on the board with your Pencil. Pinch or use the buttons to zoom.'));
}
