// "Discover" data for the home page, pulled from free public APIs (no keys):
//   contests: Codeforces, LeetCode, CodeChef, AtCoder
//   news:     Hacker News (Algolia), DEV Community
//   jobs:     Remotive (remote software jobs; their terms ask for attribution and few requests)
// Each source is cached in memory. A failing source is skipped, and the last good data is served while it is down.
const axios = require('axios');

const http = axios.create({
  timeout: 9000,
  headers: { 'User-Agent': 'WiseCode/1.0 (coding practice platform; contest/news aggregator)', Accept: 'application/json' },
});

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// ---------- cache ----------

const cache = new Map(); // key -> { value, fetchedAt, pending }

// Returns fresh data, or the last good copy if the refresh fails. Concurrent callers share one request.
const cached = async (key, ttl, load) => {
  const entry = cache.get(key) || {};
  if (entry.value && Date.now() - entry.fetchedAt < ttl) return entry.value;
  if (entry.pending) return entry.pending;
  entry.pending = load()
    .then((value) => {
      cache.set(key, { value, fetchedAt: Date.now() });
      return value;
    })
    .catch((err) => {
      cache.set(key, { ...entry, pending: null });
      if (entry.value) return entry.value;
      throw err;
    });
  cache.set(key, entry);
  return entry.pending;
};

// Runs every source; failures become { ok: false } instead of failing the whole response.
const gather = async (sources) => {
  const settled = await Promise.allSettled(sources.map((s) => s.load()));
  const items = [];
  const status = sources.map((s, i) => {
    const r = settled[i];
    if (r.status === 'fulfilled') {
      items.push(...r.value);
      return { source: s.name, ok: true, count: r.value.length };
    }
    console.warn(`Discover: ${s.name} failed: ${r.reason?.message}`);
    return { source: s.name, ok: false, count: 0 };
  });
  return { items, sources: status };
};

const iso = (ms) => new Date(ms).toISOString();
const clean = (s, max = 300) =>
  String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

// ---------- contests ----------

const contest = ({ platform, id, name, url, start, durationSeconds }) => ({
  id: `${platform}:${id}`,
  platform,
  name: clean(name, 160),
  url,
  startTime: iso(start),
  endTime: iso(start + durationSeconds * 1000),
  durationSeconds,
});

const codeforces = async () => {
  const { data } = await http.get('https://codeforces.com/api/contest.list', { params: { gym: false } });
  if (data?.status !== 'OK') throw new Error('Codeforces API error');
  return data.result
    .filter((c) => c.phase === 'BEFORE' || c.phase === 'CODING')
    .map((c) =>
      contest({
        platform: 'Codeforces',
        id: c.id,
        name: c.name,
        url: `https://codeforces.com/contests/${c.id}`,
        start: c.startTimeSeconds * 1000,
        durationSeconds: c.durationSeconds,
      })
    );
};

const leetcode = async () => {
  const { data } = await http.post(
    'https://leetcode.com/graphql',
    { query: '{ upcomingContests { title titleSlug startTime duration } }' },
    { headers: { 'Content-Type': 'application/json', Referer: 'https://leetcode.com/contest/' } }
  );
  return (data?.data?.upcomingContests || []).map((c) =>
    contest({
      platform: 'LeetCode',
      id: c.titleSlug,
      name: c.title,
      url: `https://leetcode.com/contest/${c.titleSlug}`,
      start: c.startTime * 1000,
      durationSeconds: c.duration,
    })
  );
};

const codechef = async () => {
  const { data } = await http.get('https://www.codechef.com/api/list/contests/all', {
    params: { sort_by: 'START', sorting_order: 'asc', offset: 0, mode: 'all' },
  });
  if (data?.status !== 'success') throw new Error('CodeChef API error');
  return [...(data.present_contests || []), ...(data.future_contests || [])].map((c) => {
    const start = Date.parse(c.contest_start_date_iso);
    const end = Date.parse(c.contest_end_date_iso);
    return contest({
      platform: 'CodeChef',
      id: c.contest_code,
      name: c.contest_name,
      url: `https://www.codechef.com/${c.contest_code}`,
      start,
      durationSeconds: Number.isFinite(end) ? Math.round((end - start) / 1000) : Number(c.contest_duration) * 60,
    });
  });
};

const atcoder = async () => {
  const { data } = await http.get('https://kenkoooo.com/atcoder/resources/contests.json', { timeout: 15000 });
  const now = Date.now() / 1000;
  return data
    .filter((c) => c.start_epoch_second + c.duration_second > now && c.duration_second < 30 * 24 * 3600)
    .map((c) =>
      contest({
        platform: 'AtCoder',
        id: c.id,
        name: c.title,
        url: `https://atcoder.jp/contests/${c.id}`,
        start: c.start_epoch_second * 1000,
        durationSeconds: c.duration_second,
      })
    );
};

