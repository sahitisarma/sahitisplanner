// Sahiti's Planner: log card purchases from bank alert emails.
// Runs in your own Google account every 15 minutes. It only reads emails that look
// like purchase alerts, sends the store and amount to your planner, then labels the
// email "planner-logged" so it is never sent twice.

const SERVER = 'https://sahitis-planner-auth.sahitisarma.workers.dev/spend';
const QUERY = 'newer_than:2d -label:planner-logged ' +
  '(subject:(purchase OR transaction OR charge OR spent OR "you made" OR "card was used" OR "new charge" OR "authorized") ' +
  'OR "a charge of" OR "you made a" OR "purchase of")';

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

// Run this once: it sets up the 15 minute timer and logs anything from the last 2 days.
function setup() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('logPurchases').timeBased().everyMinutes(15).create();
  logPurchases();
}
