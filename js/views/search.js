// Search everything: typed text everywhere, plus your handwriting
// (read in the background, a few pages at a time, and remembered on this iPad).
import { h, fill, sheet, debounce } from '../ui.js';
import { openClientNote } from './clients.js';
import * as store from '../store.js';
import * as D from '../dates.js';
import * as model from '../model.js';
import { recognize } from '../ink.js';
import { bus } from '../bus.js';
import { goToFile } from './files.js';

const IDX_KEY = 'sp-ink-index';
let index = {};
try { index = JSON.parse(localStorage.getItem(IDX_KEY) || '{}'); } catch {}
const saveIndex = debounce(() => { try { localStorage.setItem(IDX_KEY, JSON.stringify(index)); } catch {} }, 800);

// split a page's strokes into lines and read each line
async function readInk(rec) {
  const ink = rec.strokes.filter((s) => s.tool !== 'hl' && s.pts.length >= 3);
  const rows = new Map();
  for (const s of ink) {
    const ys = []; for (let i = 1; i < s.pts.length; i += 3) ys.push(s.pts[i]); ys.sort((a, b) => a - b);
    const r = Math.floor(ys[ys.length >> 1] / 40);
    if (!rows.has(r)) rows.set(r, []); rows.get(r).push(s);
  }
  const out = [];
  for (const r of [...rows.keys()].sort((a, b) => a - b).slice(0, 40)) {
    try { const t = await recognize(rows.get(r)); if (t) out.push(t); } catch { break; }
  }
  return out.join(' \n');
}
let indexing = false;
async function indexSome(onDone, max = 24) {
  if (indexing || !navigator.onLine) return;
  indexing = true;
  const todo = store.all('ink').filter((r) => r.strokes?.length && !r.id.startsWith('quick:') && (!index[r.id] || index[r.id].at < (r.updatedAt || 0)))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, max);
  for (const r of todo) {
    index[r.id] = { at: r.updatedAt || Date.now(), text: await readInk(r) };
    saveIndex();
    onDone?.();
  }
  indexing = false;
}

// where a piece of ink or a note lives, and how to get there
function placeOfInk(id) {
  const secs = model.sections({ includeHidden: true });
  const sec = (sid) => secs.find((s) => s.id === sid);
  let m;
  if ((m = id.match(/^cnote:(.+)$/))) { const n = store.get('notes', m[1]); return n && { where: `Client note${n.day ? `, ${D.fmtShort(n.day)}` : ''}`, go: () => openClientNote(n) }; }
  if ((m = id.match(/^client:([^:]+)/)) || (m = id.match(/^cbrief:([^:]+)/)) || (m = id.match(/^brief:([^:]+)/)) && store.get('notes', m[1])?.kind === 'client') { const c = store.get('notes', m[1]); return c && { where: 'Client', go: () => { localStorage.setItem('sp-client-open', c.id); bus.navigate(c.section); } }; }
  if ((m = id.match(/^contact:([^:]+)/))) { const p = store.get('notes', m[1]); return p && { where: 'Client contact', go: () => { localStorage.setItem('sp-client-open', p.client); localStorage.setItem(`sp-client-tab-${p.client}`, 'people'); bus.navigate(p.section); } }; }
  if ((m = id.match(/^list:proj:(.+)$/)) || (m = id.match(/^proj:([^:]+)/))) { const p = store.get('notes', m[1]); return p && { where: `Project${p.name ? `: ${p.name}` : ''}`, go: () => { localStorage.setItem('sp-proj-open', p.id); bus.navigate(p.section); } }; }
  if ((m = id.match(/^list:(.+)$/))) { const s = sec(m[1]); return s && { where: s.name, go: () => bus.navigate(s.id) }; }
  if ((m = id.match(/^day:(\d{4}-\d\d-\d\d)/))) return { where: `Day page, ${D.fmtShort(m[1])}`, go: () => { localStorage.setItem('sp-cal-day', m[1]); bus.navigate('calendar'); } };
  if ((m = id.match(/^note:(.+)$/))) { const n = store.get('notes', m[1]); return n && { where: `Notes${n.title ? `: ${n.title}` : ''}`, go: () => bus.navigate(`notes/${n.id}`) }; }
  if ((m = id.match(/^brief:([^:]+)/))) { const n = store.get('notes', m[1]); return n && placeOfNote(n); }
  if ((m = id.match(/^(?:postit|parts):(.+)$/))) { const n = store.get('notes', m[1]); return n && placeOfNote(n); }
  if ((m = id.match(/^job:([^:]+)/))) { const n = store.get('notes', m[1]); return n && placeOfNote(n); }
  if ((m = id.match(/^(?:hooks-page|hooks|ccal|desk):([^:]+)/))) { const s = sec(m[1]); return s && { where: `${s.name}`, go: () => bus.navigate(s.id) }; }
  return null;
}
function placeOfNote(n) {
  const s = model.sections({ includeHidden: true }).find((x) => x.id === n.section);
  const name = s?.name || '';
  if (n.kind === 'job') return { where: `${name}: job`, go: () => { localStorage.setItem('sp-job-open', n.id); bus.navigate(n.section); } };
  if (n.kind === 'file') return { where: n.day ? `File on ${D.fmtShort(n.day)}` : 'File', go: () => goToFile(n) };
  const host = store.get('notes', n.section);
  if (n.kind === 'postit' && host?.kind === 'project') return { where: 'Project post-it', go: () => { localStorage.setItem(`sp-proj-tab-${host.id}`, 'wall'); localStorage.setItem('sp-proj-open', host.id); bus.navigate(host.section); } };
  if (n.kind === 'postit' && s?.type === 'projects') return { where: 'Projects: brainstorm', go: () => { localStorage.setItem('sp-proj-view-jump', 'brainstorm'); bus.navigate(s.id); } };
  if (n.kind === 'project') return { where: 'Project', go: () => { localStorage.setItem('sp-proj-open', n.id); bus.navigate(n.section); } };
  if (n.kind === 'idea') return { where: `${name}: ${n.role === 'hook' ? 'hook' : 'post'}`, go: () => { localStorage.setItem('sp-idea-open', n.id); bus.navigate(n.section); } };
  if (n.kind === 'buy' || n.kind === 'sub') return { where: `${name}: ${n.kind === 'buy' ? `purchase ${n.date ? D.fmtShort(n.date) : ''}` : 'subscription'}`, go: () => bus.navigate(n.section) };
  return { where: name || 'Notes', go: () => bus.navigate(`notes/${n.id}`) };
}

