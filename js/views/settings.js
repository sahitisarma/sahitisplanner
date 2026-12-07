import { icon } from '../icons.js';
// Settings: sections, look and feel, handwriting, Google, backup, install help.
import { h, sheet, toast, colorRow, confirmSheet } from '../ui.js';
import * as store from '../store.js';
import * as model from '../model.js';
import * as G from '../google.js';
import * as E from '../events.js';
import * as sync from '../sync.js';
import { Pen, thumbnail } from '../ink.js';
import * as D from '../dates.js';
import { bus } from '../bus.js';

export function renderSettings(host) {
  const s = model.settings();
  host.append(h('div', { class: 'settings' },
    h('h2', { class: 'page-title' }, 'Settings'),
    updateCard(),
    sectionsCard(),
    lookCard(s),
    writingCard(s),
    googleCard(s),
    dataCard(),
    deletedCard(),
    installCard()));
}

function card(title, ...kids) { return h('div', { class: 'card settings-card' }, h('h3', { class: 'block-h' }, title), ...kids); }

// ---------- sections ----------
function sectionsCard() {
  const secsAll = model.sections({ includeHidden: true });
  const secs = secsAll.filter((x) => !x.removed);
  const pal = model.PALETTES[model.settings().palette] || model.PALETTES.winner;
  const reorder = (i, j) => {
    const a = secs[i], b = secs[j];
    store.put('sections', { id: a.id, order: j }); store.put('sections', { id: b.id, order: i });
    secs.forEach((x, k) => { if (k !== i && k !== j && x.order !== k) store.put('sections', { id: x.id, order: k }, { quiet: true }); });
  };
  return card('Sections',
    h('div', { class: 'sec-rows' }, secs.map((sec, i) => h('div', { class: `sec-row ${sec.hidden ? 'hidden' : ''}` },
      h('button', { class: 'swatch', style: { background: sec.color }, 'aria-label': 'Section color', onclick: () => {
        sheet(`${sec.name} color`, colorRow(pal.swatches, sec.color, (c) => store.put('sections', { id: sec.id, color: c })), { actions: [{ label: 'Done', kind: 'primary' }] });
      } }),
      h('input', { value: sec.name, 'aria-label': 'Section name', onchange: (e) => store.put('sections', { id: sec.id, name: e.target.value.trim() || sec.name }) }),
      
      h('button', { class: 'icon-btn sm', 'aria-label': 'Move up', disabled: i === 0, onclick: () => reorder(i, i - 1) }, icon('up', 18)),
      h('button', { class: 'icon-btn sm', 'aria-label': 'Move down', disabled: i === secs.length - 1, onclick: () => reorder(i, i + 1) }, icon('down', 18)),
      h('button', { class: 'chip', onclick: () => store.put('sections', { id: sec.id, hidden: !sec.hidden }) }, sec.hidden ? 'Show' : 'Hide'),
      h('button', { class: 'icon-btn sm', 'aria-label': 'Delete section', onclick: async () => {
        if (!(await confirmSheet('Delete section?', `“${sec.name}” will be removed.`, 'Delete'))) return;
        if (sec.custom) {
          store.remove('sections', sec.id);
          store.all('items').filter((it) => it.section === sec.id).forEach((it) => store.remove('items', it.id));
        } else store.put('sections', { id: sec.id, hidden: true, removed: true }); // built-ins can come back
      } }, icon('trash', 18))))),
    secsAll.some((x) => x.removed) ? h('button', { class: 'linkish', onclick: () => secsAll.filter((x) => x.removed).forEach((x) => store.put('sections', { id: x.id, hidden: false, removed: false })) }, 'Bring back deleted sections') : null,
    h('div', { class: 'row gap wrap' },
      h('button', { class: 'btn sm', onclick: () => addSection('list') }, 'New list'),
      h('button', { class: 'btn sm', onclick: () => addSection('notes') }, 'New notebook')));
}
function addSection(type) {
  const pal = model.PALETTES[model.settings().palette] || model.PALETTES.winner;
  const n = model.sections({ includeHidden: true }).length;
  const sec = store.put('sections', { id: store.uid(), type, name: type === 'list' ? 'New list' : 'Notebook', color: pal.swatches[n % pal.swatches.length], order: n, hidden: false, custom: true });
  toast(`${sec.name} added. Rename it below.`);
}

