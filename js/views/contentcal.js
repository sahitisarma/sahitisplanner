// Keeps a post's day on your Google Calendar (an all-day "Post" event).
import * as store from '../store.js';
import * as D from '../dates.js';
import { createEvent, updateEvent, deleteEvent, defaultCalendarId } from '../events.js';

const summaryOf = (n) => `Post: ${n.title || (n.platform ? `${n.platform} post` : 'content')}`;

export function syncPostEvent(id) {
  const n = store.get('notes', id);
  if (!n || n.kind !== 'idea') return;
  const ev = n.eventId ? store.get('events', n.eventId) : null;
  try {
    if (!n.date || n.deleted) {
      if (ev) deleteEvent(ev, 'one');
      if (n.eventId) store.put('notes', { id, eventId: null }, { quiet: true });
      return;
    }
    const form = { summary: summaryOf(n), description: [n.platform, n.pillar, n.stage].filter(Boolean).join(' · '), allDay: true, startKey: n.date, endKey: n.date, calId: ev?.calId || defaultCalendarId() };
    if (ev) {
      if (ev.start !== n.date || ev.summary !== form.summary) updateEvent(ev, form, 'one');
    } else {
      const rec = createEvent(form);
      store.put('notes', { id, eventId: rec.id }, { quiet: true });
    }
  } catch (e) { console.warn('post calendar sync', e); }
}

export function removePostEvent(n) {
  const ev = n?.eventId ? store.get('events', n.eventId) : null;
  if (ev) { try { deleteEvent(ev, 'one'); } catch {} }
}
