// Sahiti's Planner: log card purchases from bank alert emails.
// Runs in your own Google account every 15 minutes. It only reads emails that look
// like purchase alerts, sends the store and amount to your planner, then labels the
// email "planner-logged" so it is never sent twice.

const SERVER = 'https://sahitis-planner-auth.sahitisarma.workers.dev/spend';
// Only card alert emails from banks, never store promos.
const BANK_SENDERS = 'capitalone.com OR discover.com OR chase.com OR americanexpress.com OR aexp.com OR welcome.aexp.com OR citi.com OR bankofamerica.com OR ealerts.bankofamerica.com OR wellsfargo.com OR usbank.com OR synchronybank.com OR barclaysus.com OR ally.com OR navyfederal.org OR schwab.com OR tdbank.com OR pnc.com OR bilt.com OR applecard.apple';
const QUERY = 'newer_than:2d -label:planner-logged -category:promotions -category:social ' +
  '(from:(' + BANK_SENDERS + ') OR subject:("transaction was charged" OR "purchase was charged" OR "you made a purchase" OR "card was used" OR "transaction alert" OR "purchase alert" OR "large purchase"))';

function logPurchases() {
  const key = PropertiesService.getScriptProperties().getProperty('PLANNER_KEY');
  if (!key) throw new Error('Add PLANNER_KEY under Project Settings, Script properties.');
  const label = GmailApp.getUserLabelByName('planner-logged') || GmailApp.createLabel('planner-logged');
  const since = Date.now() - 2 * 86400000;
  for (const thread of GmailApp.search(QUERY, 0, 30)) {
    for (const msg of thread.getMessages()) {
      if (msg.getDate().getTime() < since) continue;
      const text = (msg.getSubject() + '. ' + msg.getPlainBody()).slice(0, 2000);
      UrlFetchApp.fetch(SERVER, {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'X-Planner-Key': key },
        payload: JSON.stringify({ text, date: msg.getDate().toISOString(), source: 'email' }),
      });
    }
    thread.addLabel(label);
  }
}

// One-time clean up: the first version labeled store promo emails by mistake.
function resetLabels() {
  const old = GmailApp.getUserLabelByName('planner-logged');
  if (!old) return;
  let threads;
  while ((threads = old.getThreads(0, 100)).length) old.removeFromThreads(threads);
  old.deleteLabel();
}

// Run this once: it sets up the 15 minute timer and logs anything from the last 2 days.
function setup() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('logPurchases').timeBased().everyMinutes(15).create();
  logPurchases();
}
