// Post-its: a Google Keep style collage of sticky notes.
// Each note can hold handwriting, typed text, or both. Also used for content ideas.
import { h, fill, sheet, menu, confirmSheet, dateButton, debounce, toast } from '../ui.js';
import { linkedPagesRow } from './notes.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import { thumbnail } from '../ink.js';
import { icon } from '../icons.js';
import { inkPad } from './inkpad.js';
import { bus } from '../bus.js';
import { syncPostEvent, removePostEvent } from './contentcal.js';

export const NOTE_COLORS = ['#FFF6C9', '#FBD9E1', '#DDEFD9', '#D9E8F5', '#E9DDF3', '#FFE3CC', '#FFFFFF'];
export const PLATFORMS = ['Instagram', 'TikTok', 'YouTube', 'Pinterest', 'Other'];
export const STAGES = ['Idea', 'Scripting', 'Filming', 'Editing', 'Scheduled', 'Posted'];
export const DEFAULT_PILLARS = [
  { name: 'Educate', color: '#5B6C8F' }, { name: 'Inspire', color: '#C9536B' }, { name: 'Behind the scenes', color: '#8C6A5D' },
  { name: 'UX/Product', color: '#6F9A74' }, { name: 'Typography', color: '#3A1C22' }, { name: 'Branding', color: '#C0283A' },
  { name: 'Posters', color: '#E0A458' }, { name: 'Illustration', color: '#D9849A' },
];
export const pillarsOf = (sec) => store.get('sections', sec.id)?.pillars || DEFAULT_PILLARS;

export const notesOf = (sectionId, kind) => store.all('notes')
  .filter((n) => n.section === sectionId && n.kind === kind)
  .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.createdAt || 0) - (a.createdAt || 0));

export function newCard(sectionId, kind, extra = {}) {
  const n = store.put('notes', { id: store.uid(), section: sectionId, kind, title: '', text: '', color: NOTE_COLORS[(notesOf(sectionId, kind).length) % NOTE_COLORS.length], createdAt: Date.now(), ...extra });
  return n;
}

function card(n, { content = false, onOpen, foot = null }) {
  const ink = store.get('ink', `postit:${n.id}`);
  const meta = foot ? foot(n) : content ? [n.platform, n.date ? D.fmtShort(n.date) : null, n.stage && n.stage !== 'Idea' ? n.stage : null].filter(Boolean).join('  ·  ') : '';
  const el = h('button', { class: `postit ${n.pinned ? 'pinned' : ''}`, style: { background: n.color || NOTE_COLORS[0] }, onclick: (e) => { if (el.dataset.held) { delete el.dataset.held; e.preventDefault(); return; } onOpen(n); } },
    n.pinned ? h('span', { class: 'postit-pin', 'aria-label': 'Pinned' }, icon('pin', 16)) : null,
    n.title ? h('div', { class: 'postit-title' }, n.title) : null,
    h('div', { class: 'postit-ink' }),
    n.text ? h('div', { class: 'postit-text' }, n.text) : null,
    meta ? h('div', { class: 'postit-meta' }, meta) : null,
    !n.title && !n.text && !ink?.strokes?.length ? h('div', { class: 'postit-text faint' }, 'Empty') : null);
  if (ink?.strokes?.length) queueMicrotask(() => el.querySelector('.postit-ink').append(thumbnail(ink.strokes.slice(0, 600), 228, 1000, Math.max(200, ink.h || 500))));
  holdToDelete(el, n);
  return el;
}

