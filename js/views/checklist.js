// Checklist pages: lined paper with printed checkboxes in the margin.
// Write anywhere; your writing stays exactly where you put it.
// Tap a box to check off that line. Unchecked lines from earlier days show up
// on today's page (same writing, never a copy) until you check them.
import { h, menu, closeMenu } from '../ui.js';
import { icon } from '../icons.js';
import { bus } from '../bus.js';
import { InkSurface, makeZoomable, thumbnail, Pen } from '../ink.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { registerLive } from './inkpad.js';
import { projLabel } from '../projlabel.js';

import { ROW, TOP } from '../rows.js';
export { ROW, TOP };

export function rowOfStroke(s) {
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 1; i < s.pts.length; i += 3) { if (s.pts[i] < y0) y0 = s.pts[i]; if (s.pts[i] > y1) y1 = s.pts[i]; }
  return Math.max(0, Math.floor(((y0 + y1) / 2 - TOP) / ROW));
}
export function usedRows(rec) {
  const rows = new Set();
  for (const s of rec?.strokes || []) if (s.tool !== 'hl') rows.add(rowOfStroke(s));
  return [...rows].sort((a, b) => a - b);
}

// how deep a line is: 0 main task, 1 subtask, 2 sub-subtask, 3 one more
export const lvl = (sub, k) => (sub?.[k] === true ? 1 : +sub?.[k] || 0);
const MAX_LVL = 3;
// the line plus every deeper line right under it
function familyOf(sub, r, n = 9999) { const rows = [r]; const L = lvl(sub, r); for (let k = r + 1; k < n && lvl(sub, k) > L; k++) rows.push(k); return rows; }
const sinkTimers = new Map();
function toggle(inkId, r, el) {
  const rec = store.get('ink', inkId) || { id: inkId, strokes: [] };
  const checked = { ...(rec.checked || {}) };
  const sub = rec.sub || {};
  const on = !checked[r];
  // Checking a main task also checks the subtasks right under it.
  const rows = familyOf(sub, r);
  for (const k of rows) { if (on) checked[k] = checked[k] || D.todayKey(); else delete checked[k]; }
  const fold = rec.folds?.[r];
  const folds = fold ? { ...rec.folds, [r]: { ...fold, rows: fold.rows.map((x) => ({ ...x, checked: on ? (x.checked || D.todayKey()) : undefined })) } } : null;
  store.put('ink', { id: inkId, checked, ...(folds ? { folds } : {}) }, { quiet: true });
  clearTimeout(sinkTimers.get(inkId));
  const host = el?.closest('.cl-host');
  // Checked from somewhere else (To-Dos' project steps, a carried line): after the
  // lines settle, redraw so the project page and the list both show the same thing.
  sinkTimers.set(inkId, setTimeout(() => { sinkDone(inkId); if (!host) bus.rerender(); }, 700));
  for (const k of rows) {
    (k === r ? el : host?.querySelector(`.cl-box[data-r="${k}"]`))?.classList.toggle('on', on);
    host?.querySelector(`.cl-done[data-r="${k}"]`)?.classList.toggle('on', on);
  }
  return on;
}


