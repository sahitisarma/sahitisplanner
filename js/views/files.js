// Files you attach to a day, a section, a project or a job.
// The file itself lives on this iPad (and in your Google Drive app folder once it syncs).
import * as store from '../store.js';
import { h, fill, sheet, toast, confirmSheet } from '../ui.js';
import { icon } from '../icons.js';
import { bus } from '../bus.js';
import * as D from '../dates.js';
import { fetchFile } from '../sync.js';

const MAX = 60 * 1024 * 1024; // 60 MB a file

// where = { day } | { section } | { owner }
const match = (n, where) => n.kind === 'file' && (where.day ? n.day === where.day : where.owner ? n.owner === where.owner : n.section === where.section && !n.day && !n.owner);
export const filesFor = (where) => store.all('notes').filter((n) => match(n, where)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
export const hasFiles = (where) => store.all('notes').some((n) => match(n, where));

const kindOf = (f) => {
  const m = f.mime || '', ext = (f.name.split('.').pop() || '').toLowerCase();
  if (m.startsWith('image/')) return 'image';
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (m.startsWith('audio/')) return 'audio';
  if (m.startsWith('video/')) return 'video';
  if (['doc', 'docx', 'pages', 'txt', 'rtf', 'md'].includes(ext)) return 'doc';
  if (['xls', 'xlsx', 'csv', 'numbers'].includes(ext)) return 'sheet';
  if (['ppt', 'pptx', 'key'].includes(ext)) return 'slides';
  return 'file';
};
const LABEL = { image: 'Image', pdf: 'PDF', audio: 'Audio', video: 'Video', doc: 'Doc', sheet: 'Sheet', slides: 'Slides', file: 'File' };
const size = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export async function addFiles(list, where) {
  let added = 0;
  for (const file of list) {
    if (file.size > MAX) { toast(`${file.name} is over 60 MB`); continue; }
    const id = store.uid();
    await store.putBlob(`file-${id}`, file);
    store.put('notes', { id, kind: 'file', name: file.name || 'File', mime: file.type || '', size: file.size, blobKey: `file-${id}`, createdAt: Date.now(),
      ...(where.day ? { day: where.day, section: 'calendar' } : where.owner ? { owner: where.owner, section: where.section || null } : { section: where.section }) });
    added++;
  }
  if (added) toast(added === 1 ? 'File added' : `${added} files added`);
}

async function blobOf(f) {
  let b = await store.getBlob(f.blobKey);
  if (!b && f.driveFileId) b = await fetchFile(f);
  return b;
}

// a small picker button
export function attachButton(where, { label = 'Add file' } = {}) {
  const input = h('input', { type: 'file', multiple: true, hidden: true, onchange: async (e) => { await addFiles([...e.target.files], where); e.target.value = ''; } });
  return h('label', { class: 'btn attach-btn' }, icon('clip', 16), label, input);
}

function tile(f) {
  const k = kindOf(f);
  const thumb = h('span', { class: `file-thumb k-${k}` }, LABEL[k]);
  if (k === 'image') blobOf(f).then((b) => { if (!b) return; const u = URL.createObjectURL(b); fill(thumb, h('img', { src: u, alt: '', onload: () => setTimeout(() => URL.revokeObjectURL(u), 1000) })); thumb.classList.add('has-img'); });
  return h('button', { class: 'file-tile', title: f.name, onclick: () => openFile(f) },
    thumb,
    h('span', { class: 'file-name' }, f.name),
    h('span', { class: 'file-meta' }, `${LABEL[k]} · ${size(f.size || 0)}`));
}

// a row of files plus an Add button; redraws itself when files change
export function filesStrip(where, { empty = 'Attach PDFs, photos, docs, anything.', title = 'Files' } = {}) {
  const grid = h('div', { class: 'file-grid' });
  const box = h('div', { class: 'files-box' },
    h('div', { class: 'files-head' }, h('h3', { class: 'block-h' }, title), attachButton(where)),
    grid);
  const draw = () => {
    const list = filesFor(where);
    fill(grid, list.length ? list.map(tile) : h('p', { class: 'files-empty' }, empty));
  };
  draw();
  // drop files from Files or Finder straight onto it
  box.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); box.classList.add('drop'); } });
  box.addEventListener('dragleave', () => box.classList.remove('drop'));
  box.addEventListener('drop', (e) => { e.preventDefault(); box.classList.remove('drop'); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files], where); });
  const off = store.on((ev) => { if (!box.isConnected) { off(); return; } if (ev.type === 'change' && ev.col === 'notes') draw(); });
  return box;
}

// a sheet with all files for a place
export function openFilesSheet(where, title) {
  sheet(title, filesStrip(where, { title: '' }), { wide: true, actions: [{ label: 'Done', kind: 'primary' }] });
}

export async function openFile(f) {
  const k = kindOf(f);
  const view = h('div', { class: 'file-view' }, h('p', { class: 'files-empty' }, 'Opening…'));
  let url = null;
  const s = sheet(f.name, view, {
    wide: true,
    onClose: () => { if (url) setTimeout(() => URL.revokeObjectURL(url), 2000); },
    actions: [
      { label: 'Delete', kind: 'danger', run: async () => {
        if (!(await confirmSheet('Delete this file?', 'It goes to Recently deleted in Settings.', 'Delete'))) return false;
        store.remove('notes', f.id);
      } },
      { label: 'Open in…', run: async () => { await shareFile(f); return false; } },
      { label: 'Done', kind: 'primary' },
    ],
  });
  const b = await blobOf(f);
  if (!b) { fill(view, h('p', { class: 'files-empty' }, 'This file is on your other device. Connect Google in Settings so it can sync here.')); return; }
  url = URL.createObjectURL(b);
  if (k === 'image') fill(view, h('img', { class: 'file-img', src: url, alt: f.name }));
  else if (k === 'pdf') fill(view, h('iframe', { class: 'file-pdf', src: url, title: f.name }));
  else if (k === 'audio') fill(view, h('audio', { controls: true, src: url }));
  else if (k === 'video') fill(view, h('video', { controls: true, src: url, class: 'file-img', playsinline: true }));
  else fill(view, h('div', { class: 'file-none' }, h('span', { class: `file-thumb big k-${k}` }, LABEL[k]), h('p', {}, `${size(f.size || 0)}. Tap Open in… to view it in another app.`)));
  view.append(h('a', { class: 'file-dl', href: url, download: f.name }, 'Save a copy'));
}

async function shareFile(f) {
  const b = await blobOf(f);
  if (!b) return;
  const file = new File([b], f.name, { type: f.mime || b.type || 'application/octet-stream' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: f.name }); return; }
  } catch (e) { if (e?.name === 'AbortError') return; }
  const u = URL.createObjectURL(b);
  const a = h('a', { href: u, download: f.name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 4000);
}

export const fileWhere = (f) => (f.day ? `${D.fmtFull(f.day)}` : f.owner ? 'attached' : '');
export function goToFile(f) {
  if (f.day) { localStorage.setItem('sp-cal-day', f.day); bus.navigate('calendar'); return; }
  const host = f.owner && store.get('notes', f.owner);
  if (host?.kind === 'project') { localStorage.setItem(`sp-proj-tab-${host.id}`, 'files'); localStorage.setItem('sp-proj-open', host.id); bus.navigate(host.section); return; }
  if (host?.kind === 'job') { localStorage.setItem('sp-job-open', host.id); bus.navigate(host.section); return; }
  if (f.section) bus.navigate(f.section);
}
