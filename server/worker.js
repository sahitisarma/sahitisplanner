// Sahiti's Planner: always-connected Google helper (Cloudflare Worker, free plan).
//
// Why this exists: browsers only get Google access for about an hour at a time.
// This tiny server keeps a long-lived Google "refresh token" safely on the server
// and hands the planner a fresh access token whenever it asks. Result: Google
// Calendar and Tasks stay connected, no reconnecting.
//
// Needs (set in the Cloudflare dashboard):
//   KV namespace binding:  SP_KV
//   Variables / secrets:   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET,
//                          APP_ORIGIN (e.g. https://sahitisarma.github.io)

const SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/drive.appdata',
  'openid', 'email',
].join(' ');

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = (env.APP_ORIGIN || '').replace(/\/$/, '');
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors } });

    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

    // 1) Start sign-in: send the browser to Google, asking for offline access.
    if (url.pathname === '/auth/start') {
      const ret = url.searchParams.get('return') || '';
      if (!origin || !ret.startsWith(`${origin}/`)) return new Response('This server only works with the planner it was set up for.', { status: 400 });
      const state = randomHex(16);
      await env.SP_KV.put(`state:${state}`, ret, { expirationTtl: 600 });
      const p = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        redirect_uri: `${url.origin}/auth/callback`,
        response_type: 'code',
        scope: SCOPES,
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true',
        state,
      });
      return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${p}`, 302);
    }

    // 2) Google sends the browser back here with a one-time code.
    if (url.pathname === '/auth/callback') {
      const state = url.searchParams.get('state') || '';
      const ret = await env.SP_KV.get(`state:${state}`);
      if (!ret) return new Response('Sign-in expired. Go back to the planner and try again.', { status: 400 });
      await env.SP_KV.delete(`state:${state}`);
      const back = (hash) => Response.redirect(`${ret}#${hash}`, 302);
      if (url.searchParams.get('error')) return back(`sp_error=${encodeURIComponent(url.searchParams.get('error'))}`);
      const tok = await googleToken(env, {
        code: url.searchParams.get('code'),
        redirect_uri: `${url.origin}/auth/callback`,
        grant_type: 'authorization_code',
      });
      if (!tok.refresh_token) return back('sp_error=no_refresh_token');
      const session = randomHex(32);
      await env.SP_KV.put(`s:${await sha256(session)}`, JSON.stringify({ rt: tok.refresh_token, at: Date.now() }));
      await env.SP_KV.put('owner', JSON.stringify({ rt: tok.refresh_token })); // Alexa adds to this account
      return back(`sp_session=${session}&access_token=${encodeURIComponent(tok.access_token)}&expires_in=${tok.expires_in || 3600}`);
    }

    // Alexa: "Alexa, tell my planner to add vacuuming my room to chores"
    if (url.pathname === '/alexa' && req.method === 'POST') return alexa(req, env);
    // Purchases from bank alert emails (Google Apps Script) and texts (iPhone Shortcut)
    if (url.pathname === '/spend' && req.method === 'POST') return spend(req, env);

    // Everything below is called by the planner page only.
    if (req.method !== 'POST') return new Response('Not found', { status: 404 });
    if (req.headers.get('Origin') !== origin) return json({ error: 'origin' }, 403);
    let body = {};
    try { body = await req.json(); } catch {}
    const key = body.session ? `s:${await sha256(String(body.session))}` : null;
    const rec = key ? JSON.parse((await env.SP_KV.get(key)) || 'null') : null;
    if (!rec) return json({ error: 'signed_out' }, 401);

    // Voice note transcripts (needs the Workers AI binding named AI).
    if (url.pathname === '/transcribe') {
      if (!env.AI) return json({ error: 'no_ai' }, 501);
      if (!body.audio || body.audio.length > 25_000_000) return json({ error: 'bad_audio' }, 400);
      try {
        const out = await env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: body.audio });
        return json({ text: (out.text || '').trim() });
      } catch (e) { return json({ error: 'ai_error' }, 502); }
    }

    // Read handwriting from a picture of your list (needs the Workers AI binding named AI).
    if (url.pathname === '/read') {
      if (!env.AI) return json({ error: 'no_ai' }, 501);
      const n = Math.max(1, Math.min(60, Number(body.lines) || 1));
      if (!body.image || body.image.length > 8_000_000) return json({ error: 'bad_image' }, 400);
      const hints = Array.isArray(body.hints) ? body.hints.slice(0, n).map((x) => String(x).slice(0, 200)) : [];
      const prompt = [
        `You are reading Sahiti's handwriting from her ${body.kind || 'to-do list'}.`,
        `The image has ${n} white strip${n > 1 ? 's' : ''}, top to bottom. Each strip is one line of handwriting.`,
        hints.length ? `A basic handwriting reader guessed these lines (often wrong, use them only as clues): ${JSON.stringify(hints)}` : '',
        'Read each strip carefully, letter by letter. Lists are short everyday phrases, like groceries, errands, chores, names and places.',
        'Keep her words and spelling of names. Do not add or drop lines. If a strip is unreadable, give your best guess.',
        `Reply with only a JSON array of exactly ${n} strings, in order.`,
      ].filter(Boolean).join('\n');
      const messages = [{ role: 'user', content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${body.image}` } },
      ] }];
      const models = ['@cf/mistralai/mistral-small-3.1-24b-instruct', '@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/google/gemma-3-12b-it'];
      for (const model of models) {
        try {
          const out = await env.AI.run(model, { messages, max_tokens: 1000, temperature: 0 });
          const text = String(out.response ?? out.result?.response ?? out.choices?.[0]?.message?.content ?? '');
          const m = text.match(/\[[\s\S]*\]/);
          const lines = m ? JSON.parse(m[0]).map((x) => String(x).trim()) : [];
          console.log('read', model, n, lines.length);
          if (lines.length === n) return json({ lines, model });
        } catch (e) { console.log('read failed', model, String(e).slice(0, 200)); }
      }
      return json({ error: 'ai_error' }, 502);
    }

    // The private key the email script and iPhone shortcut use to log purchases.
    if (url.pathname === '/spend-key') {
      let k = await env.SP_KV.get('spendkey');
      if (!k || body.reset) { k = randomHex(24); await env.SP_KV.put('spendkey', k); }
      return json({ key: k });
    }

    // 3) Fresh access token, any time.
    if (url.pathname === '/token') {
      const tok = await googleToken(env, { refresh_token: rec.rt, grant_type: 'refresh_token' });
      if (tok.error === 'invalid_grant') { await env.SP_KV.delete(key); return json({ error: 'signed_out' }, 401); }
      if (!tok.access_token) return json({ error: tok.error || 'google_error' }, 502);
      const owner = JSON.parse((await env.SP_KV.get('owner')) || 'null');
      if (!owner || owner.rt !== rec.rt) await env.SP_KV.put('owner', JSON.stringify({ rt: rec.rt }));
      return json({ access_token: tok.access_token, expires_in: tok.expires_in || 3600 });
    }

    // 4) Disconnect.
    if (url.pathname === '/revoke') {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(rec.rt)}`, { method: 'POST' }).catch(() => {});
      await env.SP_KV.delete(key);
      return json({ ok: true });
    }
    return json({ error: 'not_found' }, 404);
  },
};