// ---------- Done lines sink to the bottom, and leave the next day ----------
const ROW_MAPS = ['checked', 'sub', 'prio', 'repeat', 'folds'];
function rowCount(rec) {
  let n = Math.max(-1, ...usedRows(rec));
  for (const k of ROW_MAPS) for (const r of Object.keys(rec?.[k] || {})) n = Math.max(n, +r);
  return n + 1;
}
// order = old row numbers in their new order
function remapRows(rec, order) {
  const newOf = new Map(order.map((old, i) => [old, i]));
  const out = { strokes: (rec.strokes || []).map((st) => {
    const r = rowOfStroke(st); const n = newOf.get(r);
    if (n == null || n === r) return st;
    const dy = (n - r) * ROW;
    return { ...st, pts: st.pts.map((v, i) => (i % 3 === 1 ? Math.round((v + dy) * 10) / 10 : v)) };
  }) };
  for (const k of ROW_MAPS) {
    if (!rec[k]) continue;
    const m = {};
    for (const [r, v] of Object.entries(rec[k])) { const n = newOf.get(+r); m[n == null ? +r : n] = v; }
    out[k] = m;
  }
  return out;
}
// Unchecked lines first (subtasks stay under their task), then checked ones, then blank lines.
function sinkOrder(rec) {
  const n = rowCount(rec);
  const sub = rec.sub || {}, ch = rec.checked || {};
  const used = new Set(usedRows(rec));
  const marked = (r) => used.has(r) || ROW_MAPS.some((k) => k !== 'checked' && rec[k]?.[r]);
  const groups = [];
  for (let r = 0; r < n; r++) {
    const last = groups[groups.length - 1];
    if (lvl(sub, r) > 0 && last && lvl(sub, last.rows[0]) === 0) last.rows.push(r); else groups.push({ rows: [r] });
  }
  for (const g of groups) {
    const [main, ...subs] = g.rows;
    const nested = subs.some((k) => lvl(sub, k) > 1);
    if (!nested) g.rows = [main, ...subs.filter((r) => !ch[r]), ...subs.filter((r) => ch[r])];
    g.blank = !g.rows.some(marked);
  }
  const pick = (f) => groups.filter(f).reduce((a, g) => a.concat(g.rows), []);
  return [...pick((g) => !g.blank && !ch[g.rows[0]]), ...pick((g) => !g.blank && ch[g.rows[0]]), ...pick((g) => g.blank)];
}
// move one line (with its subtasks) so it lands before line `to`
export function moveLine(inkId, from, to) {
  const rec = store.get('ink', inkId);
  if (!rec) return;
  const n = Math.max(rowCount(rec), to + 1);
  const sub = rec.sub || {};
  const group = [from];
  for (let r = from + 1; r < n && lvl(sub, r) > lvl(sub, from); r++) group.push(r);
  if (to >= from && to <= group[group.length - 1] + 1) return; // dropped where it already is
  const rest = [];
  for (let r = 0; r < n; r++) if (!group.includes(r)) rest.push(r);
  let at = rest.findIndex((r) => r >= to);
  if (at < 0) at = rest.length;
  const order = [...rest.slice(0, at), ...group, ...rest.slice(at)];
  store.put('ink', { id: inkId, ...remapRows(rec, order) }, { quiet: true });
  reflowers.get(inkId)?.();
}
// ---------- fold a task: tuck its subtasks away (like an accordion) ----------
export function addSubtask(inkId, r) {
  const rec = store.get('ink', inkId) || { id: inkId, strokes: [] };
  const sub = rec.sub || {};
  const n = Math.max(rowCount(rec), r + 1);
  const at = familyOf(sub, r, n).pop() + 1; // after the line's current subtasks
  const order = [];
  for (let k = 0; k < at; k++) order.push(k);
  order.push(n + 1000); // the new empty line
  for (let k = at; k < n; k++) order.push(k);
  const moved = remapRows(rec, order);
  const level = Math.min(MAX_LVL, lvl(sub, r) + 1);
  store.put('ink', { id: inkId, ...moved, sub: { ...(moved.sub || {}), [at]: level } }, { quiet: true });
  reflowers.get(inkId)?.();
}
export function foldTask(inkId, r) {
  const rec = store.get('ink', inkId);
  if (!rec) return;
  const sub = rec.sub || {};
  const n = rowCount(rec);
  const kids = familyOf(sub, r, n).slice(1);
  if (!kids.length) return;
  const kidSet = new Set(kids);
  const stash = { rows: kids.map((k) => ({
    strokes: (rec.strokes || []).filter((st) => rowOfStroke(st) === k).map((st) => ({ ...st, pts: st.pts.map((v, i) => (i % 3 === 1 ? Math.round((v - (TOP + k * ROW)) * 10) / 10 : v)) })),
    checked: rec.checked?.[k], prio: rec.prio?.[k], repeat: rec.repeat?.[k], level: lvl(sub, k), folds: rec.folds?.[k],
  })) };
  const next = { ...rec, strokes: (rec.strokes || []).filter((st) => !kidSet.has(rowOfStroke(st))) };
  for (const key of ROW_MAPS) if (rec[key]) next[key] = Object.fromEntries(Object.entries(rec[key]).filter(([k]) => !kidSet.has(+k)));
  next.folds = { ...(next.folds || {}), [r]: stash };
  const order = [];
  for (let k = 0; k < n; k++) if (!kidSet.has(k)) order.push(k);
  order.push(...kids);
  store.put('ink', { id: inkId, ...remapRows(next, order) }, { quiet: true });
  reflowers.get(inkId)?.();
}
export function unfoldTask(inkId, r) {
  const rec = store.get('ink', inkId);
  const stash = rec?.folds?.[r];
  if (!stash) return;
  const n = rowCount(rec), m = stash.rows.length;
  const order = [];
  for (let k = 0; k <= r; k++) order.push(k);
  for (let j = 0; j < m; j++) order.push(n + j + 1000); // empty lines for the subtasks
  for (let k = r + 1; k < n; k++) order.push(k);
  const folds = { ...rec.folds }; delete folds[r];
  const moved = remapRows({ ...rec, folds }, order);
  const strokes = [...moved.strokes];
  const maps = { checked: { ...(moved.checked || {}) }, sub: { ...(moved.sub || {}) }, prio: { ...(moved.prio || {}) }, repeat: { ...(moved.repeat || {}) } };
  stash.rows.forEach((row, j) => {
    const k = r + 1 + j;
    for (const st of row.strokes) strokes.push({ ...st, pts: st.pts.map((v, i) => (i % 3 === 1 ? Math.round((v + TOP + k * ROW) * 10) / 10 : v)) });
    maps.sub[k] = row.level || 1;
    if (row.folds) { maps.folds = maps.folds || { ...(moved.folds || {}) }; maps.folds[k] = row.folds; }
    if (row.checked) maps.checked[k] = row.checked;
    if (row.prio) maps.prio[k] = row.prio;
    if (row.repeat) maps.repeat[k] = row.repeat;
  });
  store.put('ink', { id: inkId, ...moved, strokes, ...maps }, { quiet: true });
  reflowers.get(inkId)?.();
}

