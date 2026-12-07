import { icon } from '../icons.js';
// Notes: freeform pages. Handwriting first, with an optional typed area.
import { h, menu, debounce, confirmSheet, dateButton, toast, colorRow, fill, sheet } from '../ui.js';
import * as store from '../store.js';
import * as model from '../model.js';
import * as D from '../dates.js';
import { inkPad, zoomPage, registerLive } from './inkpad.js';
import { thumbnail, InkSurface, makeZoomable, inkPreview } from '../ink.js';
import { projLabel } from '../projlabel.js';
import { bus } from '../bus.js';

export function notesSorted(sectionId) {
  return store.all('notes').filter(isPage).filter((n) => (n.section || 'notes') === sectionId).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}
// Page templates: printed headings behind your handwriting.
export const TEMPLATES = {
  script: { name: 'Video script', title: 'Video script', parts: [['Hook', 40], ['The idea', 240], ['Parts', 440], ['Call to action', 940], ['Caption and hashtags', 1140]] },
  interview: { name: 'Interview prep', title: 'Interview prep', parts: [['About them', 40], ['Why this role', 260], ['My stories', 480], ['Questions to ask', 920], ['After: how it went', 1200]] },
  meeting: { name: 'Meeting notes', title: 'Meeting', parts: [['Who and when', 40], ['Notes', 200], ['Decisions', 920], ['Next steps', 1160]] },
  week: { name: 'Weekly plan', title: 'Week plan', parts: [['Top 3 this week', 40], ['Monday', 300], ['Tuesday', 480], ['Wednesday', 660], ['Thursday', 840], ['Friday', 1020], ['Weekend', 1200]] },
  shoot: { name: 'Shoot plan', title: 'Shoot plan', parts: [['Shots', 40], ['Outfit and props', 520], ['Location and light', 760], ['Music and edit notes', 1000]] },
};
function templateGuide(tpl) {
  const t = TEMPLATES[tpl];
  if (!t) return null;
  return h('div', { class: 'tpl-guide', 'aria-hidden': 'true' }, t.parts.map(([label, y]) => h('div', { class: 'tpl-h', style: { top: `calc(var(--u, 1px) * ${y})` } }, label)));
}
export function newNote(sectionId = 'notes', extra = {}) {
  return store.put('notes', { id: store.uid(), section: sectionId, title: '', paper: 'dotted', kind: 'page', links: [], text: '', createdAt: Date.now(), ...extra });
}

export function renderNotes(host, sec, { compact = false, noteId } = {}) {
  let list = notesSorted(sec.id);
  let current = noteId ? store.get('notes', noteId) : null;
  if (!current) {
    const last = localStorage.getItem(`sp-note-${sec.id}`);
    current = (last && store.get('notes', last)) || list[0];
  }
  if (!current) { current = newNote(sec.id); list = notesSorted(sec.id); }
  try { localStorage.setItem(`sp-note-${sec.id}`, current.id); } catch {}

  const open = (id) => { localStorage.setItem(`sp-note-${sec.id}`, id); bus.rerender(); };
  const side = h('aside', { class: 'note-side', 'aria-label': 'Pages' },
    h('div', { class: 'note-side-new' },
      h('button', { class: 'btn sm', onclick: (e) => menu(e.currentTarget, [
        { label: 'Blank page', run: () => open(newNote(sec.id).id) },
        '-',
        ...Object.entries(TEMPLATES).map(([k, t]) => ({ label: t.name, run: () => open(newNote(sec.id, { template: k, title: t.title }).id) })),
      ]) }, 'New page'),
      h('button', { class: 'btn sm', onclick: () => open(newNote(sec.id, { kind: 'board' }).id) }, 'New whiteboard')),
    h('div', { class: 'note-side-list' }, list.map((n) => h('button', {
      class: `note-row ${n.id === current.id ? 'on' : ''}`, onclick: () => open(n.id),
    },
      h('span', { class: 'note-row-title' }, noteName(n)),
      h('span', { class: 'note-row-meta' }, `${n.kind === 'board' ? 'Whiteboard' : 'Page'}  ${D.fmtShort(D.key(new Date(n.createdAt || Date.now())))}`)))));

  host.append(h('div', { class: `notes2 ${compact ? 'compact' : ''}` }, compact ? null : side, notePage(current, sec, { compact })));
}