// ---------- look ----------
function lookCard(s) {
  const secs = model.sections({ includeHidden: true }).filter((x) => ['todos', 'errands', 'tobuy', 'list'].includes(x.type));
  return card('Look and feel',
    h('div', { class: 'menu-label' }, 'Palette'),
    h('div', { class: 'palette-row' }, Object.entries(model.PALETTES).map(([id, p]) => h('button', {
      class: `palette ${s.palette === id ? 'on' : ''}`, onclick: () => model.applyPalette(id),
    }, h('span', { class: `pal-swatch pat-${p.pattern}`, style: { '--b1': p.backdrop[0], '--b2': p.backdrop[1], '--b3': p.backdrop[2] || p.backdrop[0], '--b4': p.backdrop[3] || p.backdrop[1] } }),
      h('span', { class: 'pal-dots' }, p.swatches.slice(0, 5).map((c) => h('i', { style: { background: c } }))),
      h('span', {}, p.name)))),
    h('div', { class: 'grid2' },
      h('label', {}, 'Heading font', h('select', { onchange: (e) => model.saveSettings({ fontDisplay: e.target.value }) },
        model.FONTS.display.map((f) => h('option', { value: f, selected: s.fontDisplay === f }, f)))),
      h('label', {}, 'Text font', h('select', { onchange: (e) => model.saveSettings({ fontBody: e.target.value }) },
        model.FONTS.body.map((f) => h('option', { value: f, selected: s.fontBody === f }, f)))),
      h('label', {}, 'Text size', h('select', { onchange: (e) => model.saveSettings({ fontSize: Number(e.target.value) }) },
        model.FONT_SIZES.map((z) => h('option', { value: z, selected: s.fontSize === z }, `${z}px`)))),
      h('label', {}, 'Default paper for new pages', h('select', { onchange: (e) => model.saveSettings({ paper: e.target.value }) },
        model.PAPERS.map((p) => h('option', { value: p, selected: s.paper === p }, p[0].toUpperCase() + p.slice(1))))),
      h('label', {}, 'Day starts', h('select', { onchange: (e) => model.saveSettings({ hourStart: Number(e.target.value) }) },
        Array.from({ length: 12 }, (_, i) => h('option', { value: i + 4, selected: s.hourStart === i + 4 }, `${((i + 4) % 12) || 12}${i + 4 < 12 ? 'am' : 'pm'}`)))),
      h('label', {}, 'Day ends', h('select', { onchange: (e) => model.saveSettings({ hourEnd: Number(e.target.value) }) },
        Array.from({ length: 8 }, (_, i) => h('option', { value: i + 17, selected: s.hourEnd === i + 17 }, `${((i + 17) % 12) || 12}pm`))))),
    h('div', { class: 'menu-label' }, 'Default typed style per section'),
    secs.map((sec) => {
      const st = s.sectionStyles[sec.id] || {};
      const save = (patch) => model.saveSettings({ sectionStyles: { ...model.settings().sectionStyles, [sec.id]: { ...st, ...patch } } });
      return h('div', { class: 'row gap wrap sec-style' },
        h('span', { class: 'sec-name', style: { '--c': sec.color } }, sec.name),
        h('select', { 'aria-label': `${sec.name} font`, onchange: (e) => save({ font: e.target.value || undefined }) },
          h('option', { value: '' }, 'Text font'), model.FONTS.body.map((f) => h('option', { value: f, selected: st.font === f }, f))),
        h('select', { 'aria-label': `${sec.name} size`, onchange: (e) => save({ size: Number(e.target.value) || undefined }) },
          h('option', { value: '' }, 'Size'), model.FONT_SIZES.map((z) => h('option', { value: z, selected: st.size === z }, `${z}px`))),
        colorRow([], st.color, (c) => save({ color: c })));
    }));
}

// ---------- handwriting ----------
function writingCard(s) {
  return card('Handwriting',
    h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked: !!s.fingerDraw, onchange: (e) => { model.saveSettings({ fingerDraw: e.target.checked }); Pen.set({ fingerDraw: e.target.checked }); } }),
      h('span', {}, 'Let fingers draw too')),
    h('div', { class: 'menu-label' }, 'Favorite colors'),
    colorRow(s.favColors, null, (c) => {
      const fav = model.settings().favColors;
      if (fav.includes(c)) model.saveSettings({ favColors: fav.filter((x) => x !== c) });
      else model.saveSettings({ favColors: [...fav, c].slice(-10) });
    }),
    h('p', { class: 'hint' }, 'Tap a color to remove it.'));
}