const reflowers = new Map();
export function sinkDone(inkId) {
  const rec = store.get('ink', inkId);
  if (!rec) return;
  const order = sinkOrder(rec);
  if (order.every((old, i) => old === i)) return;
  store.put('ink', { id: inkId, ...remapRows(rec, order) }, { quiet: true });
  reflowers.get(inkId)?.();
}
// The day after you check something off, it's gone (repeating lines stay; they uncheck themselves).
export function clearOldDone(inkId) {
  const rec = store.get('ink', inkId);
  if (!rec?.checked) return;
  const today = D.todayKey();
  if (Object.values(rec.checked).some((d) => d === true)) { store.put('ink', { id: inkId, checked: Object.fromEntries(Object.entries(rec.checked).map(([r, d]) => [r, d === true ? today : d])) }, { quiet: true }); return; }
  const gone = new Set(Object.entries(rec.checked).filter(([r, d]) => typeof d === 'string' && d < today && !rec.repeat?.[r]).map(([r]) => +r));
  if (!gone.size) return;
  const strokes = (rec.strokes || []).filter((st) => !gone.has(rowOfStroke(st)));
  // remember what was cleared so another device's older copy can't bring it back
  const goneIds = (rec.strokes || []).filter((st) => gone.has(rowOfStroke(st))).map((st) => st.id);
  const cleared = [...(rec.cleared || []), ...goneIds].slice(-800);
  const next = { ...rec, strokes };
  for (const k of ROW_MAPS) { if (!rec[k]) continue; next[k] = Object.fromEntries(Object.entries(rec[k]).filter(([r]) => !gone.has(+r))); }
  const n = rowCount(rec);
  const order = [];
  for (let r = 0; r < n; r++) if (!gone.has(r)) order.push(r);
  for (const r of gone) order.push(r);
  const doneCount = (rec.doneCount || 0) + [...gone].filter((r) => usedRows(rec).includes(r)).length;
  store.put('ink', { id: inkId, ...remapRows(next, order), doneCount, cleared }, { quiet: true });
}