export function notePage(n, sec, { compact = false } = {}) {
  const saveTitle = debounce((v) => store.put('notes', { id: n.id, title: v }, { quiet: true }), 400);
  const title = h('input', { class: 'note-title', 'data-fk': `note-title:${n.id}`, value: n.title || '', placeholder: n.kind === 'board' ? 'Untitled whiteboard' : 'Untitled page', 'aria-label': 'Page title', oninput: (e) => { saveTitle(e.target.value); const row = document.querySelector('.note-row.on .note-row-title'); if (row) row.textContent = e.target.value || (n.kind === 'board' ? 'Untitled whiteboard' : 'Untitled page'); }, onblur: (e) => saveTitle.flush(e.target.value) });

  const more = h('button', { class: 'icon-btn sm', 'aria-label': 'Page options', onclick: (e) => menu(e.currentTarget, [
    { label: 'Clear handwriting', run: async () => { if (await confirmSheet('Clear handwriting?', 'You can undo this right after.', 'Clear')) { store.put('ink', { id: `note:${n.id}`, strokes: [] }); } } },
    { label: n.kind === 'board' ? 'Delete whiteboard' : 'Delete page', danger: true, run: async () => {
      if (!(await confirmSheet('Delete this page?', 'The page and its handwriting will be removed.', 'Delete'))) return;
      store.remove('notes', n.id); store.remove('ink', `note:${n.id}`);
      for (const o of store.all('notes')) if ((o.links || []).includes(n.id)) store.put('notes', { id: o.id, links: o.links.filter((x) => x !== n.id) }, { quiet: true });
    } },
  ]) }, icon('more'));
  const head = h('div', { class: 'note-head' }, title, compact ? null : more);
  const metaRow = compact ? null : h('div', { class: 'note-facts' },
    h('div', { class: 'note-fact' }, h('span', { class: 'fact-l' }, 'Day'),
      dateButton(n.date, (d) => store.put('notes', { id: n.id, date: d }, { quiet: true }), { placeholder: 'Add to a day' })),
    linksRow(n));

  if (n.kind === 'board') {
    return h('div', { class: 'note-page board' }, head, metaRow, boardPage(n, { compact }));
  }

  // ----- typed text with outline tools -----
  const text = h('div', { class: 'note-text', contenteditable: 'true', 'aria-label': 'Typed notes', html: n.text || '' });
  const outline = h('nav', { class: 'note-outline', 'aria-label': 'Outline' });
  const drawOutline = () => {
    const heads = [...text.querySelectorAll('h2, h3')].filter((x) => x.textContent.trim());
    fill(outline, heads.length ? [h('div', { class: 'outline-h' }, 'Outline'), heads.map((hd) => h('button', {
      class: `outline-item ${hd.tagName === 'H3' ? 'sub' : ''}`, onclick: () => hd.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    }, hd.textContent.trim()))] : null);
  };
  const saveText = debounce(() => { store.put('notes', { id: n.id, text: text.innerHTML }, { quiet: true }); drawOutline(); }, 500);
  text.addEventListener('input', saveText);
  text.addEventListener('blur', () => saveText.flush());
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { e.preventDefault(); document.execCommand(e.shiftKey ? 'outdent' : 'indent'); saveText(); }
  });
  const fmt = (cmd, val) => { text.focus(); document.execCommand(cmd, false, val); saveText(); };
  const pal = model.PALETTES[model.settings().palette] || model.PALETTES.winner;
  const tb = (label, run, cls = '') => h('button', { class: `tb ${cls}`, onmousedown: (e) => e.preventDefault(), onclick: run }, label);
  const toolbar = h('div', { class: 'text-toolbar' },
    tb('Heading', () => fmt('formatBlock', 'h2')),
    tb('Subheading', () => fmt('formatBlock', 'h3')),
    tb('Text', () => fmt('formatBlock', 'p')),
    tb('Bullets', () => fmt('insertUnorderedList')),
    tb('Numbers', () => fmt('insertOrderedList')),
    tb('Indent', () => fmt('indent')),
    tb('Outdent', () => fmt('outdent')),
    tb(h('b', {}, 'B'), () => fmt('bold')),
    tb(h('u', {}, 'U'), () => fmt('underline')),
    tb('Highlight', (e) => menu(e.currentTarget, [{ el: colorRow(['#F3B7C6', '#F2CF6B', '#BFD3E6', '#CFE3C3'], null, (c) => fmt('hiliteColor', c), { custom: false }) }])),
    tb('Color', (e) => menu(e.currentTarget, [{ el: colorRow([pal.ink, ...pal.swatches], null, (c) => fmt('foreColor', c)) }])));
  queueMicrotask(drawOutline);

  const page = zoomPage(`note:${n.id}`, {
    paper: 'dotted', height: compact ? '52vh' : 'calc(100vh - 230px)',
    logicalH: 1600, grow: true, minH: 1600, label: 'Handwriting page',
    onConvert: (t, surf) => {
      text.innerHTML += `${text.innerHTML ? '<br>' : ''}${t.replace(/</g, '&lt;')}`;
      saveText.flush();
      surf.deleteSelection();
      toast('Added to typed notes');
    },
  });

  if (n.template) queueMicrotask(() => { const pg = page.querySelector('.zoom-page'); const g = templateGuide(n.template); if (pg && g && !pg.querySelector('.tpl-guide')) pg.prepend(g); });
  const hasText = !!(n.text && n.text.replace(/<[^>]+>/g, '').trim());
  const typedView = h('div', { class: 'typed-view' }, toolbar, h('div', { class: 'typed-wrap' }, text, outline));
  let mode = localStorage.getItem(`sp-note-mode-${n.id}`) || 'write';
  const seg = h('div', { class: 'seg note-mode', role: 'tablist' });
  const body = h('div', {});
  const show = () => {
    fill(seg,
      h('button', { class: mode === 'write' ? 'on' : '', onclick: () => { mode = 'write'; save(); show(); } }, 'Handwriting'),
      h('button', { class: mode === 'type' ? 'on' : '', onclick: () => { mode = 'type'; save(); show(); } }, hasText && mode !== 'type' ? 'Typed text (has notes)' : 'Typed text'));
    page.hidden = mode !== 'write'; typedView.hidden = mode !== 'type';
  };
  const save = () => { try { localStorage.setItem(`sp-note-mode-${n.id}`, mode); } catch {} };
  fill(body, page, typedView);
  show();
  return h('div', { class: 'note-page' }, head, metaRow, compact ? null : seg, body);
}

