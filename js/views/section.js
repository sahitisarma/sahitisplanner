// Routes a section to its view.
import { h } from '../ui.js';
import { renderCalendar } from './calendar.js';
import { renderList, renderToBuy } from './lists.js';
import { renderNotes } from './notes.js';
import { renderVoice } from './voice.js';
import { renderBoard } from './board.js';
import { renderContent } from './content.js';
import { renderJobs } from './jobs.js';
import { renderMoney } from './money.js';
import { renderProjects } from './projects.js';
import { renderClients } from './clients.js';

export function renderSection(host, sec, opts = {}) {
  if (!sec) { host.append(h('p', { class: 'empty' }, 'This section no longer exists.')); return; }
  switch (sec.type) {
    case 'calendar': return renderCalendar(host, opts);
    case 'tobuy': return renderToBuy(host, sec, opts);
    case 'notes': return renderNotes(host, sec, opts);
    case 'voice': return renderVoice(host, sec, opts);
    case 'board': return renderBoard(host, sec, opts);
    case 'content': return renderContent(host, sec, opts);
    case 'jobs': return renderJobs(host, sec, opts);
    case 'money': return renderMoney(host, sec, opts);
    case 'projects': return renderProjects(host, sec, opts);
    case 'clients': return renderClients(host, sec, opts);
    default: return renderList(host, sec, opts);
  }
}
