// Moving handwritten ideas around: brainstorm post-it -> project, and anything -> Content.
import * as store from '../store.js';
import { cropStrokes } from '../ink.js';
import { NOTE_COLORS } from './board.js';
import { h, fill, sheet } from '../ui.js';
import { inkPad } from './inkpad.js';

export const contentSection = () => store.all('sections').find((s) => s.type === 'content' && !s.deleted);

// copy handwriting from one page to another, optionally shrunk to fit a height
export function copyInk(fromId, toId, { fitH = 0, fitW = 980 } = {}) {
  const src = store.get('ink', fromId);
  if (!src?.strokes?.length) return false;
  let strokes = src.strokes;
  let h = src.h;
  if (fitH) {
    const c = cropStrokes(strokes, 6);
    const k = Math.min(1, fitH / Math.max(1, c.h), fitW / Math.max(1, c.w));
    strokes = c.strokes.map((s) => ({ ...s, w: (s.w || 2) * Math.max(k, 0.5), pts: s.pts.map((v, i) => (i % 3 === 2 ? v : Math.round(v * k * 10) / 10)) }));
    h = Math.ceil(c.h * k);
  }
  store.put('ink', { id: toId, strokes, h: Math.max(h || 0, fitH || 0) || undefined });
  return true;
}

// an idea board in Content for one project (board id = project id)
export function ensureProjectBoard(p, name) {
  const cs = contentSection();
  if (!cs) return null;
  const boards = cs.boards || [{ id: 'main', name: 'Main board' }];
  if (!boards.some((b) => b.id === p.id)) store.put('sections', { id: cs.id, boards: [...boards, { id: p.id, name: name || p.name || 'Project board' }] });
  return cs;
}

// send handwriting to Content as an idea card
export function sendToContent(inkId, { board = 'main', color } = {}) {
  const cs = contentSection();
  if (!cs) return null;
  const onBoard = store.all('notes').filter((n) => n.section === cs.id && n.kind === 'idea' && (n.board || 'main') === board);
  const role = onBoard.some((n) => n.role === 'core') ? 'post' : 'core';
  const n = store.put('notes', { id: store.uid(), section: cs.id, kind: 'idea', role, board, stage: 'Idea', title: '', text: '', color: color || NOTE_COLORS[onBoard.length % NOTE_COLORS.length], createdAt: Date.now() });
  copyInk(inkId, `postit:${n.id}`);
  return { cs, n };
}

export function openContentBoard(board) {
  const cs = contentSection();
  if (!cs) return;
  try { localStorage.setItem(`sp-board-${cs.id}`, board); localStorage.setItem('sp-content-tab', 'brainstorm'); localStorage.setItem('sp-content-jump', 'brainstorm'); } catch {}
  return cs.id;
}

// ---------- the brief: tags plus a handwritten workup, for ideas and projects ----------

export const BRIEF = [
  ['what', 'Brief', 420],
  ['done', 'Requirements', 420],
  ['plan', 'Plan', 620],
  ['when', 'Estimated time', 200],
];
export const DEFAULT_TAGS = ['Content', 'Portfolio', 'Design', 'Career', 'Side hustle', 'Learning', 'Personal', 'Home'];
const projSec = () => store.all('sections').find((s) => s.type === 'projects' && !s.deleted);
export const tagsList = () => projSec()?.tags || DEFAULT_TAGS;

export function briefCount(id) {
  return BRIEF.filter(([k]) => store.get('ink', `brief:${id}:${k}`)?.strokes?.length).length;
}

export function copyBrief(fromId, toId) {
  for (const [k] of BRIEF) copyInk(`brief:${fromId}:${k}`, `brief:${toId}:${k}`);
}
export function removeBrief(id) { for (const [k] of BRIEF) store.remove('ink', `brief:${id}:${k}`); }

export function tagPicker(n, onSave) {
  const row = h('div', { class: 'chip-row tag-row' });
  const draw = () => {
    const cur = new Set(n.tags || []);
    fill(row, [...tagsList().map((t) => h('button', { class: `pick ${cur.has(t) ? 'on' : ''}`, onclick: () => {
      cur.has(t) ? cur.delete(t) : cur.add(t); n.tags = [...cur]; onSave({ tags: n.tags }); draw();
    } }, t)),
    h('button', { class: 'pick add', onclick: () => {
      const inp = h('input', { placeholder: 'New tag', 'aria-label': 'New tag' });
      sheet('New tag', inp, { actions: [{ label: 'Cancel' }, { label: 'Add', kind: 'primary', run: () => {
        const v = inp.value.trim(); if (!v) return;
        const ps = projSec(); if (ps) store.put('sections', { id: ps.id, tags: [...new Set([...tagsList(), v])] });
        n.tags = [...new Set([...(n.tags || []), v])]; onSave({ tags: n.tags }); draw();
      } }] });
      setTimeout(() => inp.focus(), 50);
    } }, '+ Tag')]);
  };
  draw();
  return row;
}

export function briefBlock(n, onSave) {
  const filled = h('span', { class: 'brief-count' });
  const upd = () => { filled.textContent = `${briefCount(n.id)} of ${BRIEF.length} filled in`; };
  upd();
  const wrap = h('div', { class: 'brief' },
    h('div', { class: 'brief-head' }, h('h4', { class: 'proj-h' }, 'Tags')), tagPicker(n, onSave),
    h('div', { class: 'brief-head' }, h('h4', { class: 'proj-h' }, 'Workup'), filled),
    h('p', { class: 'job-hint' }, 'Work it out before you start. If you cannot fill these in yet, it stays an idea.'),
    ...BRIEF.map(([k, label, ht]) => {
      const pad = h('div', { class: 'job-strip lined' });
      queueMicrotask(() => inkPad(pad, `brief:${n.id}:${k}`, { logicalH: ht, grow: true, minH: ht, label, onChange: () => setTimeout(upd, 0) }));
      return h('div', { class: 'job-field' }, h('span', { class: 'pick-label' }, label), pad);
    }));
  return wrap;
}