export function search(q) {
  q = q.trim().toLowerCase();
  if (q.length < 2) return [];
  const hit = (t) => t && String(t).toLowerCase().includes(q);
  const snip = (t) => { const s = String(t); const i = s.toLowerCase().indexOf(q); return (i > 30 ? '…' : '') + s.slice(Math.max(0, i - 30), i + q.length + 50).replace(/\s+/g, ' '); };
  const res = [];
  const secs = model.sections({ includeHidden: true });
  for (const it of store.all('items')) if (hit(it.title || it.text)) { const s = secs.find((x) => x.id === it.section); res.push({ text: snip(it.title || it.text), where: s?.name || 'List', go: () => bus.navigate(it.section || 'todos') }); }
  for (const n of store.all('notes')) {
    const fields = [n.title, n.text, n.company, n.role, n.name, n.jd, n.next, n.notes, n.salary, n.resume, n.platform, n.pillar].filter(Boolean);
    const f = fields.find(hit);
    if (f) { const p = placeOfNote(n); res.push({ text: snip(f), ...p }); }
  }
  for (const ev of store.all('events')) if (hit(ev.summary) || hit(ev.description)) {
    const day = ev.allDay ? ev.start : D.key(new Date(ev.start));
    res.push({ text: ev.summary || 'Event', where: `Calendar, ${D.fmtShort(day)}`, go: () => { localStorage.setItem('sp-cal-day', day); bus.navigate('calendar'); } });
  }
  for (const v of store.all('voice')) if (hit(v.transcript) || hit(v.title)) res.push({ text: snip(v.transcript || v.title), where: 'Voice note', go: () => bus.navigate('voice') });
  for (const [id, { text }] of Object.entries(index)) if (hit(text)) { const p = placeOfInk(id); if (p) res.push({ text: snip(text), ink: true, ...p }); }
  return res.slice(0, 80);
}

export function openSearch() {
  let q = '';
  const list = h('div', { class: 'search-results' });
  const status = h('div', { class: 'search-status' });
  const draw = () => {
    const res = search(q);
    const pending = store.all('ink').filter((r) => r.strokes?.length && !r.id.startsWith('quick:') && (!index[r.id] || index[r.id].at < (r.updatedAt || 0))).length;
    fill(status, pending ? `Still reading ${pending} handwritten page${pending === 1 ? '' : 's'}. More results may show up.` : 'Searching typed text and handwriting.');
    fill(list, q.trim().length < 2 ? h('p', { class: 'job-hint' }, 'Type a word: a store, a company, a hook, anything you wrote.')
      : res.length ? res.map((r) => h('button', { class: 'search-row', onclick: () => { ui.close(); r.go(); } },
        h('span', { class: 'sr-text' }, r.text), h('span', { class: 'sr-where' }, `${r.ink ? 'Handwriting · ' : ''}${r.where}`)))
        : h('p', { class: 'job-hint' }, 'Nothing found yet.'));
  };
  const input = h('input', { class: 'search-in', type: 'search', placeholder: 'Search your planner', oninput: debounce((e) => { q = e.target.value; draw(); }, 150) });
  const ui = sheet('Search', h('div', { class: 'search-box' }, input, status, list));
  setTimeout(() => input.focus(), 60);
  draw();
  indexSome(draw);
}