// A full checklist page (zoomable). opts: height (css), minRows, compact
// Repeating lines (chores like laundry) uncheck themselves when a new day, week or month starts.
export function resetRepeats(inkId) {
  const rec = store.get('ink', inkId);
  if (!rec?.repeat || !rec.checked) return;
  const today = D.todayKey();
  const weekStart = D.addDays(today, -((D.parseKey(today).getDay() + 6) % 7));
  const checked = { ...rec.checked };
  let changed = false;
  for (const [r, every] of Object.entries(rec.repeat)) {
    const d = checked[r];
    if (!d) continue;
    const stale = every === 'daily' ? d < today : every === 'weekly' ? d < weekStart : d.slice(0, 7) < today.slice(0, 7);
    if (stale) { delete checked[r]; changed = true; }
  }
  if (changed) store.put('ink', { id: inkId, checked }, { quiet: true });
}
export const PRIO_NAMES = { high: 'High', med: 'Medium', low: 'Low' };
export const PRIO_MARK = { high: '!!!', med: '!!', low: '!' };
export function checklistPage(inkId, { height = 'auto', minRows = 12, label = 'Checklist page', endless = minRows >= 30 } = {}) {
  resetRepeats(inkId);
  clearOldDone(inkId);
  sinkDone(inkId);
  const rec = store.get('ink', inkId);
  const host = h('div', { class: 'cl-host paper-checklist' });
  const viewport = h('div', { style: { '--vh': height } }, host);
  const chip = h('button', { class: 'zoom-chip', hidden: true });
  const wrap = h('div', { class: `zoom-wrap checklist ${height === 'auto' ? 'auto' : ''}` }, viewport, chip);
  const marks = h('div', { class: 'cl-marks' });
  host.append(marks);

  // A subtask's writing slides right to make room for its smaller, indented box (and back).
  const INDENT = 44;
  const indentRow = (r, dir, sub) => {
    const cur = store.get('ink', inkId) || {};
    const inRow = (st) => rowOfStroke(st) === r;
    let minX = Infinity;
    for (const st of cur.strokes || []) if (inRow(st)) for (let i = 0; i < st.pts.length; i += 3) minX = Math.min(minX, st.pts[i]);
    let dx = dir * INDENT;
    if (dir < 0 && isFinite(minX)) dx = -Math.min(INDENT, Math.max(0, minX - 74)); // never push writing into the margin
    const strokes = dx ? (cur.strokes || []).map((st) => (inRow(st) ? { ...st, pts: st.pts.map((v, i) => (i % 3 === 0 ? Math.round((v + dx) * 10) / 10 : v)) } : st)) : cur.strokes;
    store.put('ink', { id: inkId, sub, ...(dx ? { strokes } : {}) }, { quiet: true });
    if (dx && surfRef) surfRef.setStrokes(strokes);
    drawMarks(surfRef);
  };

  // Priority: a highlighter swipe behind what you wrote on that line
  const prioLayer = h('div', { class: 'cl-prio-layer', 'aria-hidden': 'true' });
  const drawPrio = () => {
    const cur = store.get('ink', inkId);
    const prio = cur?.prio || {};
    const spans = {};
    for (const st of cur?.strokes || []) {
      if (st.tool === 'hl' || st.tool === 'eraser') continue;
      const r = rowOfStroke(st);
      if (!prio[r]) continue;
      for (let i = 0; i < st.pts.length; i += 3) { const x = st.pts[i]; const o = spans[r] || (spans[r] = [x, x]); if (x < o[0]) o[0] = x; if (x > o[1]) o[1] = x; }
    }
    prioLayer.replaceChildren(...Object.keys(prio).map((k) => {
      const r = +k; const [x0, x1] = spans[r] || [74, 230];
      const left = Math.max(66, x0 - 10), right = Math.min(990, x1 + 14);
      return h('span', { class: `cl-swipe p-${prio[r]}`, style: { top: `calc(var(--u) * ${TOP + r * ROW + ROW * 0.2})`, height: `calc(var(--u) * ${ROW * 0.6})`, left: `calc(var(--u) * ${left})`, width: `calc(var(--u) * ${right - left})` } });
    }));
  };
  let prioTimer = null;
  const drawMarks = (surf) => {
    const cur = store.get('ink', inkId);
    const checked = cur?.checked || {};
    const sub = cur?.sub || {};
    const repeat = cur?.repeat || {};
    const prio = cur?.prio || {};
    const rows = Math.ceil((surf.logicalH - TOP) / ROW);
    marks.replaceChildren();
    if (prioLayer.parentNode !== host) host.prepend(prioLayer);
    drawPrio();
    for (let r = 0; r < rows; r++) {
      const L = lvl(sub, r);
      const isSub = L > 0;
      const box = h('button', {
        class: `cl-box ${isSub ? 'sub' : ''} ${checked[r] ? 'on' : ''}`, 'data-r': r,
        'aria-label': `${['Task', 'Subtask', 'Sub-subtask', 'Sub-subtask'][L]} on line ${r + 1}. Hold for priority, subtasks and repeat options`,
        style: { top: `calc(var(--u) * ${TOP + r * ROW + ROW / 2 - (isSub ? 9 : 12)})`, ...(L > 1 ? { left: `calc(var(--u) * ${84 + (L - 1) * INDENT})` } : {}) },
        // The Pencil never sends a "click" on iPad (the page blocks it so writing
        // doesn't scroll), so pen taps are handled on pointerup instead.
        onclick: (e) => { e.stopPropagation(); if (held || penTapped) { held = false; penTapped = false; return; } toggle(inkId, r, e.currentTarget); },
        oncontextmenu: (e) => { e.preventDefault(); subMenu(e.currentTarget, r); },
      });
      // Press and hold a box to turn that line into a subtask (or back).
      let timer = null, held = false, penTapped = false;
      // ...or press, hold and drag up or down to move the line (and its subtasks).
      let drag = null;
      box.addEventListener('pointerdown', (e) => {
        e.stopPropagation(); held = false;
        const t0 = Date.now(), y0 = e.clientY;
        try { box.setPointerCapture(e.pointerId); } catch {}
        drag = { t0, y0, on: false, target: r };
        timer = setTimeout(() => { if (!drag?.on) { held = true; subMenu(box, r); } }, 450);
      });
      box.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const dy = e.clientY - drag.y0;
        if (!drag.on) {
          if (Math.abs(dy) < 12) return;
          if (Date.now() - drag.t0 < 220) { drag = null; clearTimeout(timer); return; } // a quick swipe is a scroll
          drag.on = true; held = true; clearTimeout(timer); closeMenu();
          host.classList.add('cl-dragging');
          drag.line = h('div', { class: 'cl-drop' }); marks.append(drag.line);
          drag.lift = h('div', { class: 'cl-lift', style: { top: `calc(var(--u) * ${TOP + r * ROW})`, height: `calc(var(--u) * ${ROW})` } }); marks.append(drag.lift);
        }
        e.preventDefault();
        const rect = host.getBoundingClientRect();
        const u = rect.width / 1000;
        const y = (e.clientY - rect.top) / u;
        const t = Math.max(0, Math.min(rowCount(store.get('ink', inkId) || {}), Math.round((y - TOP) / ROW)));
        drag.target = t;
        drag.line.style.top = `calc(var(--u) * ${TOP + t * ROW - 1})`;
        drag.lift.style.transform = `translateY(${dy}px)`;
      });
      const endDrag = () => {
        if (!drag) return;
        const d = drag; drag = null;
        if (!d.on) return;
        host.classList.remove('cl-dragging');
        d.line?.remove(); d.lift?.remove();
        moveLine(inkId, r, d.target);
        setTimeout(() => { held = false; }, 50);
      };
      box.addEventListener('pointerup', (e) => {
        clearTimeout(timer);
        if (drag?.on) { e.stopPropagation(); endDrag(); return; }
        drag = null;
        if (e.pointerType === 'pen' && !held) { e.stopPropagation(); penTapped = true; toggle(inkId, r, box); setTimeout(() => { penTapped = false; }, 400); }
      });
      box.addEventListener('pointercancel', () => { clearTimeout(timer); endDrag(); });
      box.addEventListener('pointerleave', () => { if (!drag?.on) clearTimeout(timer); });
      const done = h('div', { class: `cl-done ${isSub ? 'sub' : ''} ${checked[r] ? 'on' : ''}`, 'data-r': r, style: { top: `calc(var(--u) * ${TOP + r * ROW})`, height: `calc(var(--u) * ${ROW})` } });
      marks.append(box, done);
      const hasKids = lvl(sub, r + 1) > L || cur?.folds?.[r];
      if (hasKids) {
        const folded = !!cur?.folds?.[r];
        const n = folded ? cur.folds[r].rows.length : 0;
        marks.append(h('button', { class: `cl-fold ${folded ? 'folded' : ''}`, 'aria-label': folded ? `Show ${n} subtask${n === 1 ? '' : 's'}` : 'Hide subtasks', 'aria-expanded': folded ? 'false' : 'true',
          style: { top: `calc(var(--u) * ${TOP + r * ROW + ROW / 2 - 11})`, ...(isSub ? { left: `calc(var(--u) * ${84 + (L - 1) * INDENT - 22})` } : {}) },
          onpointerdown: (e) => e.stopPropagation(),
          onclick: (e) => { e.stopPropagation(); folded ? unfoldTask(inkId, r) : foldTask(inkId, r); } },
          icon('down', 14)));
        if (folded) marks.append(h('span', { class: 'cl-fold-note', style: { top: `calc(var(--u) * ${TOP + r * ROW})`, height: `calc(var(--u) * ${ROW})` } }, `${n} hidden`));
      }
      if (prio[r]) box.setAttribute('aria-label', `${PRIO_NAMES[prio[r]]} priority. ${box.getAttribute('aria-label')}`);
      if (repeat[r]) marks.append(h('span', { class: 'cl-repeat', title: `Repeats ${repeat[r]}`, style: { top: `calc(var(--u) * ${TOP + r * ROW + ROW / 2 - 9})` } }, ({ daily: 'every day', weekly: 'every week', monthly: 'every month' })[repeat[r]]));
    }
  };

  let surfRef = null;
  const subMenu = (anchor, r) => {
    const cur = store.get('ink', inkId) || { id: inkId, strokes: [] };
    const sub = { ...(cur.sub || {}) };
    const L = lvl(sub, r);
    const isSub = L > 0;
    const rep = { ...(cur.repeat || {}) };
    const pr = { ...(cur.prio || {}) };
    const setPrio = (v) => { if (v) pr[r] = v; else delete pr[r]; store.put('ink', { id: inkId, prio: pr }, { quiet: true }); drawMarks(surfRef); };
    const setRep = (v) => { if (v) rep[r] = v; else delete rep[r]; store.put('ink', { id: inkId, repeat: rep }, { quiet: true }); drawMarks(surfRef); };
    menu(anchor, [
      L < MAX_LVL ? { label: 'Add subtask', run: () => addSubtask(inkId, r) } : null,
      store.get('ink', inkId)?.folds?.[r] ? { label: 'Show subtasks', run: () => unfoldTask(inkId, r) } : null,
      lvl(sub, r + 1) > L ? { label: 'Hide subtasks', run: () => foldTask(inkId, r) } : null,
      '-',
      L < MAX_LVL && (r > 0 && lvl(sub, r - 1) >= L) ? { label: isSub ? 'Indent more' : 'Make it a subtask', run: () => { sub[r] = L + 1; indentRow(r, 1, sub); } } : null,
      isSub ? { label: L === 1 ? 'Make it a main task' : 'Indent less', run: () => { if (L === 1) delete sub[r]; else sub[r] = L - 1; indentRow(r, -1, sub); } } : null,
      '-',
      ...['high', 'med', 'low'].map((k) => ({ label: `${pr[r] === k ? '✓  ' : ''}${PRIO_NAMES[k]} priority`, run: () => setPrio(pr[r] === k ? null : k) })),
      pr[r] ? { label: 'No priority', run: () => setPrio(null) } : null,
      '-',
      ...[['daily', 'Repeat every day'], ['weekly', 'Repeat every week'], ['monthly', 'Repeat every month']].map(([k, l]) => ({ label: `${rep[r] === k ? '✓  ' : ''}${l}`, run: () => setRep(rep[r] === k ? null : k) })),
      rep[r] ? { label: 'Stop repeating', run: () => setRep(null) } : null,
    ].filter(Boolean));
  };

  queueMicrotask(() => {
    const surf = surfRef = new InkSurface(host, {
      strokes: rec?.strokes || [],
      // Always leave plenty of empty lines below the last one you wrote on.
      logicalH: Math.max(rec?.h || 0, TOP + ROW * Math.max(minRows, (Math.max(-1, ...usedRows(rec)) + 1) + 8) + 10),
      grow: true, minH: TOP + ROW * minRows + 10,
      label,
      onResize: (sf) => drawMarks(sf),
      onChange: (strokes, info) => { store.put('ink', { id: inkId, strokes, h: Math.round(surf.logicalH) }, { quiet: !info?.loud }); clearTimeout(prioTimer); prioTimer = setTimeout(drawPrio, 120); },
    });
    registerLive(inkId, surf, host);
    // Press and hold a line with your finger, then drag it up or down to move it.
    let lp = null;
    const rowAt = (clientY) => { const r = host.getBoundingClientRect(); return Math.max(0, Math.floor(((clientY - r.top) / (r.width / 1000) - TOP) / ROW)); };
    const slotAt = (clientY) => { const r = host.getBoundingClientRect(); return Math.max(0, Math.round(((clientY - r.top) / (r.width / 1000) - TOP) / ROW)); };
    host.addEventListener('touchstart', (e) => {
      if (Pen.fingerDraw || e.touches.length !== 1 || e.target.closest('.cl-box')) return;
      const t = e.touches[0];
      const row = rowAt(t.clientY);
      const cur = store.get('ink', inkId);
      if (!cur || row >= rowCount(cur)) return; // nothing on that line to move
      lp = { x: t.clientX, y: t.clientY, row, on: false };
      lp.timer = setTimeout(() => {
        if (!lp) return;
        lp.on = true;
        try { navigator.vibrate?.(10); } catch {}
        host.classList.add('cl-dragging');
        lp.line = h('div', { class: 'cl-drop' }); marks.append(lp.line);
        lp.lift = h('div', { class: 'cl-lift', style: { top: `calc(var(--u) * ${TOP + row * ROW})`, height: `calc(var(--u) * ${ROW})` } }); marks.append(lp.lift);
        lp.target = row;
        lp.line.style.top = `calc(var(--u) * ${TOP + row * ROW - 1})`;
      }, 420);
    }, { passive: true });
    host.addEventListener('touchmove', (e) => {
      if (!lp) return;
      const t = e.touches[0];
      if (!lp.on) { if (Math.hypot(t.clientX - lp.x, t.clientY - lp.y) > 10) { clearTimeout(lp.timer); lp = null; } return; } // moved first: it's a scroll
      e.preventDefault();
      lp.target = Math.min(slotAt(t.clientY), rowCount(store.get('ink', inkId) || {}));
      lp.line.style.top = `calc(var(--u) * ${TOP + lp.target * ROW - 1})`;
      lp.lift.style.transform = `translateY(${t.clientY - lp.y}px)`;
    }, { passive: false });
    const endLp = () => {
      if (!lp) return;
      const d = lp; lp = null;
      clearTimeout(d.timer);
      if (!d.on) return;
      host.classList.remove('cl-dragging');
      d.line?.remove(); d.lift?.remove();
      moveLine(inkId, d.row, d.target);
    };
    host.addEventListener('touchend', endLp);
    host.addEventListener('touchcancel', endLp);
    reflowers.set(inkId, () => { if (!host.isConnected) { reflowers.delete(inkId); return; } surf.setStrokes(store.get('ink', inkId)?.strokes || []); drawMarks(surf); });
    drawMarks(surf);
    // Never-ending: more lines appear as you scroll toward the bottom.
    if (endless) {
      const more = h('div', { class: 'cl-more', 'aria-hidden': 'true' });
      wrap.append(more);
      const io = new IntersectionObserver((es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        if (!wrap.isConnected) { io.disconnect(); return; }
        surf.logicalH += ROW * 15; surf.resize(); drawMarks(surf);
        io.unobserve(more); requestAnimationFrame(() => io.observe(more));
      }, { rootMargin: '0px 0px 500px 0px' });
      io.observe(more);
    }
    const z = makeZoomable(viewport, host, { onZoom: (sc) => { chip.hidden = sc <= 1.01; chip.textContent = `${Math.round(sc * 100)}%  ·  Reset`; } });
    chip.onclick = () => z.set(1);
  });
  return wrap;
}

