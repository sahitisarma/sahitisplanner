// Pulls fresh tahitis.lab stats from Apify and writes socials/data.json.
// Runs in GitHub Actions (see .github/workflows/socials-refresh.yml).
// Needs the APIFY_TOKEN repository secret. Keeps pillars and titles you already have.
import { readFile, writeFile } from 'node:fs/promises';

const TOKEN = process.env.APIFY_TOKEN;
const HANDLE = 'tahitis.lab';
const FILE = new URL('../socials/data.json', import.meta.url);
if (!TOKEN) { console.error('APIFY_TOKEN secret is missing.'); process.exit(1); }

async function run(actor, input) {
  const res = await fetch(`https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?timeout=240&maxTotalChargeUsd=0.25`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(`${actor} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

const old = JSON.parse(await readFile(FILE, 'utf8'));
const prev = new Map(old.posts.map((p) => [p.k, p]));
const localDate = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const num = (v, fallback) => (typeof v === 'number' && v >= 0 ? v : fallback ?? null);

function guessPillar(text) {
  const t = text.toLowerCase();
  if (/poster/.test(t)) return 'Posters';
  if (/calligraph|letter|font|type|gestalt|word/.test(t)) return 'Typography';
  if (/planner|coding|claude|clay|studio|setup/.test(t)) return 'Behind the scenes';
  if (/brand|logo/.test(t)) return 'Branding';
  return 'Illustration';
}
function split(caption) {
  const lines = String(caption || '').split('\n').map((s) => s.trim()).filter(Boolean);
  return { title: lines[0] || 'Untitled post', rest: lines.slice(1).join(' ') };
}

const [profile] = await run('apify~instagram-profile-scraper', { usernames: [HANDLE] });
const igPosts = await run('apify~instagram-post-scraper', { username: [HANDLE], resultsLimit: 30 });
const tt = await run('clockworks~tiktok-scraper', { profiles: [HANDLE], resultsPerPage: 60, shouldDownloadVideos: false, shouldDownloadCovers: false });

const posts = [];
for (const p of igPosts) {
  if (!p.shortCode) continue;
  const k = `ig-${p.shortCode}`, was = prev.get(k), { title, rest } = split(p.caption);
  posts.push({
    k, platform: 'Instagram',
    format: p.productType === 'clips' || p.type === 'Video' ? 'Reel' : p.type === 'Sidecar' ? 'Carousel' : 'Photo',
    date: was?.date || localDate(p.timestamp),
    title: was?.title || title, caption: was?.caption ?? rest,
    likes: num(p.likesCount, was?.likes ?? 0), comments: num(p.commentsCount, was?.comments ?? 0),
    views: num(p.videoPlayCount ?? p.videoViewCount, was?.views), saves: null, shares: null,
    url: `https://www.instagram.com/p/${p.shortCode}/`, pillar: was?.pillar || guessPillar(p.caption || ''),
  });
}
for (const v of tt) {
  if (!v.id) continue;
  const k = `tt-${v.id}`, was = prev.get(k), { title, rest } = split(v.text);
  posts.push({
    k, platform: 'TikTok', format: v.isSlideshow ? 'Photo mode' : 'Video',
    date: was?.date || localDate(v.createTimeISO),
    title: was?.title || (v.text ? title : 'TikTok video'), caption: was?.caption ?? rest,
    likes: num(v.diggCount, 0), comments: num(v.commentCount, 0), views: num(v.playCount, 0),
    saves: num(v.collectCount, 0), shares: num(v.shareCount, 0),
    url: v.webVideoUrl || `https://www.tiktok.com/@${HANDLE}/video/${v.id}`, pillar: was?.pillar || guessPillar(v.text || ''),
  });
}
// Keep posts the scrapers missed this time rather than dropping them.
for (const p of old.posts) if (!posts.some((x) => x.k === p.k)) posts.push(p);

const author = tt[0]?.authorMeta || {};
const data = {
  pulled: new Date().toISOString(),
  accounts: {
    Instagram: { ...old.accounts.Instagram, followers: num(profile?.followersCount, old.accounts.Instagram.followers), following: num(profile?.followsCount, old.accounts.Instagram.following), posts: num(profile?.postsCount, old.accounts.Instagram.posts) },
    TikTok: { ...old.accounts.TikTok, followers: num(author.fans, old.accounts.TikTok.followers), following: num(author.following, old.accounts.TikTok.following), likes: num(author.heart, old.accounts.TikTok.likes), posts: num(author.video, old.accounts.TikTok.posts) },
    Pinterest: old.accounts.Pinterest,
  },
  posts: posts.sort((a, b) => b.date.localeCompare(a.date)),
};
await writeFile(FILE, JSON.stringify(data, null, 1) + '\n');
console.log(`Saved ${posts.length} posts. IG ${data.accounts.Instagram.followers} followers, TikTok ${data.accounts.TikTok.followers}.`);