// ---------- Google ----------
function googleCard(s) {
  const connected = G.isConnected();
  const always = G.alwaysOn();
  const lists = store.meta('gtasklists', []) || [];
  const serverInput = h('input', { value: s.authServer || '', placeholder: 'https://sahitis-planner-auth.yourname.workers.dev', 'aria-label': 'Connection server URL', inputmode: 'url' });
  const idInput = h('input', { value: s.googleClientId || '', placeholder: 'xxxxxxxx.apps.googleusercontent.com', 'aria-label': 'Google OAuth client ID' });
  const connect = () => {
    const server = serverInput.value.trim().replace(/\/$/, '');
    const id = idInput.value.trim();
    if (server && !/^https:\/\//.test(server)) { toast('The server address should start with https://'); return; }
    if (!server && !id.endsWith('.apps.googleusercontent.com')) { toast('Add your connection server address (recommended) or a Google client ID.'); return; }
    model.saveSettings({ authServer: server, googleClientId: id });
    setTimeout(() => G.connect(), 150);
  };
  return card('Google Calendar and Tasks',
    connected
      ? h('p', { class: 'ok' }, `${always ? 'Always connected' : 'Connected'}${G.email() ? ` as ${G.email()}` : ''}`)
      : null,
    h('label', {}, 'Connection server', serverInput),
    h('details', { class: 'advanced' },
      h('summary', {}, 'No server? Use a client ID instead'),
      h('label', {}, 'OAuth client ID', idInput),
      null),
    h('div', { class: 'row gap wrap' },
      h('button', { class: 'btn primary', onclick: connect }, connected ? 'Reconnect Google' : 'Connect Google'),
      connected ? h('button', { class: 'btn', onclick: () => sync.soon(0) }, 'Sync now') : null,
      G.wasConnected() ? h('button', { class: 'btn danger', onclick: async () => {
        if (await confirmSheet('Disconnect Google?', 'Your planner stays on this device. Syncing stops until you reconnect.', 'Disconnect')) { G.disconnect(); bus.rerender(); }
      } }, 'Disconnect') : null),
    connected ? h('div', { class: 'grid2' },
      h('label', {}, 'New events go to', h('select', { onchange: (e) => model.saveSettings({ defaultCalendar: e.target.value }) },
        E.writableCalendars().map((c) => h('option', { value: c.id, selected: E.defaultCalendarId() === c.id }, c.summary)))),
      h('label', {}, 'New to-dos also go to Google Tasks list', h('select', { onchange: (e) => model.saveSettings({ newTaskList: e.target.value }) },
        h('option', { value: '' }, 'Keep in planner only'),
        lists.map((l) => h('option', { value: l.id, selected: s.newTaskList === l.id }, l.title))))) : null);
}

// ---------- data ----------
const KIND_LABEL = { client: 'Client', cnote: 'Client note', contact: 'Client contact', file: 'File', job: 'Job', idea: 'Post or idea', project: 'Project', buy: 'Purchase', sub: 'Subscription', postit: 'Post-it', goal: 'Savings goal' };
// ink that belongs to a note, so restoring the note brings its handwriting back too
const inkFor = (n) => store.all('ink', true).filter((r) => [`note:${n.id}`, `postit:${n.id}`, `parts:${n.id}`, `list:proj:${n.id}`].includes(r.id) || r.id.startsWith(`job:${n.id}`) || r.id.startsWith(`proj:${n.id}:`) || r.id.startsWith(`brief:${n.id}:`));
function deletedRecently() {
  const since = Date.now() - 30 * 86400000;
  const notes = store.all('notes', true).filter((n) => n.deleted && (n.updatedAt || 0) > since && !n.fresh);
  const items = store.all('items', true).filter((n) => n.deleted && (n.updatedAt || 0) > since && (n.title || n.text));
  const secs = store.all('sections', true).filter((x) => (x.deleted || x.removed) && (x.updatedAt || 0) > since);
  return [
    ...notes.map((n) => ({ at: n.updatedAt, label: n.title || n.company || n.name || (KIND_LABEL[n.kind] ? `${KIND_LABEL[n.kind]} (handwritten)` : 'Page'), kind: KIND_LABEL[n.kind] || 'Page',
      restore: () => { store.put('notes', { id: n.id, deleted: false }); for (const r of inkFor(n)) if (r.deleted) store.put('ink', { id: r.id, deleted: false }); } })),
    ...items.map((it) => ({ at: it.updatedAt, label: it.title || it.text, kind: 'List item', restore: () => store.put('items', { id: it.id, deleted: false }) })),
    ...secs.map((x) => ({ at: x.updatedAt, label: x.name, kind: 'Section', restore: () => store.put('sections', { id: x.id, deleted: false, removed: false, hidden: false }) })),
  ].sort((a, b) => b.at - a.at);
}
function deletedCard() {
  const list = deletedRecently();
  return card('Recently deleted',
    h('p', { class: 'muted small' }, 'Anything you delete stays here for 30 days.'),
    list.length ? h('div', { class: 'deleted-list' }, list.slice(0, 60).map((d) => h('div', { class: 'deleted-row' },
      h('span', { class: 'dl-what' }, d.label), h('span', { class: 'dl-kind' }, `${d.kind} · ${D.fmtShort(D.key(new Date(d.at)))}`),
      h('button', { class: 'btn sm', onclick: () => { d.restore(); toast('Restored'); bus.rerender(); } }, 'Restore'))))
      : h('p', { class: 'muted small' }, 'Nothing deleted lately.'));
}
// one quiet place to pull the newest version
function updateCard() {
  return card('Updates',
    h('div', { class: 'update-row' },
      h('p', { class: 'muted small' }, 'The planner updates itself. If something looks out of date, get the newest version now. Your work is saved first.'),
      h('button', { class: 'btn', onclick: async (e) => {
        e.currentTarget.disabled = true; e.currentTarget.textContent = 'Getting it…';
        try { sessionStorage.setItem('sp-manual-update', '1'); const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch {}
        await store.flushNow?.();
        location.replace(location.pathname + '?v=' + Date.now() + location.hash);
      } }, 'Get latest version')));
}

function dataCard() {
  const last = Number(localStorage.getItem('sp-last-backup')) || 0;
  return card('Backup and export',
    h('p', { class: 'muted small' }, last ? `Last backup downloaded ${D.fmtShort(D.key(new Date(last)))}.` : 'You have not downloaded a backup yet. It takes a second and keeps a copy you control.'),
    h('div', { class: 'row gap wrap' },
      h('button', { class: 'btn primary', onclick: exportData }, 'Download a backup'),
      h('label', { class: 'btn' }, 'Restore from a backup', h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: (e) => importData(e.target.files[0]) })),
      h('button', { class: 'btn', onclick: printPages }, 'Save pages as a PDF')));
}
// Every handwritten Notes page, one per sheet, for "Save as PDF" in the print menu.
function printPages() {
  const pages = store.all('notes').filter((n) => !n.kind || n.kind === 'page' || n.kind === 'whiteboard').sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const root = h('div', { id: 'print-root' });
  for (const n of pages) {
    const ink = store.get('ink', `note:${n.id}`);
    const pg = h('section', { class: 'print-page' }, h('h1', {}, n.title || 'Untitled page'), n.day ? h('p', {}, D.fmtShort(n.day)) : null);
    if (ink?.strokes?.length) pg.append(thumbnail(ink.strokes, 1400, ink.w || 1000, Math.max(1414, ink.h || 1414)));
    if (n.text) pg.append(h('div', { class: 'print-text' }, n.text));
    root.append(pg);
  }
  if (!pages.length) { toast('No Notes pages yet'); return; }
  document.body.append(root);
  document.documentElement.classList.add('printing');
  const done = () => { document.documentElement.classList.remove('printing'); root.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 300);
  setTimeout(() => { if (root.isConnected && !matchMedia('print').matches) done(); }, 60000);
}
function exportData() {
  const snap = store.snapshot();
  const blob = new Blob([JSON.stringify({ app: 'sahitis-planner', v: 1, at: new Date().toISOString(), data: snap })], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `sahitis-planner-backup-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  try { localStorage.setItem('sp-last-backup', String(Date.now())); } catch {}
}
async function importData(file) {
  if (!file) return;
  try {
    const json = JSON.parse(await file.text());
    if (json.app !== 'sahitis-planner') throw new Error('not ours');
    if (!(await confirmSheet('Restore backup?', 'Items in the backup will be merged into your planner. Newer versions win.', 'Restore', 'primary'))) return;
    for (const [col, recs] of Object.entries(json.data)) {
      for (const r of recs) {
        const cur = store.getRaw(col, r.id);
        if (!cur || (r.updatedAt || 0) > (cur.updatedAt || 0)) store.replace(col, r, { silent: true });
      }
    }
    await store.flushNow();
    toast('Backup restored');
    bus.rerender();
  } catch { toast('That file is not a planner backup.'); }
}

// ---------- install ----------
function installCard() {
  return card('Add to your iPad Home Screen',
    h('ol', { class: 'steps' },
      h('li', {}, 'Open this planner’s link in Safari on your iPad.'),
      h('li', {}, 'Tap the Share button (square with an arrow).'),
      h('li', {}, 'Choose “Add to Home Screen”, keep the name “Sahiti’s Planner”, tap Add.'),
      h('li', {}, 'Open it from the new icon.')));
}
