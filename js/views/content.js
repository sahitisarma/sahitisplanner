// Content: ideas as a collage of cards, and a content calendar of what posts when.
import { h, fill } from '../ui.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { icon } from '../icons.js';
import { collage, notesOf, newCard, openCard, NOTE_COLORS } from './board.js';
import { checklistPage } from './checklist.js';
import { bus } from '../bus.js';
import { inkPad } from './inkpad.js';
import { thumbnail } from '../ink.js';

const state = { tab: localStorage.getItem('sp-content-tab') || 'ideas', month: D.startOfMonth(D.todayKey()) };

export function renderContent(host, sec, { compact = false } = {}) {
  if (compact) { host.append(miniUpcoming(sec)); return; }
  const setTab = (t) => { state.tab = t; try { localStorage.setItem('sp-content-tab', t); } catch {} draw(); };
  const tabs = h('div', { class: 'seg' });
  const body = h('div', {});
  const draw = () => {
    fill(tabs, [['ideas', 'Idea board'], ['calendar', 'Calendar'], ['todo', 'To-do']].map(([k, l]) => h('button', { class: state.tab === k ? 'on' : '', onclick: () => setTab(k) }, l)));
    fill(body,
      state.tab === 'ideas' ? ideaBoard(sec)
        : state.tab === 'todo' ? checklistPage(`list:${sec.id}`, { minRows: 30, label: 'Content to-do page' })
          : calendar(sec));
  };
  draw();
  host.append(h('div', { class: 'content-view' }, h('div', { class: 'sub-head' }, tabs), body));
}

function calendar(sec) {
  const ideas = notesOf(sec.id, 'idea').filter((n) => n.date);
  const m = state.month;
  const first = D.parseKey(m);
  const start = D.addDays(m, -first.getDay());
  const today = D.todayKey();
  const wrap = h('div', { class: 'ccal' });
  const step = (k) => { state.month = D.addMonths(state.month, k); bus.rerender(); };
  const head = h('div', { class: 'ccal-head' },
    h('button', { class: 'icon-btn', 'aria-label': 'Previous month', onclick: () => step(-1) }, icon('left')),
    h('h3', { class: 'ccal-title' }, D.fmtMonth(m)),
    h('button', { class: 'icon-btn', 'aria-label': 'Next month', onclick: () => step(1) }, icon('right')));
  const grid = h('div', { class: 'ccal-grid' }, D.DOW_SHORT.map((d) => h('div', { class: 'ccal-dow' }, d)));
  for (let i = 0; i < 42; i++) {
    const day = D.addDays(start, i);
    const inMonth = day.slice(0, 7) === m.slice(0, 7);
    const posts = ideas.filter((n) => n.date === day);
    grid.append(h('div', { class: `ccal-cell ${inMonth ? '' : 'out'} ${day === today ? 'today' : ''}`,
      onclick: (e) => { if (e.target.closest('.ccal-post')) return; openCard(newCard(sec.id, 'idea', { date: day, stage: 'Idea' }), { content: true }); } },
      h('span', { class: 'ccal-num' }, String(D.parseKey(day).getDate())),
      posts.map((n) => h('button', { class: `ccal-post ${n.stage === 'Posted' ? 'done' : ''}`, style: { background: n.color || NOTE_COLORS[0] }, onclick: () => openCard(n, { content: true }) },
        n.title || n.text?.slice(0, 30) || 'Untitled'))));
  }
  fill(wrap, head, grid, h('p', { class: 'ccal-tip' }, 'Tap a day to plan a post there.'));
  return wrap;
}

function miniUpcoming(sec) {
  const today = D.todayKey();
  const next = notesOf(sec.id, 'idea').filter((n) => n.date && n.date >= today && n.stage !== 'Posted').sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
  return h('div', { class: 'mini-list' }, next.length ? next.map((n) => h('button', { class: 'mini-row', onclick: () => openCard(n, { content: true }) },
    h('span', { class: 'mini-date' }, D.fmtShort(n.date)), h('span', {}, n.title || 'Untitled'))) : h('p', { class: 'collage-empty' }, 'No posts planned yet.'));
}

// ---------- idea board: a messy whiteboard desk ----------
// Post-its sit anywhere and can be dragged around. "Branch" grows a new note off one,
// joined by a line, so ideas can be mapped out. The Pencil draws on the board itself.
const WORLD_W = 2600, WORLD_H = 1800, NOTE_W = 210;
const tilt = (id) => { let x = 0; for (const c of id) x = (x * 31 + c.charCodeAt(0)) % 997; return ((x % 70) - 35) / 10; }; // -3.5..3.5 degrees