export const isPage = (o) => !['postit', 'idea', 'job', 'buy', 'sub', 'project', 'goal', 'file', 'client', 'cnote', 'contact'].includes(o.kind);
const noteName = (o) => o.title || (o.kind === 'board' ? 'Untitled whiteboard' : 'Untitled page');

// ----- links between notes -----
// "Linked pages" lets you jump between related pages, like a shortcut.
// Links from a page: other pages, projects and content ideas
const linkKind = (o) => (o.kind === 'project' ? 'project' : o.kind === 'idea' ? 'idea' : 'page');
function linkLabel(o) {
  if (o.kind === 'project') return projLabel(o, { w: 140, maxH: 22, fallback: 'Untitled project' });
  if (o.kind === 'idea') {
    if (o.title) return o.title;
    const t = store.get('ink', `postit:${o.id}`);
    const c = t?.strokes?.length ? inkPreview(t.strokes, 140, { maxH: 22, maxScale: 0.5 }) : null;
    if (c) { c.classList.add('ink-label'); return c; }
    return `${o.role === 'hook' ? 'Hook' : o.role === 'core' ? 'Core idea' : 'Post idea'}${o.stage ? ` · ${o.stage}` : ''}`;
  }
  return noteName(o);
}
export function goToLinked(o) {
  if (o.kind === 'project') { localStorage.setItem('sp-proj-open', o.id); bus.navigate(o.section); return; }
  if (o.kind === 'idea') { localStorage.setItem('sp-idea-open', o.id); localStorage.setItem('sp-content-jump', 'brainstorm'); if (o.board) { try { localStorage.setItem(`sp-board-${o.section}`, o.board); } catch {} } bus.navigate(o.section); return; }
  localStorage.setItem(`sp-note-${o.section || 'notes'}`, o.id); bus.navigate(`notes/${o.id}`);
}
const LINK_ICON = { page: 'note', project: 'folder', idea: 'camera' };
function linksRow(n) {
  const all = store.all('notes').filter(isPage);
  const out = (n.links || []).map((id) => store.get('notes', id)).filter((o) => o && !o.deleted);
  const back = all.filter((o) => o.id !== n.id && (o.links || []).includes(n.id) && !(n.links || []).includes(o.id));
  return h('div', { class: 'note-fact' }, h('span', { class: 'fact-l' }, 'Linked to'),
    h('div', { class: 'fact-v' },
      [...out, ...back].map((o) => h('button', { class: `note-link k-${linkKind(o)}`, onclick: () => goToLinked(o) }, icon(LINK_ICON[linkKind(o)], 14), linkLabel(o))),
      h('button', { class: 'link-add', onclick: () => linkPicker(n) }, out.length || back.length ? 'Edit links' : 'Link a page, project or content idea')));
}

