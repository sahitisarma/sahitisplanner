// Drag a card onto a drop zone. Mouse and Pencil drag right away;
// a finger presses and holds first, so a normal swipe still scrolls.
export function dragTo(el, { targets, onDrop, onTap, hold = 280 }) {
  let timer = null, drag = null, start = null, moved = false;
  const zones = () => [...document.querySelectorAll(targets)];
  const zoneAt = (x, y) => zones().find((c) => { const r = c.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
  const begin = (e) => {
    const r = el.getBoundingClientRect();
    const ghost = el.cloneNode(true);
    ghost.classList.add('drag-ghost');
    Object.assign(ghost.style, { width: `${r.width}px`, left: `${r.left}px`, top: `${r.top}px` });
    document.body.append(ghost);
    el.classList.add('dragging');
    drag = { ghost, dx: e.clientX - r.left, dy: e.clientY - r.top };
    navigator.vibrate?.(10);
  };
  const move = (e) => {
    if (!drag) return;
    drag.ghost.style.left = `${e.clientX - drag.dx}px`; drag.ghost.style.top = `${e.clientY - drag.dy}px`;
    const z = zoneAt(e.clientX, e.clientY);
    zones().forEach((x) => x.classList.toggle('drop', x === z));
  };
  const end = (e) => {
    clearTimeout(timer);
    if (!drag) return;
    const z = zoneAt(e.clientX, e.clientY);
    drag.ghost.remove(); el.classList.remove('dragging'); zones().forEach((x) => x.classList.remove('drop'));
    drag = null;
    if (z) onDrop(z);
    setTimeout(() => { moved = false; }, 50);
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('[data-nodrag]')) return;
    e.stopPropagation();
    start = { x: e.clientX, y: e.clientY, type: e.pointerType }; moved = false;
    if (e.pointerType !== 'touch') { try { el.setPointerCapture(e.pointerId); } catch {} }
    if (e.pointerType === 'touch') timer = setTimeout(() => { moved = true; begin(e); try { el.setPointerCapture(e.pointerId); } catch {} }, hold);
  });
  el.addEventListener('pointermove', (e) => {
    if (!start) return;
    const far = Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8;
    if (!drag && far) {
      if (start.type === 'touch') { clearTimeout(timer); start = null; return; }
      moved = true; begin(e); try { el.setPointerCapture(e.pointerId); } catch {}
    }
    move(e);
  });
  el.addEventListener('pointerup', (e) => { if (!start) return; const was = !!drag; end(e); start = null; if (!was && !moved) onTap?.(e); });
  el.addEventListener('pointercancel', (e) => { end(e); start = null; });
  el.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
  el.addEventListener('click', (e) => e.preventDefault());
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