async function googleToken(env, params) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }),
  });
  return res.json();
}
function randomHex(bytes) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- Alexa ----------
// Each spoken item is saved as a tiny file in the planner's private Drive folder.
// The planner picks these up on its next sync, puts them in the right list and deletes the file.
async function alexa(req, env) {
  const say = (text, end = true) => new Response(JSON.stringify({
    version: '1.0',
    response: { outputSpeech: { type: 'PlainText', text }, shouldEndSession: end, ...(end ? {} : { reprompt: { outputSpeech: { type: 'PlainText', text: 'What should I add?' } } }) },
  }), { headers: { 'Content-Type': 'application/json' } });
  let body;
  try { body = await req.json(); } catch { return new Response('bad request', { status: 400 }); }
  const appId = body?.session?.application?.applicationId || body?.context?.System?.application?.applicationId;
  if (!env.ALEXA_SKILL_ID || appId !== env.ALEXA_SKILL_ID) return new Response('not your skill', { status: 403 });
  const ts = Date.parse(body?.request?.timestamp || '');
  if (!ts || Math.abs(Date.now() - ts) > 150000) return new Response('old request', { status: 400 });
  const r = body.request;
  if (r.type === 'LaunchRequest') return say('Your planner is open. What should I add?', false);
  if (r.type === 'SessionEndedRequest') return say('');
  if (r.type !== 'IntentRequest') return say('Sorry, I didn’t get that.');
  const name = r.intent?.name;
  if (name === 'AMAZON.StopIntent' || name === 'AMAZON.CancelIntent') return say('Okay.');
  if (name === 'AMAZON.HelpIntent' || name === 'AMAZON.FallbackIntent') return say('Say something like, add vacuuming my room to chores.', false);
  if (name !== 'AddItemIntent') return say('Sorry, I can only add things to your lists.');
  const item = String(r.intent.slots?.item?.value || '').trim();
  const list = String(r.intent.slots?.list?.value || '').trim();
  if (!item) return say('What should I add?', false);
  const owner = JSON.parse((await env.SP_KV.get('owner')) || 'null');
  if (!owner) return say('Open your planner on your iPad and connect Google first.');
  const tok = await googleToken(env, { refresh_token: owner.rt, grant_type: 'refresh_token' });
  if (!tok.access_token) return say('I couldn’t reach your planner. Reconnect Google in the planner settings.');
  const ok = await writeInbox(tok.access_token, 'inbox', { text: item, list, at: Date.now(), from: 'alexa' });
  if (!ok) return say('Something went wrong saving that. Try again in a minute.');
  return say(`Added ${item}${list ? ` to ${list}` : ' to your to-dos'}.`);
}