function linkPicker(n) {
  const chosen = new Set(n.links || []);
  const byNew = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);
  const pages = store.all('notes').filter(isPage).filter((o) => o.id !== n.id).sort(byNew);
  const projects = store.all('notes').filter((o) => o.kind === 'project').sort(byNew);
  const ideas = store.all('notes').filter((o) => o.kind === 'idea').sort(byNew);
  const group = (title, list, empty) => h('div', { class: 'link-group' }, h('div', { class: 'link-group-h' }, title),
    list.length ? list.map((o) => h('label', { class: 'link-opt' },
      h('input', { type: 'checkbox', checked: chosen.has(o.id), onchange: (e) => { e.target.checked ? chosen.add(o.id) : chosen.delete(o.id); } }),
      h('span', { class: 'link-opt-l' }, linkLabel(o)))) : h('p', { class: 'link-help' }, empty));
  const body = h('div', { class: 'link-picker' },
    h('p', { class: 'link-help' }, 'Pick what this page goes with. They show under Linked to, and the project shows this page too.'),
    group('Projects', projects, 'No projects yet.'),
    group('Content ideas', ideas, 'No content ideas yet.'),
    group('Pages', pages, 'No other pages yet.'));
  sheet('Link this page', body, { wide: true, actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', run: () => store.put('notes', { id: n.id, links: [...chosen] }) }] });
}

// pages that link to something (for a project's or idea's own page)
export const pagesLinkedTo = (id) => store.all('notes').filter((o) => isPage(o) && (o.links || []).includes(id));
export function linkedPagesRow(id) {
  const list = pagesLinkedTo(id);
  if (!list.length) return null;
  return h('div', { class: 'linked-pages' }, h('span', { class: 'fact-l' }, 'Note pages'),
    ...list.map((o) => h('button', { class: 'note-link k-page', onclick: () => goToLinked(o) }, icon('note', 14), noteName(o))));
}

// ----- whiteboard: a page that keeps growing right and down as you write -----
function boardPage(n, { compact = false } = {}) {
  const inkId = `note:${n.id}`;
  const rec = store.get('ink', inkId);
  const host = h('div', { class: 'zoom-page board-page paper-dotted' });
  const viewport = h('div', { class: 'zoom-viewport', style: { '--vh': compact ? '52vh' : 'calc(100vh - 210px)' } }, host);
  const chip = h('button', { class: 'zoom-chip', hidden: true });
  const wrap = h('div', { class: 'zoom-wrap board-wrap' }, viewport, chip);
  let logicalW = Math.max(2000, rec?.w || 0);
  host.style.width = `${(logicalW / 1000) * 100}%`;
  queueMicrotask(() => {
    let z;
    const surf = new InkSurface(host, {
      strokes: rec?.strokes || [],
      logicalW, growX: true,
      logicalH: Math.max(2000, rec?.h || 0), grow: true, minH: 2000,
      label: 'Whiteboard',
      onGrowX: (w) => { logicalW = w; z?.refresh(); store.put('ink', { id: inkId, w }, { quiet: true }); },
      onChange: (strokes, info) => store.put('ink', { id: inkId, strokes, h: Math.round(surf.logicalH), w: Math.round(surf.logicalW) }, { quiet: !info?.loud }),
    });
    logicalW = surf.logicalW;
    registerLive(inkId, surf, host);
    z = makeZoomable(viewport, host, {
      min: 0.35, max: 3, factor: () => logicalW / 1000,
      onZoom: (sc) => { chip.hidden = Math.abs(sc - 1) < 0.01; chip.textContent = `${Math.round(sc * 100)}%  ·  Reset`; },
    });
    z.refresh();
    chip.onclick = () => z.set(1);
  });
  return wrap;
}