const CONTEST_SOURCES = [
  { name: 'Codeforces', load: () => cached('cf', 30 * 60 * 1000, codeforces) },
  { name: 'LeetCode', load: () => cached('lc', 60 * 60 * 1000, leetcode) },
  { name: 'CodeChef', load: () => cached('cc', 60 * 60 * 1000, codechef) },
  { name: 'AtCoder', load: () => cached('ac', 2 * HOUR, atcoder) },
];

// Live contests first, then upcoming within the next 30 days, soonest first.
// Very long "contests" (practice marathons, weeks-long events) are dropped.
const getContests = async () => {
  const { items, sources } = await gather(CONTEST_SOURCES);
  const now = Date.now();
  const contests = items
    .filter((c) => Date.parse(c.endTime) > now && Date.parse(c.startTime) < now + 30 * DAY && c.durationSeconds <= 14 * 24 * 3600)
    .map((c) => ({ ...c, status: Date.parse(c.startTime) <= now ? 'live' : 'upcoming' }))
    .sort((a, b) => (a.status === b.status ? Date.parse(a.startTime) - Date.parse(b.startTime) : a.status === 'live' ? -1 : 1));
  return { updatedAt: iso(now), sources, contests };
};

// ---------- news ----------

const hackerNews = async () => {
  const { data } = await http.get('https://hn.algolia.com/api/v1/search', { params: { tags: 'front_page', hitsPerPage: 30 } });
  return data.hits
    .filter((h) => h.title)
    .map((h) => ({
      id: `hn:${h.objectID}`,
      source: 'Hacker News',
      title: clean(h.title, 200),
      url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      discussionUrl: `https://news.ycombinator.com/item?id=${h.objectID}`,
      author: h.author,
      points: h.points || 0,
      comments: h.num_comments || 0,
      publishedAt: h.created_at,
      tags: [],
    }));
};

const devTo = async () => {
  const { data } = await http.get('https://dev.to/api/articles', { params: { top: 3, per_page: 30 } });
  return data.map((a) => ({
    id: `devto:${a.id}`,
    source: 'DEV',
    title: clean(a.title, 200),
    url: a.url,
    discussionUrl: a.url,
    author: a.user?.name || a.user?.username,
    points: a.public_reactions_count || 0,
    comments: a.comments_count || 0,
    publishedAt: a.published_at,
    tags: (a.tag_list || []).slice(0, 3),
    description: clean(a.description, 220),
    cover: a.cover_image || a.social_image || null,
    readingMinutes: a.reading_time_minutes || null,
  }));
};

const NEWS_SOURCES = [
  { name: 'Hacker News', load: () => cached('hn', 20 * 60 * 1000, hackerNews) },
  { name: 'DEV', load: () => cached('devto', 30 * 60 * 1000, devTo) },
];

const getNews = async () => {
  const { items, sources } = await gather(NEWS_SOURCES);
  return {
    updatedAt: iso(Date.now()),
    sources,
    news: items.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)),
  };
};

// ---------- jobs ----------

const remotive = async () => {
  const { data } = await http.get('https://remotive.com/api/remote-jobs', { params: { category: 'software-dev', limit: 40 }, timeout: 15000 });
  return (data.jobs || []).slice(0, 40).map((j) => ({
    id: `remotive:${j.id}`,
    source: 'Remotive',
    title: clean(j.title, 160),
    company: clean(j.company_name, 80),
    companyLogo: j.company_logo || null,
    location: clean(j.candidate_required_location, 80) || 'Remote',
    type: clean(j.job_type, 40).replace(/_/g, ' '),
    salary: clean(j.salary, 60) || null,
    tags: (j.tags || []).slice(0, 4),
    url: j.url,
    publishedAt: j.publication_date ? new Date(j.publication_date).toISOString() : null,
  }));
};

// Remotive asks clients to fetch at most a few times a day, hence the 6-hour cache.
const JOB_SOURCES = [{ name: 'Remotive', load: () => cached('remotive', 6 * HOUR, remotive) }];

const getJobs = async () => {
  const { items, sources } = await gather(JOB_SOURCES);
  return {
    updatedAt: iso(Date.now()),
    sources,
    attribution: { label: 'Jobs via Remotive', url: 'https://remotive.com' },
    jobs: items.sort((a, b) => Date.parse(b.publishedAt || 0) - Date.parse(a.publishedAt || 0)),
  };
};

module.exports = { getContests, getNews, getJobs };