// "Still open from earlier": unchecked lines from previous day pages, shown as
// they were written. Checking one here checks the original line.
export function carriedLines(prefix, day, { lookback = 30 } = {}) {
  const today = D.todayKey();
  if (day > today) return null;
  const out = [];
  for (let i = lookback; i >= 1; i--) {
    const d = D.addDays(day, -i);
    const id = `day:${d}:${prefix}`;
    const rec = store.get('ink', id);
    if (!rec?.strokes?.length) continue;
    for (const r of usedRows(rec)) {
      const doneOn = rec.checked?.[r];
      if (doneOn && doneOn <= day) continue; // finished by then
      out.push({ id, r, d, rec });
    }
  }
  if (!out.length) return null;
  const list = h('div', { class: 'carried' },
    h('div', { class: 'carried-h' }, 'From earlier days'),
    out.map(({ id, r, d, rec }) => {
      const strokes = rec.strokes.filter((s) => rowOfStroke(s) === r).map((s) => ({ ...s, pts: s.pts.map((v, k) => (k % 3 === 1 ? v - (TOP + r * ROW) : v)) }));
      const line = h('div', { class: `carried-line ${rec.sub?.[r] ? 'sub' : ''}` },
        h('button', { class: 'cl-box static', 'aria-label': 'Check off',
          onpointerup: (e) => { if (e.pointerType === 'pen') { e.currentTarget.dataset.pen = '1'; const on = toggle(id, r, e.currentTarget); line.classList.toggle('done', on); } },
          onclick: (e) => { if (e.currentTarget.dataset.pen) { delete e.currentTarget.dataset.pen; return; } const on = toggle(id, r, e.currentTarget); line.classList.toggle('done', on); } }),
        h('div', { class: `carried-ink ${rec.prio?.[r] ? `has-prio p-${rec.prio[r]}` : ''}` }),
        h('span', { class: 'carried-from' }, D.relLabel(d)));
      queueMicrotask(() => {
        const w = line.querySelector('.carried-ink');
        w.append(thumbnail(strokes, Math.max(200, w.clientWidth || 500), 1000, ROW));
      });
      return line;
    }));
  return list;
}

