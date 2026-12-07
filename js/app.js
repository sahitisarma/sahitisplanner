import { icon } from './icons.js';
// Sahiti's Planner: app shell.
import * as store from './store.js';
import { APP_VERSION } from './version.js';
import * as model from './model.js';
import * as sync from './sync.js';
import * as G from './google.js';
import { h, $, toast, menu, fill, closeMenu } from './ui.js';
import { bus } from './bus.js';
import { mountDock } from './dock.js';
import { renderEverything } from './views/everything.js';
import { renderSection } from './views/section.js';
import { filesFor, openFilesSheet } from './views/files.js';
import { renderSettings } from './views/settings.js';
import { renderReview } from './views/review.js';
import { openSearch } from './views/search.js';
import { renderNotes } from './views/notes.js';
import { openCapture } from './views/capture.js';
import { openEventEditor, openDaySheet, timeBlock } from './views/calendar.js';
import { refreshInkPads } from './views/inkpad.js';
import { refreshInk } from './views/items.js';
import { History } from './ink.js';
import { todayKey } from './dates.js';

let route = 'everything';

async function boot() {
  await store.init();
  model.seed();
  applyTheme();
  route = (location.hash.startsWith('#/') ? location.hash.slice(2) : '') || localStorage.getItem('sp-route') || 'everything';

  document.body.append(
    h('div', { id: 'backdrop' }),
    h('div', { id: 'app' },
      h('header', { id: 'topbar' },
        h('button', { class: 'logo', onclick: () => navigate('everything'), 'aria-label': 'Dashboard' }, 'Sahiti’s Planner'),
        h('button', { id: 'section-pick', 'aria-haspopup': 'menu', 'aria-label': 'Go to a section' }),
        h('button', { id: 'side-toggle', class: 'icon-btn', 'aria-label': 'Show or hide the sections', title: 'Show or hide the sections', onclick: () => {
          const hidden = localStorage.getItem('sp-side-hidden') === '1';
          localStorage.setItem('sp-side-hidden', hidden ? '0' : '1');
          document.documentElement.classList.toggle('side-hidden', !hidden);
        } }, h('span', { class: 'side-toggle-ico' })),
        h('div', { id: 'toolbar-host' }),
        h('div', { class: 'top-right' },
          h('button', { id: 'status', class: 'status', 'aria-live': 'polite', onclick: onStatusTap }),
          h('button', { class: 'icon-btn', 'aria-label': 'Settings', title: 'Settings', onclick: () => navigate('settings') }, icon('gear', 22)))),
      h('nav', { id: 'toptabs', class: 'sidenav', 'aria-label': 'Sections' }),
      h('main', { id: 'main', 'data-scroll-key': 'main' })),
    h('nav', { id: 'tabs', 'aria-label': 'Sections' }),
    h('div', { id: 'toasts', 'aria-live': 'polite' }));

  bus.navigate = navigate;
  bus.rerender = () => render();
  bus.openDay = openDaySheet;
  bus.timeBlock = timeBlock;
  bus.editEvent = openEventEditor;
  bus.capture = (text, voice) => openCapture(text || '', voice || null);

  window.addEventListener('hashchange', () => {
    const r = location.hash.startsWith('#/') ? location.hash.slice(2) : '';
    if (r && r !== route) navigate(r);
  });
  mountDock($('#toolbar-host'), { onCapture: () => openCapture(), onFocus: toggleFocus });
  if (localStorage.getItem('sp-focus') === '1') document.documentElement.classList.add('focus');
  wireStoreEvents();
  render();
  window.__spBooted = true; document.body.classList.add('sp-ready'); document.getElementById('sp-boot')?.remove();
  renderStatus();
  keyboard();
  await sync.start();
  registerSW();
  watchDay();
  // say so when an update has just come in
  try { const seen = +localStorage.getItem('sp-ver') || 0; if (seen && seen < APP_VERSION) toast(`Planner updated to version ${APP_VERSION}`, { ms: 3500 }); localStorage.setItem('sp-ver', String(APP_VERSION)); } catch {}
  // New day while the app stays open: rollover shows up without a refresh.
  let day = todayKey();
  setInterval(() => { if (todayKey() !== day) { day = todayKey(); render(); } }, 60_000);
}

