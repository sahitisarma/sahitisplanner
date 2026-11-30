// Checklist line spacing. Lines went from wide ruled (70) to college ruled (50).
// Older pages are moved once so each written line still sits on its own line.
export const ROW = 50;
export const TOP = 12;
const OLD_ROW = 70;
const K = 0.78; // handwriting shrinks a little to fit the closer lines
const MARGIN = 68;
export const isChecklistInk = (id) => /^list:/.test(id) || (/^day:\d{4}-\d\d-\d\d:/.test(id) && !/:(schedule|notes)$/.test(id));
const r1 = (v) => Math.round(v * 10) / 10;
export function migrateRows(rec) {
  if (!rec || rec.rowv === 2 || !isChecklistInk(rec.id)) return null;
  const strokes = (rec.strokes || []).map((s) => {
    const p = s.pts || [];
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < p.length; i += 3) { if (p[i] < y0) y0 = p[i]; if (p[i] > y1) y1 = p[i]; }
    if (!isFinite(y0)) return s;
    const r = Math.max(0, Math.floor(((y0 + y1) / 2 - TOP) / OLD_ROW));
    const oc = TOP + r * OLD_ROW + OLD_ROW / 2, nc = TOP + r * ROW + ROW / 2;
    const pts = p.slice();
    for (let i = 0; i + 1 < pts.length; i += 3) {
      if (pts[i] > MARGIN) pts[i] = r1(MARGIN + (pts[i] - MARGIN) * K);
      pts[i + 1] = r1(nc + (pts[i + 1] - oc) * K);
    }
    return { ...s, pts, ...(s.w ? { w: r1(s.w * (s.tool === 'hl' ? K : 1)) } : {}) };
  });
  return { ...rec, strokes, rowv: 2, ...(rec.h ? { h: Math.round(rec.h * ROW / OLD_ROW) } : {}) };
}
