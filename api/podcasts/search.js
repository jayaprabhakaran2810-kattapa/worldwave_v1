const crypto = require('node:crypto');

const searchCache = new Map();

function publicUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

function normalizePodcast(item, provider) {
  const feedUrl = publicUrl(item.feedUrl || item.originalUrl || item.rss || item.url);
  return {
    id: String(item.id || item.collectionId || feedUrl || `${item.title || item.collectionName}:${item.author || item.artistName}`),
    title: String(item.title || item.collectionName || item.title_original || '').trim(),
    author: String(item.author || item.artistName || item.publisher_original || '').trim(),
    description: String(item.description || item.description_original || '').trim().slice(0, 3000),
    feedUrl,
    image: provider === 'Apple Podcasts' ? '' : publicUrl(item.image || item.logo_url || item.artwork || ''),
    website: publicUrl(item.website || item.link || item.listennotes_url || item.collectionViewUrl),
    language: String(item.language || item.languageCodesISO2A?.[0] || '').trim(),
    country: String(item.country || '').trim(),
    categories: item.categories || (item.primaryGenreName ? [item.primaryGenreName] : []),
    subscribers: Number(item.subscribers) || 0,
    providers: [provider]
  };
}

function canonicalFeed(value) {
  if (!value) return '';
  const url = new URL(value);
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  url.hostname = url.hostname.toLowerCase();
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  return url.href;
}

function mergePodcasts(items) {
  const merged = new Map();
  for (const item of items) {
    if (!item.title) continue;
    const key = canonicalFeed(item.feedUrl) || `${item.title.toLowerCase()}|${item.author.toLowerCase()}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, item);
      continue;
    }
    for (const field of ['author', 'description', 'feedUrl', 'image', 'website', 'language', 'country']) {
      if (!existing[field] && item[field]) existing[field] = item[field];
    }
    existing.providers = [...new Set([...existing.providers, ...item.providers])];
    existing.categories = [...new Set([...(existing.categories || []), ...(item.categories || [])])];
    existing.subscribers = Math.max(existing.subscribers, item.subscribers);
  }
  return [...merged.values()];
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000), ...options });
  if (!response.ok) throw new Error(`Provider request failed (${response.status}).`);
  return response.json();
}

async function searchApple(query, country) {
  const url = new URL('https://itunes.apple.com/search');
  url.searchParams.set('term', query);
  url.searchParams.set('media', 'podcast');
  url.searchParams.set('entity', 'podcast');
  url.searchParams.set('limit', '40');
  if (/^[A-Za-z]{2}$/.test(country)) url.searchParams.set('country', country.toLowerCase());
  const data = await fetchJson(url);
  return (data.results || []).map(item => normalizePodcast(item, 'Apple Podcasts'));
}

async function searchGpodder(query) {
  const url = new URL('https://gpodder.net/search.json');
  url.searchParams.set('q', query);
  const data = await fetchJson(url);
  if (!Array.isArray(data)) throw new Error('gPodder returned an invalid response.');
  return data.map(item => normalizePodcast(item, 'gPodder'));
}

async function searchPodcastIndex(query, language) {
  const key = process.env.PODCAST_INDEX_API_KEY;
  const secret = process.env.PODCAST_INDEX_API_SECRET;
  if (!key || !secret) return null;
  const epoch = Math.floor(Date.now() / 1000);
  const signature = crypto.createHash('sha1').update(`${key}${secret}${epoch}`).digest('hex');
  const url = new URL('https://api.podcastindex.org/api/1.0/search/byterm');
  url.searchParams.set('q', query);
  url.searchParams.set('max', '40');
  if (/^[a-z]{2,3}$/i.test(language)) url.searchParams.set('lang', language.toLowerCase());
  const data = await fetchJson(url, {
    headers: {
      'User-Agent': 'Worldwave/1.0',
      'X-Auth-Date': String(epoch),
      'X-Auth-Key': key,
      'Authorization': signature
    }
  });
  return (data.feeds || []).map(item => normalizePodcast(item, 'Podcast Index'));
}

async function searchListenNotes(query) {
  const key = process.env.LISTEN_NOTES_API_KEY;
  if (!key) return null;
  const url = new URL('https://listen-api.listennotes.com/api/v2/search');
  url.searchParams.set('q', query);
  url.searchParams.set('type', 'podcast');
  url.searchParams.set('sort_by_date', '0');
  const data = await fetchJson(url, { headers: { 'X-ListenAPI-Key': key } });
  return (data.results || []).map(item => normalizePodcast(item, 'Listen Notes'));
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
  const country = typeof req.query.country === 'string' ? req.query.country.trim() : '';
  const language = typeof req.query.language === 'string' ? req.query.language.trim() : '';
  if (query.length < 2) return res.status(400).json({ error: 'Enter at least two characters to search podcasts.' });
  const cacheKey = `${query.toLowerCase()}|${country.toLowerCase()}|${language.toLowerCase()}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return res.status(200).json(cached.value);

  const providerTasks = [
    ['Apple Podcasts', searchApple(query, country)],
    ['gPodder', searchGpodder(query)],
    ['Podcast Index', searchPodcastIndex(query, language)],
    ['Listen Notes', searchListenNotes(query)]
  ];
  const settled = await Promise.allSettled(providerTasks.map(([, task]) => task));
  const providers = [];
  const allResults = [];
  let failures = 0;
  for (let index = 0; index < providerTasks.length; index++) {
    const [name] = providerTasks[index];
    const result = settled[index];
    if (result.status === 'rejected') {
      failures++;
      providers.push({ name, enabled: true, ok: false });
    } else if (result.value === null) {
      providers.push({ name, enabled: false, ok: null });
    } else {
      providers.push({ name, enabled: true, ok: true, count: result.value.length });
      allResults.push(...result.value);
    }
  }
  if (failures === providerTasks.length) return res.status(502).json({ error: 'Podcast search providers are temporarily unavailable.', providers });
  const value = { podcasts: mergePodcasts(allResults), providers };
  if (searchCache.size >= 100) searchCache.delete(searchCache.keys().next().value);
  searchCache.set(cacheKey, { value, expires: Date.now() + 5 * 60 * 1000 });
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  return res.status(200).json(value);
};