// ---------- theme ----------
export function applyTheme() {
  const s = model.settings();
  const p = model.PALETTES[s.palette] || model.PALETTES.winner;
  const r = document.documentElement.style;
  r.setProperty('--paper', p.paper);
  r.setProperty('--ink', p.ink);
  r.setProperty('--line', p.line);
  r.setProperty('--fill', p.fill || p.line);
  r.setProperty('--card-solid', p.card || '#FFFFFF');
  r.setProperty('--muted-solid', p.muted || '#8B7074');
  r.setProperty('--b1', p.backdrop[0]);
  r.setProperty('--b2', p.backdrop[1]);
  r.setProperty('--b3', p.backdrop[2] || p.backdrop[0]);
  r.setProperty('--b4', p.backdrop[3] || p.backdrop[1]);
  p.swatches.forEach((c, i) => r.setProperty(`--s${i}`, c));
  r.setProperty('--accent', p.swatches[0]);
  r.setProperty('--accent2', p.swatches[1]);
  r.setProperty('--font-display', `'${s.fontDisplay}', 'Cormorant Garamond', Georgia, serif`);
  r.setProperty('--font-body', `'${s.fontBody}', 'Inter', system-ui, sans-serif`);
  r.setProperty('--fs', `${s.fontSize}px`);
  document.documentElement.dataset.pattern = p.pattern;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', p.backdrop[0]);
}

// Focus mode: hide the tabs and headers so the page gets the whole screen.
function toggleFocus() {
  const on = document.documentElement.classList.toggle('focus');
  try { localStorage.setItem('sp-focus', on ? '1' : '0'); } catch {}
  toast(on ? 'Focus mode on. Tap the corners icon again to exit.' : 'Focus mode off', { ms: 1800 });
}

// ---------- routing ----------
function navigate(r) {
  route = r;
  try { localStorage.setItem('sp-route', r); } catch {}
  try { history.replaceState(null, '', `#/${r}`); } catch {}
  // Going to another page always works, even if a text box still has focus
  // (on iPad, tapping a tab doesn't take focus away from what you typed in).
  try { document.activeElement?.blur?.(); } catch {}
  pendingRender = false;
  render({ resetScroll: true, force: true });
}

// ---------- rendering ----------
let pendingRender = false;
function render({ resetScroll = false, force = false } = {}) {
  // Never re-render under your Pencil or while you are typing.
  const main = $('#main');
  // Defer only while the Pencil is down or you're typing in a rich-text note.
  const busy = () => {
    const a = document.activeElement;
    return !!document.querySelector('.ink-host.writing') || !!(a && main.contains(a) && (a.isContentEditable || (a.matches('input, textarea') && !a.dataset.fk)));
  };
  if (!force && busy()) {
    if (!pendingRender) {
      pendingRender = true;
      const later = () => setTimeout(() => {
        if (busy()) return;
        pendingRender = false;
        document.removeEventListener('focusout', later);
        document.removeEventListener('pointerup', later);
        render();
      }, 40);
      document.addEventListener('focusout', later);
      document.addEventListener('pointerup', later);
    }
    return;
  }
  const scrolls = resetScroll ? {} : saveScroll();
  const act = document.activeElement;
  const focus = act?.dataset?.fk ? { fk: act.dataset.fk, s: act.selectionStart, e: act.selectionEnd } : null;
  renderTabs();
  fill(main);
  main.className = `route-${route.split('/')[0]}`;
  if (route === 'everything') renderEverything(main);
  else if (route === 'settings') renderSettings(main);
  else if (route === 'review') renderReview(main);
  else if (route.startsWith('notes/')) {
    const id = route.split('/')[1];
    const n = store.get('notes', id);
    const sec = model.section(n?.section || 'notes') || model.sectionByType('notes');
    renderNotes(main, sec, { noteId: id });
  } else {
    const sec = model.section(route);
    if (!sec || sec.hidden) { route = 'everything'; return render(); }
    const nFiles = filesFor({ section: sec.id }).length;
    main.append(h('div', { class: 'page-title-row' },
      h('h2', { class: 'page-title', style: { '--c': sec.color } }, sec.name),
      sec.type === 'calendar' ? null : h('button', { class: 'btn sm files-open', onclick: () => openFilesSheet({ section: sec.id }, `${sec.name} files`) }, icon('clip', 16), nFiles ? `Files ${nFiles}` : 'Files')));
    renderSection(main, sec);
  }
  if (focus && !bus.focusItem) {
    const el = main.querySelector(`[data-fk="${CSS.escape(focus.fk)}"]`);
    if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(focus.s, focus.e); } catch {} }
  }
  requestAnimationFrame(() => restoreScroll(scrolls));
}