// Press and hold a note to get a Delete button.
function holdToDelete(el, n) {
  let timer = null, start = null;
  const cancel = () => { clearTimeout(timer); el.classList.remove('holding'); };
  el.addEventListener('pointerdown', (e) => {
    start = { x: e.clientX, y: e.clientY };
    el.classList.add('holding');
    timer = setTimeout(() => {
      el.dataset.held = '1'; el.classList.remove('holding'); navigator.vibrate?.(10);
      menu(el, [{ label: 'Delete', danger: true, run: () => { store.remove('notes', n.id); store.remove('ink', `postit:${n.id}`); toast('Deleted'); bus.rerender(); } }]);
    }, 500);
  });
  el.addEventListener('pointermove', (e) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => el.addEventListener(ev, cancel));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

// The collage itself.
export function collage(sectionId, kind, { content = false, empty = 'Nothing here yet', newLabel = 'New post-it', compact = false, handOnly = false, more = null, extra = null, foot = null } = {}) {
  const list = notesOf(sectionId, kind);
  const open = (n) => openCard(n, { content, handOnly, more: more ? more(n) : [], extra });
  return h('div', { class: `collage-wrap ${compact ? 'compact' : ''}` },
    compact ? null : h('div', { class: 'collage-bar' },
      h('button', { class: 'btn primary', onclick: () => open(newCard(sectionId, kind, content ? { stage: 'Idea' } : {})) }, newLabel)),
    list.length ? h('div', { class: 'collage' }, list.map((n) => card(n, { content, onOpen: open, foot })))
      : h('p', { class: 'collage-empty' }, empty));
}

export function renderBoard(host, sec, { compact = false } = {}) {
  host.append(collage(sec.id, 'postit', { compact, empty: 'Tap New post-it to stick your first note.' }));
}

// Big editor: write with the Pencil or type.
export function openCard(n, { content = false, handOnly = false, more = [], extra: addOn = null } = {}) {
  const save = (f) => store.put('notes', { id: n.id, ...f }, { quiet: true });
  let pending = {};
  const flushNow = () => { if (Object.keys(pending).length) { save(pending); pending = {}; } };
  const later = debounce(flushNow, 350);
  const saveText = (f) => { Object.assign(pending, f); later(); };
  saveText.flush = flushNow;
  const body = h('div', { class: 'postit-editor' });
  const paper = h('div', { class: 'postit-paper', style: { background: n.color || NOTE_COLORS[0] } });
  const colors = h('div', { class: 'note-colors' }, NOTE_COLORS.map((c) => h('button', {
    class: `swatch ${c === n.color ? 'sel' : ''}`, style: { background: c }, 'aria-label': `Note color ${c}`,
    onclick: (e) => { n.color = c; save({ color: c }); paper.style.background = c; colors.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('sel', x === e.currentTarget)); },
  })));
  const title = h('input', { class: 'postit-title-in', value: n.title || '', placeholder: 'Title', 'aria-label': 'Title', oninput: (e) => saveText({ title: e.target.value }) });
  const text = h('textarea', { class: 'postit-text-in', placeholder: 'Type here, or write with your Pencil', 'aria-label': 'Note text', oninput: (e) => saveText({ text: e.target.value }) });
  text.value = n.text || '';
  const role = content ? (n.role || 'post') : 'note';
  const pad = h('div', { class: `postit-pad ${role === 'hook' ? 'lined' : ''}` });
  if (content) { title.placeholder = role === 'hook' ? 'Hook (or write it below)' : role === 'core' ? 'Main piece of content' : 'Title (optional)'; text.style.display = 'none'; }
  if (handOnly) { title.style.display = 'none'; text.style.display = 'none'; pad.classList.add('tall'); }
  paper.append(title, pad, text);
  let extra = null;
  let partsPad = null;
  if (content && role === 'post') {
    // tap to pick: no typing needed
    const chips = (label, opts, key, { multi = false, colors = {} } = {}) => {
      const row = h('div', { class: 'chip-row' });
      const draw = () => fill(row, opts.map((o) => {
        const on = multi ? (n[key] || []).includes(o) : (n[key] || (key === 'stage' ? 'Idea' : '')) === o;
        return h('button', { class: `pick ${on ? 'on' : ''}`, style: colors[o] ? { '--pc': colors[o] } : {}, onclick: () => {
          if (multi) { const cur = new Set(n[key] || []); cur.has(o) ? cur.delete(o) : cur.add(o); n[key] = [...cur]; }
          else n[key] = on && key !== 'stage' ? '' : o;
          if (key === 'stage' && !n.date && !['Idea', 'Posted'].includes(n[key])) { const d = nextPostSlot(n); if (d) { n.date = d; save({ date: d }); syncPostEvent(n.id); toast(`Scheduled for ${D.fmtShort(d)}`); } }
          save({ [key]: n[key], ...(key === 'pillars' ? { pillar: n.pillars[0] || '' } : {}), ...(key === 'platforms' ? { platform: n.platforms[0] || '', repurpose: n.platforms.slice(1) } : {}) }); draw();
        } }, o);
      }));
      draw();
      return h('div', { class: 'pick-field' }, h('span', { class: 'pick-label' }, label), row);
    };
    const pillars = pillarsOf({ id: n.section });
    if (!Array.isArray(n.pillars)) n.pillars = n.pillar ? [n.pillar] : [];
    if (!Array.isArray(n.platforms)) n.platforms = [...new Set([n.platform, ...(n.repurpose || [])].filter(Boolean))];
    extra = h('div', { class: 'content-picks' },
      chips('Step', STAGES, 'stage'),
      chips('Platforms', PLATFORMS, 'platforms', { multi: true }),
      pillars.length ? chips('Pillars', pillars.map((p) => p.name), 'pillars', { multi: true, colors: Object.fromEntries(pillars.map((p) => [p.name, p.color])) }) : null,
      h('div', { class: 'pick-field' }, h('span', { class: 'pick-label' }, 'Post on'), dateButton(n.date || null, (d) => { n.date = d; save({ date: d }); syncPostEvent(n.id); }, { placeholder: 'Pick a day' })));
    partsPad = h('div', { class: 'parts-pad lined' });
    // how the post did, once it's up
    const METRICS = [['views', 'Views'], ['likes', 'Likes'], ['saves', 'Saves'], ['shares', 'Shares'], ['comments', 'Comments'], ['follows', 'New followers']];
    const res = { ...(n.results || {}) };
    const saveRes = debounce(() => save({ results: { ...res } }), 400);
    extra.append(h('div', { class: 'results-box' },
      h('span', { class: 'pick-label' }, 'Results (after it goes up)'),
      h('div', { class: 'results-grid' }, METRICS.map(([k, l]) => h('label', { class: 'res-field' }, l,
        h('input', { inputmode: 'numeric', value: res[k] ?? '', placeholder: '0', oninput: (e) => { const v = Number(e.target.value.replace(/[^\d]/g, '')); if (e.target.value === '') delete res[k]; else res[k] = v; if (n.stage !== 'Posted' && e.target.value) { n.stage = 'Posted'; save({ stage: 'Posted' }); } saveRes(); } }))))));
  }
  body.append(h('div', { class: 'postit-tools' }, colors,
    (() => {
      const b = h('button', { class: `btn sm pin-btn ${n.pinned ? 'on' : ''}` });
      const draw = () => { fill(b, [icon('pin', 16), n.pinned ? 'Pinned' : 'Pin']); b.classList.toggle('on', !!n.pinned); b.setAttribute('aria-pressed', n.pinned ? 'true' : 'false'); };
      b.onclick = () => { n.pinned = !n.pinned; save({ pinned: n.pinned }); draw(); toast(n.pinned ? 'Pinned to the top' : 'Unpinned'); };
      draw();
      return b;
    })()),
  ...(extra ? [extra] : []), paper,
  ...(addOn ? [addOn(n, (f) => { Object.assign(n, f); save(f); })] : []),
  ...(content && linkedPagesRow(n.id) ? [linkedPagesRow(n.id)] : []),
  ...(partsPad ? [h('div', { class: 'parts-box' }, h('h4', { class: 'proj-h' }, 'Parts in this video'), h('p', { class: 'job-hint' }, 'Doing a few things in one video? Write each part on its own line.'), partsPad)] : []));
  const ui = sheet(content ? ({ hook: 'Hook', core: 'Main piece', post: 'Post or video' })[role] : 'Post-it', body, {
    wide: true,
    onClose: () => { saveText.flush(); bus.rerender(); },
    actions: [
      ...more.map((a) => ({ label: a.label, run: () => { saveText.flush(); return a.run(); } })),
      { label: 'Delete', run: async () => {
        if (!(await confirmSheet('Delete this note?', 'It will be removed with its handwriting.', 'Delete'))) return false;
        removePostEvent(n);
        store.remove('notes', n.id); store.remove('ink', `postit:${n.id}`); store.remove('ink', `parts:${n.id}`);
      } },
      { label: 'Done', kind: 'primary' },
    ],
  });
  queueMicrotask(() => {
    inkPad(pad, `postit:${n.id}`, { logicalH: role === 'hook' ? 260 : 500, grow: true, minH: role === 'hook' ? 260 : 500, label: 'Handwriting' });
    if (partsPad) inkPad(partsPad, `parts:${n.id}`, { logicalH: 420, grow: true, minH: 420, label: 'Parts in this video' });
  });
  return ui;
}

// When a post leaves Idea without a date, pick the next open day that fits the weekly rhythm:
// Instagram Mon/Wed, TikTok Thu, Pinterest Sun, YouTube Sat. One post per platform per day.
export function nextPostSlot(n) {
  const p = n.platform || 'Instagram';
  const days = p === 'Pinterest' ? [0] : p === 'TikTok' ? [4, 3] : p === 'YouTube' ? [6] : p === 'Instagram' ? [1, 3] : [1, 3, 4];
  const taken = new Set(store.all('notes').filter((x) => x.kind === 'idea' && !x.deleted && (!x.role || x.role === 'post') && x.section === n.section && x.id !== n.id && x.date).map((x) => `${x.date}|${x.platform || ''}`));
  const t = new Date(); t.setHours(12, 0, 0, 0);
  for (let k = 1; k <= 56; k++) {
    const d = new Date(t); d.setDate(t.getDate() + k);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (days.includes(d.getDay()) && !taken.has(`${key}|${p}`)) return key;
  }
  return null;
}