function ideaBoard(sec) {
  const ideas = notesOf(sec.id, 'idea');
  const scroller = h('div', { class: 'desk-scroll' });
  const world = h('div', { class: 'desk', style: { width: `${WORLD_W}px`, height: `${WORLD_H}px` } });
  const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  lines.setAttribute('class', 'desk-lines'); lines.setAttribute('width', WORLD_W); lines.setAttribute('height', WORLD_H);
  const layer = h('div', { class: 'desk-notes' });
  world.append(lines, layer);
  scroller.append(world);

  // place notes that don't have a spot yet in a loose scatter
  ideas.forEach((n, i) => {
    if (n.x == null) { n.x = 80 + (i % 6) * 250 + (tilt(n.id) * 6); n.y = 80 + Math.floor(i / 6) * 260 + (tilt(n.id + 'y') * 8); store.put('notes', { id: n.id, x: n.x, y: n.y }, { quiet: true }); }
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
  const branch = (parent) => {
    const kids = ideas.filter((x) => x.parentId === parent.id).length;
    const c = newCard(sec.id, 'idea', { parentId: parent.id, x: Math.min(WORLD_W - NOTE_W - 20, (parent.x || 0) + 270), y: Math.min(WORLD_H - 200, (parent.y || 0) + kids * 150 - 60), color: parent.color, stage: 'Idea' });
    openCard(c, { content: true });
  };
  for (const n of ideas) {
    const ink = store.get('ink', `postit:${n.id}`);
    const el = h('div', { class: 'desk-note', style: { left: `${n.x}px`, top: `${n.y}px`, width: `${NOTE_W}px`, background: n.color || NOTE_COLORS[0], transform: `rotate(${tilt(n.id)}deg)` } },
      n.title ? h('div', { class: 'postit-title' }, n.title) : null,
      h('div', { class: 'postit-ink' }),
      n.text ? h('div', { class: 'postit-text' }, n.text) : null,
      (n.date || (n.stage && n.stage !== 'Idea')) ? h('div', { class: 'postit-meta' }, [n.date ? D.fmtShort(n.date) : null, n.stage !== 'Idea' ? n.stage : null].filter(Boolean).join('  ·  ')) : null,
      !n.title && !n.text && !ink?.strokes?.length ? h('div', { class: 'postit-text faint' }, 'Tap to write') : null,
      h('button', { class: 'desk-branch', onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); branch(n); } }, 'Branch'));
    if (ink?.strokes?.length) queueMicrotask(() => el.querySelector('.postit-ink').append(thumbnail(ink.strokes.slice(0, 600), NOTE_W - 28, 1000, Math.max(200, ink.h || 500))));
    // drag with a finger or the Pencil; a tap opens it
    let start = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.desk-branch')) return;
      e.stopPropagation();
      start = { px: e.clientX, py: e.clientY, x: n.x, y: n.y, moved: false, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.px, dy = e.clientY - start.py;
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
    el.addEventListener('pointercancel', (e) => { if (start) { start = null; el.classList.remove('lifted'); } });
    el.style.touchAction = 'none';
    els.set(n.id, el);
    layer.append(el);
  }
  queueMicrotask(() => {
    drawLines();
    // the Pencil draws right on the board, under the notes
    inkPad(world, `desk:${sec.id}`, { logicalH: 1000 * WORLD_H / WORLD_W, label: 'Idea board drawing' });
    const saved = state.deskScroll; if (saved) { scroller.scrollLeft = saved[0]; scroller.scrollTop = saved[1]; }
  });
  scroller.addEventListener('scroll', () => { state.deskScroll = [scroller.scrollLeft, scroller.scrollTop]; }, { passive: true });
  const add = () => {
    const x = scroller.scrollLeft + scroller.clientWidth / 2 - NOTE_W / 2 + (Math.random() * 60 - 30);
    const y = scroller.scrollTop + scroller.clientHeight / 2 - 100 + (Math.random() * 60 - 30);
    openCard(newCard(sec.id, 'idea', { x: Math.round(x), y: Math.round(y), stage: 'Idea' }), { content: true });
  };
  return h('div', { class: 'desk-wrap' },
    h('div', { class: 'desk-bar' }, h('button', { class: 'btn primary', onclick: add }, 'New post-it'),
      h('span', { class: 'desk-tip' }, 'Drag notes anywhere. Branch to grow an idea. Draw on the board with your Pencil.')),
    scroller);
}