function saveScroll() {
  const out = {};
  document.querySelectorAll('[data-scroll-key]').forEach((el) => { out[el.dataset.scrollKey] = el.scrollTop; });
  out.__win = window.scrollY;
  return out;
}
function restoreScroll(s) {
  document.querySelectorAll('[data-scroll-key]').forEach((el) => { if (s[el.dataset.scrollKey]) el.scrollTop = s[el.dataset.scrollKey]; });
  if (s.__win) window.scrollTo(0, s.__win);
}

// Sections live in one dropdown at the top left, instead of tabs down the side.
function renderTabs() {
  renderTopTabs();
  const pick = $('#section-pick');
  if (!pick) return;
  const cur = route.split('/')[0] === 'notes' && route.includes('/') ? 'notes' : route;
  const secs = model.sections();
  const now = secs.find((s) => s.id === cur);
  const name = cur === 'everything' ? 'Dashboard' : cur === 'settings' ? 'Settings' : now?.name || 'Sections';
  fill(pick, h('span', { class: 'sp-dot', style: { background: now?.color || 'var(--ink)' } }), h('span', { class: 'sp-name' }, name), icon('down', 16));
  pick.onclick = () => {
    const item = (id, label, color) => ({ el: h('button', { class: `menu-item sec-item ${cur === id ? 'on' : ''}`, onclick: () => { closeMenu(); navigate(id); } },
      h('span', { class: 'sp-dot', style: { background: color } }), label) });
    menu(pick, [
      item('everything', 'Dashboard', 'var(--ink)'),
      '-',
      ...secs.map((s) => item(s.id, s.name, s.color)),
      '-',
      item('settings', 'Edit sections and settings', 'transparent'),
    ]);
  };
}

// Sections in a roomy sidebar on the left, grouped. It folds down to a slim rail.
function renderTopTabs() {
  const nav = $('#toptabs');
  if (!nav) return;
  const cur = route.split('/')[0] === 'notes' && route.includes('/') ? 'notes' : route;
  const pref = localStorage.getItem('sp-side-folded');
  // portrait gets the slim rail by default, so there's more room to write
  const folded = pref == null ? matchMedia('(orientation: portrait)').matches : pref === '1';
  document.documentElement.classList.toggle('side-hidden', localStorage.getItem('sp-side-hidden') === '1');
  document.documentElement.classList.toggle('side-folded', folded);
  const ICON_BY_TYPE = { calendar: 'calendar', todos: 'todo', errands: 'errands', tobuy: 'cart', notes: 'note', voice: 'mic', money: 'wallet', jobs: 'briefcase', projects: 'folder', clients: 'users', content: 'camera', board: 'board' };
  const iconFor = (id, s) => (id === 'everything' ? 'dashboard' : id === 'review' ? 'week' : id === 'settings' ? 'gear'
    : ICON_BY_TYPE[s?.type] || ICON_BY_TYPE[id] || (/chore|clean/i.test(s?.name || '') ? 'chores' : /errand/i.test(s?.name || '') ? 'errands' : /buy|shop|grocer/i.test(s?.name || '') ? 'cart' : 'list'));
  const item = (id, label, color, s) => h('button', { class: `side-item ${cur === id ? 'on' : ''}`, style: { '--c': color }, title: label, onclick: () => navigate(id) },
    h('span', { class: 'side-ico' }, icon(iconFor(id, s), 18)), h('span', { class: 'side-label' }, label));
  const groupOf = (s) => (['content', 'projects', 'clients', 'notes', 'voice', 'board'].includes(s.type) ? 1 : ['money', 'jobs'].includes(s.type) ? 2 : 0);
  const secs = model.sections();
  const kids = [
    h('button', { class: 'side-item side-search', title: 'Search', onclick: () => openSearch() }, h('span', { class: 'side-ico' }, icon('search', 17)), h('span', { class: 'side-label' }, 'Search')),
    item('everything', 'Dashboard', '#3A1C22'),
    item('review', 'This week', '#B8868F')];
  ['Plan', 'Make', 'Life'].forEach((name, g) => {
    const list = secs.filter((s) => groupOf(s) === g);
    if (list.length) kids.push(h('div', { class: 'side-head' }, name), ...list.map((s) => item(s.id, s.name, s.color, s)));
  });
  kids.push(h('div', { class: 'side-foot' },
    h('button', { class: `side-item small ${cur === 'settings' ? 'on' : ''}`, style: { '--c': 'var(--muted)' }, title: 'Edit sections', onclick: () => navigate('settings') }, h('span', { class: 'side-ico' }, icon('gear', 17)), h('span', { class: 'side-label' }, 'Edit sections')),
    h('button', { class: 'side-fold', 'aria-label': folded ? 'Open the sidebar' : 'Fold the sidebar', onclick: () => { localStorage.setItem('sp-side-folded', folded ? '0' : '1'); renderTopTabs(); } }, icon(folded ? 'right' : 'left', 16))));
  fill(nav, kids);
}