// Small pictures of each written line on a page (for the day overview)
export function lineThumbs(inkId, widthPx = 360) {
  const rec = store.get('ink', inkId);
  if (!rec?.strokes?.length) return [];
  return usedRows(rec).map((r) => {
    const strokes = rec.strokes.filter((s) => rowOfStroke(s) === r).map((s) => ({ ...s, pts: s.pts.map((v, k) => (k % 3 === 1 ? v - (TOP + r * ROW) : v)) }));
    const done = !!rec.checked?.[r];
    return h('div', { class: `ag-line ${done ? 'done' : ''} ${rec.sub?.[r] ? 'sub' : ''}` },
      h('span', { class: `cl-box static ${done ? 'on' : ''}` }),
      h('div', { class: 'carried-ink' }, thumbnail(strokes, widthPx, 1000, ROW)));
  });
}

// Open steps from active projects, shown on the To-Dos page. Checking one checks the step in its project.
export function projectSteps({ limit = 40 } = {}) {
  const projects = store.all('notes').filter((n) => n.kind === 'project' && (n.status || 'Active') === 'Active');
  const out = [];
  for (const p of projects) {
    const id = `list:proj:${p.id}`;
    const rec = store.get('ink', id);
    if (!rec?.strokes?.length) continue;
    for (const r of usedRows(rec)) if (!rec.checked?.[r]) out.push({ id, r, rec, p });
  }
  if (!out.length) return null;
  return h('div', { class: 'carried proj-steps' },
    h('div', { class: 'carried-h' }, 'From your projects'),
    out.slice(0, limit).map(({ id, r, rec, p }) => {
      const strokes = rec.strokes.filter((s) => rowOfStroke(s) === r).map((s) => ({ ...s, pts: s.pts.map((v, k) => (k % 3 === 1 ? v - (TOP + r * ROW) : v)) }));
      const line = h('div', { class: `carried-line ${rec.sub?.[r] ? 'sub' : ''}`, style: { '--pc': p.color || 'var(--accent)' } },
        h('button', { class: 'cl-box static', 'aria-label': 'Check off',
          onpointerup: (e) => { if (e.pointerType === 'pen') { e.currentTarget.dataset.pen = '1'; const on = toggle(id, r, e.currentTarget); line.classList.toggle('done', on); } },
          onclick: (e) => { if (e.currentTarget.dataset.pen) { delete e.currentTarget.dataset.pen; return; } const on = toggle(id, r, e.currentTarget); line.classList.toggle('done', on); } }),
        h('div', { class: 'carried-ink' }),
        h('span', { class: 'carried-from proj-from' }, projLabel(p, { w: 120, maxH: 24, fallback: 'Project' })));
      queueMicrotask(() => { const w = line.querySelector('.carried-ink'); w.append(thumbnail(strokes, Math.max(200, w.clientWidth || 500), 1000, ROW)); });
      return line;
    }));
}
