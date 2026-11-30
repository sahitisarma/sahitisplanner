// Keep a dated thing (a follow-up, an interview, a renewal reminder) on your Google Calendar.
// The event id is stored on the note under note.cal[key], so it can be moved or removed later.
import * as store from './store.js';
import * as D from './dates.js';
import { createEvent, updateEvent, deleteEvent, defaultCalendarId } from './events.js';

// want: { date: 'YYYY-MM-DD', time: 'HH:MM' | null, minutes, summary, description } or null to remove
export function syncCal(noteId, key, want) {
  const n = store.get('notes', noteId);
  if (!n) return;
  const cal = { ...(n.cal || {}) };
  const ev = cal[key] ? store.get('events', cal[key]) : null;
  try {
    if (!want || !want.date) {
      if (ev) deleteEvent(ev, 'one');
      if (cal[key]) { delete cal[key]; store.put('notes', { id: noteId, cal }, { quiet: true }); }
      return;
    }
    const allDay = !want.time;
    const end = allDay ? null : D.hhmm(new Date(D.fromKeyTime(want.date, want.time).getTime() + (want.minutes || 45) * 60000));
    const form = { summary: want.summary, description: want.description || '', allDay, startKey: want.date, endKey: want.date, startTime: want.time || null, endTime: end, calId: ev?.calId || defaultCalendarId() };
    if (ev) {
      const start = allDay ? want.date : D.fromKeyTime(want.date, want.time).toISOString();
      if (ev.start !== start || ev.summary !== want.summary) updateEvent(ev, form, 'one');
    } else {
      const rec = createEvent(form);
      cal[key] = rec.id;
      store.put('notes', { id: noteId, cal }, { quiet: true });
    }
  } catch (e) { console.warn('calendar sync', e); }
}

export function removeAllCal(n) {
  for (const id of Object.values(n?.cal || {})) { const ev = store.get('events', id); if (ev) { try { deleteEvent(ev, 'one'); } catch {} } }
}
