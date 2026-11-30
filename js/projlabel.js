// A project's name: typed if it has one, otherwise a small picture of the handwritten name.
import * as store from './store.js';
import { inkPreview } from './ink.js';
export function projLabel(p, { w = 160, maxH = 30, fallback = 'Untitled project' } = {}) {
  if (p.name) return p.name;
  const t = store.get('ink', `proj:${p.id}:title`);
  const c = t?.strokes?.length ? inkPreview(t.strokes, w, { maxH, maxScale: 0.3 }) : null;
  if (c) c.classList.add('proj-label-ink');
  return c || fallback;
}