function textOn(hex) {
  const n = parseInt((hex || '#000000').slice(1), 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.66 ? '#3A1C22' : '#FFFFFF';
}

// ---------- store -> UI ----------
let renderTimer;
function wireStoreEvents() {
  store.on((ev) => {
    if (ev.type === 'status') return renderStatus();
    if (ev.type !== 'change') return;
    if (ev.col === 'meta' && ev.id === 'settings') { applyTheme(); }
    if (ev.quiet) return;
    if (ev.col === 'ink') refreshInkPads();
    if (ev.col === 'items' && ev.fromSync) refreshInk(ev.id);
    if (ev.col === 'meta' && ev.id === 'local:gqueue') return;
    clearTimeout(renderTimer);
    const later = () => { const since = performance.now() - (window.__spInkAt || 0); if (since < 1500) { renderTimer = setTimeout(later, 1500 - since + 50); return; } render(); };
    renderTimer = setTimeout(later, ev.fromSync ? 250 : 60);
  });
}

// ---------- status pill ----------
function renderStatus() {
  const st = store.getStatus();
  const el = $('#status');
  if (!el) return;
  let label, cls;
  if (st.save === 'saving') { label = 'Saving…'; cls = 'saving'; }
  else if (st.save === 'error') { label = 'Needs attention'; cls = 'attention'; }
  else if (st.sync === 'syncing') { label = 'Syncing…'; cls = 'syncing'; }
  else if (st.sync === 'attention') { label = 'Needs attention'; cls = 'attention'; }
  else if (st.sync === 'offline') { label = 'Saved · offline'; cls = 'offline'; }
  else if (st.sync === 'synced') { label = 'Saved · synced'; cls = 'saved'; }
  else { label = 'Saved'; cls = 'saved'; }
  el.className = `status ${cls}`;
  fill(el, h('i', { class: 'dot' }), h('span', {}, label));
  el.title = st.message || (st.sync === 'local' ? 'Saved on this device' : label);
}
function onStatusTap(e) {
  const st = store.getStatus();
  const items = [{ el: h('div', { class: 'menu-block status-detail' }, st.message || 'Everything is saved on this device.') }];
  if (!G.configured()) items.push({ label: 'Set up Google sync', icon: '⚙', run: () => navigate('settings') });
  else if (!G.isConnected()) items.push({ label: 'Reconnect Google', icon: '↻', run: () => G.connect({ silent: G.wasConnected() }).catch(() => navigate('settings')) });
  else items.push({ label: 'Sync now', icon: '↻', run: () => sync.soon(0) });
  menu(e.currentTarget, items);
}

// ---------- keyboard shortcuts (computer) ----------
function keyboard() {
  document.addEventListener('keydown', (e) => {
    const typing = e.target.matches?.('input, textarea, [contenteditable]');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault(); e.shiftKey ? History.redo() : History.undo();
    }
    if (!typing && e.key === 'k' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); openCapture(); }
  });
}

// The iPad keeps the planner open overnight. When the date changes, redraw so
// yesterday's checked-off lines clear and repeating lines reset.
let shownDay = null;
function watchDay() {
  shownDay = todayKey();
  const tick = () => { const t = todayKey(); if (t !== shownDay) { shownDay = t; bus.rerender(); } };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });
  setInterval(tick, 60 * 1000);
}

function registerSW() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            toast('A new version is ready', { action: 'Update', onAction: async () => { await store.flushNow(); location.reload(); }, ms: 10000 });
          }
        });
      });
      // the iPad keeps the app open for days, so look for a new version whenever you come back to it
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      setInterval(check, 20 * 60 * 1000);
    }).catch(() => {});
  }
}

boot().catch((e) => {
  console.error(e);
  document.body.append(h('div', { class: 'fatal' }, h('h2', {}, 'The planner could not start'), h('p', {}, String(e?.message || e)),
    h('p', {}, 'Your saved data is safe. Try reloading. If you are in Private Browsing, open it in a normal Safari tab.')));
});