// Saves a small JSON file in the planner's private Drive folder for the planner to pick up.
async function writeInbox(accessToken, prefix, data) {
  const fileName = `${prefix}-${Date.now()}-${randomHex(4)}.json`;
  const boundary = `sp${randomHex(6)}`;
  const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: fileName, parents: ['appDataFolder'] })}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(data)}\r\n--${boundary}--`;
  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
    method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart,
  });
  return res.ok;
}

// ---------- purchases from alerts ----------
const NOT_A_PURCHASE = /(payment (?:received|posted|thank)|thank you for your payment|autopay|deposit|direct dep|refund|credit (?:posted|issued)|statement (?:is )?(?:ready|available)|balance|transfer(?:red)? (?:to|from) (?:savings|checking)|declined|verification code|one-time code)/i;

const BANKS = /\b(discover|capital ?one|chase|american express|amex|citi(?:bank)?|bank of america|wells fargo|u\.?s\.? bank|apple card|synchrony|barclays|ally|navy federal|schwab|td bank|pnc|marcus|bilt|venture ?x|quicksilver|savor|sapphire|freedom)\b/i;
const ALERT = /(ending in|card ending|account ending|ending \d{4}|\bx{2,}\d{4}|\*\d{4}|transaction|was (?:charged|used|made)|purchase (?:of|at|was|in the amount)|you (?:made|spent)|charged|authorization|spent \$)/i;
const PROMO = /(\d+\s?% off|bonus|special offer|earn \$|get rewarded|sale\b|shop now|free shipping|coupon|promo code|deals?\b|gift with|limited[- ]time|ends (?:soon|tonight|tomorrow)|new arrivals|sitewide|black friday|cyber monday)/i;
const cardName = (s) => { const m = s.match(BANKS); return m ? m[1].replace(/\b\w/g, (c) => c.toUpperCase()).replace(/^Amex$/i, 'Amex') : ''; };

function parseSpend(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  const top = s.slice(0, 600);
  if (!s || NOT_A_PURCHASE.test(s.slice(0, 300))) return null; // only the top: email footers mention payments and balances
  if (!ALERT.test(top) || PROMO.test(s.slice(0, 200))) return null; // store promos are not purchases
  const m = s.match(/\$\s?([\d,]+(?:\.\d{2})?)/);
  if (!m) return null;
  const amount = Number(m[1].replace(/,/g, ''));
  if (!amount || amount > 50000) return null;
  const stop = '(?=\\s+(?:on|using|with your|was|has|for|in the amount|exceeds|at \\d)\\b|[.,;!]|\\s+-\\s|$)';
  const after = s.slice(m.index + m[0].length);
  const before = s.slice(Math.max(0, m.index - 160), m.index);
  let mm = after.match(new RegExp(`^\\s*(?:USD\\s*)?(?:was\\s+)?(?:made\\s+|charged\\s+|spent\\s+|purchase\\s+)?(?:at|with|to)\\s+(.{2,48}?)${stop}`, 'i'))
        // Discover/Capital One: "on Nov. 29, 2026, at ShopRite Supermarkets, a pending authorization or purchase in the amount of $9.27"
        || before.match(/\bat ([^,;.]{2,48}), (?:a |an )?(?:pending authorization|purchase|transaction|charge)/i)
        || s.match(new RegExp(`(?:purchase|transaction|charge|payment) (?:at|with|to) (.{2,48}?)${stop}`, 'i'))
        || s.match(new RegExp(`\\b(?:at|with) ([A-Z0-9][^.,;]{1,46}?)${stop}`));
  let merchant = mm ? mm[1].replace(/\*+/g, ' ').replace(/\s{2,}/g, ' ').trim() : '';
  if (/^(?:your|the|a|an|this|least|any|our)\b/i.test(merchant) || BANKS.test(merchant)) merchant = '';
  return { amount, merchant, card: cardName(top) };
}

async function aiSpend(env, raw) {
  if (!env.AI) return null;
  const prompt = `Is this message about a card purchase the person made? Reply with only JSON like {"purchase":true,"amount":12.5,"merchant":"Trader Joe's"} or {"purchase":false}.\nMessage: ${String(raw).slice(0, 1500)}`;
  try {
    const out = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', { messages: [{ role: 'user', content: prompt }], max_tokens: 120, temperature: 0 });
    const m = String(out.response || '').match(/\{[\s\S]*\}/);
    const j = m ? JSON.parse(m[0]) : null;
    if (!j?.purchase || !Number(j.amount)) return null;
    return { amount: Number(j.amount), merchant: String(j.merchant || '').trim() };
  } catch { return null; }
}

const etDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

async function spend(req, env) {
  const out = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  let body = {};
  try { body = await req.json(); } catch { return out({ error: 'bad_request' }, 400); }
  const key = req.headers.get('X-Planner-Key') || body.key || '';
  const want = await env.SP_KV.get('spendkey');
  if (!want || key !== want) return out({ error: 'wrong_key' }, 403);
  const raw = body.text || '';
  let found = body.amount ? { amount: Number(String(body.amount).replace(/[^\d.]/g, '')), merchant: String(body.merchant || '').trim() } : parseSpend(raw);
  const looksLikeAlert = raw && ALERT.test(String(raw).replace(/\s+/g, ' ').slice(0, 600)) && !PROMO.test(String(raw).slice(0, 200)) && !NOT_A_PURCHASE.test(String(raw).slice(0, 300));
  if ((!found || !found.merchant) && looksLikeAlert) { const ai = await aiSpend(env, raw); if (ai) found = { ...ai, card: found?.card || cardName(String(raw).slice(0, 600)) }; }
  if (!found || !found.amount) return out({ ok: true, skipped: 'not_a_purchase' });
  const when = body.date ? new Date(body.date) : new Date();
  const date = etDate(isNaN(when) ? new Date() : when);
  const merchant = found.merchant || 'Purchase';
  // the same purchase can arrive by email and by text: keep one
  const dkey = `sp:${date}:${found.amount.toFixed(2)}:${merchant.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)}`;
  if (await env.SP_KV.get(dkey)) return out({ ok: true, skipped: 'duplicate' });
  const owner = JSON.parse((await env.SP_KV.get('owner')) || 'null');
  if (!owner) return out({ error: 'planner_not_connected' }, 409);
  const tok = await googleToken(env, { refresh_token: owner.rt, grant_type: 'refresh_token' });
  if (!tok.access_token) return out({ error: 'google' }, 502);
  const ok = await writeInbox(tok.access_token, 'spend', { merchant, amount: found.amount, date, card: String(body.card || found.card || '').slice(0, 40), source: String(body.source || '').slice(0, 20), at: Date.now() });
  if (!ok) return out({ error: 'drive' }, 502);
  await env.SP_KV.put(dkey, '1', { expirationTtl: 3 * 86400 });
  return out({ ok: true, merchant, amount: found.amount, date });
}
