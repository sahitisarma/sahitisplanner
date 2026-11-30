// Checklist pages: lined paper with printed checkboxes in the margin.
// Write anywhere; your writing stays exactly where you put it.
// Tap a box to check off that line. Unchecked lines from earlier days show up
// on today's page (same writing, never a copy) until you check them.
import { h, menu } from '../ui.js';
import { InkSurface, makeZoomable, thumbnail } from '../ink.js';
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

function toggle(inkId, r, el) {
  const rec = store.get('ink', inkId) || { id: inkId, strokes: [] };
  const checked = { ...(rec.checked || {}) };
  const sub = rec.sub || {};
  const on = !checked[r];
  // Checking a main task also checks the subtasks right under it.
  const rows = [r];
  if (!sub[r]) for (let k = r + 1; sub[k]; k++) rows.push(k);
  for (const k of rows) { if (on) checked[k] = checked[k] || D.todayKey(); else delete checked[k]; }
  store.put('ink', { id: inkId, checked }, { quiet: true });
  const host = el?.closest('.cl-host');
  for (const k of rows) {
    (k === r ? el : host?.querySelector(`.cl-box[data-r="${k}"]`))?.classList.toggle('on', on);
    host?.querySelector(`.cl-done[data-r="${k}"]`)?.classList.toggle('on', on);
  }
  return on;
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
  const rec = store.get('ink', inkId);
  const host = h('div', { class: 'cl-host paper-checklist' });
  const viewport = h('div', { style: { '--vh': height } }, host);
  const chip = h('button', { class: 'zoom-chip', hidden: true });
  const wrap = h('div', { class: `zoom-wrap checklist ${height === 'auto' ? 'auto' : ''}` }, viewport, chip);
  const marks = h('div', { class: 'cl-marks' });
  host.append(marks);

  const drawMarks = (surf) => {
    const cur = store.get('ink', inkId);
    const checked = cur?.checked || {};
    const sub = cur?.sub || {};
    const repeat = cur?.repeat || {};
    const prio = cur?.prio || {};
    const rows = Math.ceil((surf.logicalH - TOP) / ROW);
    marks.replaceChildren();
    for (let r = 0; r < rows; r++) {
      const isSub = !!sub[r];
      const box = h('button', {
        class: `cl-box ${isSub ? 'sub' : ''} ${checked[r] ? 'on' : ''}`, 'data-r': r,
        'aria-label': `${isSub ? 'Subtask' : 'Task'} on line ${r + 1}. Hold for priority, subtask and repeat options`,
        style: { top: `calc(var(--u) * ${TOP + r * ROW + ROW / 2 - (isSub ? 9 : 12)})` },
        // The Pencil never sends a "click" on iPad (the page blocks it so writing
        // doesn't scroll), so pen taps are handled on pointerup instead.
        onclick: (e) => { e.stopPropagation(); if (held || penTapped) { held = false; penTapped = false; return; } toggle(inkId, r, e.currentTarget); },
        oncontextmenu: (e) => { e.preventDefault(); subMenu(e.currentTarget, r); },
      });
      // Press and hold a box to turn that line into a subtask (or back).
      let timer = null, held = false, penTapped = false;
      box.addEventListener('pointerdown', (e) => { e.stopPropagation(); held = false; timer = setTimeout(() => { held = true; subMenu(box, r); }, 450); });
      box.addEventListener('pointerup', (e) => {
        clearTimeout(timer);
        if (e.pointerType === 'pen' && !held) { e.stopPropagation(); penTapped = true; toggle(inkId, r, box); setTimeout(() => { penTapped = false; }, 400); }
      });
      ['pointerleave', 'pointercancel'].forEach((ev) => box.addEventListener(ev, () => clearTimeout(timer)));
      const done = h('div', { class: `cl-done ${isSub ? 'sub' : ''} ${checked[r] ? 'on' : ''}`, 'data-r': r, style: { top: `calc(var(--u) * ${TOP + r * ROW})`, height: `calc(var(--u) * ${ROW})` } });
      marks.append(box, done);
      if (prio[r]) marks.append(h('span', { class: `cl-prio ${prio[r]}`, title: `${PRIO_NAMES[prio[r]]} priority`, 'aria-label': `${PRIO_NAMES[prio[r]]} priority`, style: { top: `calc(var(--u) * ${TOP + r * ROW})`, height: `calc(var(--u) * ${ROW})` } }, PRIO_MARK[prio[r]]));
      if (repeat[r]) marks.append(h('span', { class: 'cl-repeat', title: `Repeats ${repeat[r]}`, style: { top: `calc(var(--u) * ${TOP + r * ROW + ROW / 2 - 9})` } }, ({ daily: 'every day', weekly: 'every week', monthly: 'every month' })[repeat[r]]));
    }
  };

  let surfRef = null;
  const subMenu = (anchor, r) => {
    const cur = store.get('ink', inkId) || { id: inkId, strokes: [] };
    const sub = { ...(cur.sub || {}) };
    const isSub = !!sub[r];
    const rep = { ...(cur.repeat || {}) };
    const pr = { ...(cur.prio || {}) };
    const setPrio = (v) => { if (v) pr[r] = v; else delete pr[r]; store.put('ink', { id: inkId, prio: pr }, { quiet: true }); drawMarks(surfRef); };
    const setRep = (v) => { if (v) rep[r] = v; else delete rep[r]; store.put('ink', { id: inkId, repeat: rep }, { quiet: true }); drawMarks(surfRef); };
    menu(anchor, [
      isSub ? { label: 'Make it a main task', run: () => { delete sub[r]; store.put('ink', { id: inkId, sub }, { quiet: true }); drawMarks(surfRef); } }
            : { label: 'Make it a subtask', run: () => { sub[r] = true; store.put('ink', { id: inkId, sub }, { quiet: true }); drawMarks(surfRef); } },
      '-',
      ...['high', 'med', 'low'].map((k) => ({ label: `${pr[r] === k ? '✓  ' : ''}${PRIO_MARK[k]}  ${PRIO_NAMES[k]} priority`, run: () => setPrio(pr[r] === k ? null : k) })),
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
      onChange: (strokes, info) => store.put('ink', { id: inkId, strokes, h: Math.round(surf.logicalH) }, { quiet: !info?.loud }),
    });
    registerLive(inkId, surf, host);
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
        rec.prio?.[r] ? h('span', { class: `cl-prio static ${rec.prio[r]}`, title: `${PRIO_NAMES[rec.prio[r]]} priority` }, PRIO_MARK[rec.prio[r]]) : null,
        h('div', { class: 'carried-ink' }),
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
