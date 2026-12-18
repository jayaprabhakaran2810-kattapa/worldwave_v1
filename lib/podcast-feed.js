const dns = require('node:dns/promises');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const ipaddr = require('ipaddr.js');
const { XMLParser, XMLValidator } = require('fast-xml-parser');

const MAX_FEED_BYTES = 3 * 1024 * 1024;
const MAX_EPISODES = 100;
const cache = new Map();
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true
});

function isPublicAddress(address) {
  try {
    return ipaddr.parse(address).range() === 'unicast';
  } catch {
    return false;
  }
}

function allowedUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid public feed URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Only public HTTP(S) feed URLs are allowed.');
  }
  if (url.port && !['80', '443'].includes(url.port)) {
    throw new Error('Feed URL uses an unsupported port.');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    throw new Error('Private feed hosts are not allowed.');
  }
  return url;
}

async function publicAddress(hostname) {
  if (net.isIP(hostname)) {
    if (!isPublicAddress(hostname)) throw new Error('Private feed hosts are not allowed.');
    return { address: hostname, family: net.isIP(hostname) };
  }
  const addresses = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new Error('Feed host did not resolve exclusively to public addresses.');
  }
  return addresses[0];
}

function requestOnce(url, address) {
  const transport = url.protocol === 'https:' ? https : http;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const lookup = (_hostname, options, callback) => {
    if (options?.all) callback(null, [address]);
    else callback(null, address.address, address.family);
  };
  return new Promise((resolve, reject) => {
    const request = transport.request({
      protocol: url.protocol,
      hostname,
      port: url.port || undefined,
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      servername: net.isIP(hostname) ? undefined : hostname,
      lookup,
      headers: {
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
        'Accept-Encoding': 'identity',
        'User-Agent': 'WorldwavePodcastReader/1.0'
      }
    }, response => {
      const status = response.statusCode || 0;
      const location = response.headers.location;
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        response.resume();
        resolve({ status, location });
        return;
      }
      const declaredLength = Number(response.headers['content-length']);
      if (Number.isFinite(declaredLength) && declaredLength > MAX_FEED_BYTES) {
        request.destroy(new Error('Podcast feed exceeds the size limit.'));
        return;
      }
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_FEED_BYTES) {
          request.destroy(new Error('Podcast feed exceeds the size limit.'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({ status, headers: response.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    request.setTimeout(9000, () => request.destroy(new Error('Podcast feed request timed out.')));
    request.on('error', reject);
    request.end();
  });
}

async function fetchPublicFeed(input) {
  let url = allowedUrl(input);
  for (let redirects = 0; redirects <= 4; redirects++) {
    const address = await publicAddress(url.hostname.replace(/^\[|\]$/g, ''));
    const response = await requestOnce(url, address);
    if (![301, 302, 303, 307, 308].includes(response.status)) {
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`Podcast feed request failed (${response.status}).`);
      }
      return response.body;
    }
    if (redirects === 4) throw new Error('Podcast feed redirected too many times.');
    url = allowedUrl(new URL(response.location, url).href);
  }
  throw new Error('Podcast feed could not be retrieved.');
}

function localKey(object, name) {
  if (!object || typeof object !== 'object') return undefined;
  return Object.keys(object).find(key => key === name || key.endsWith(`:${name}`));
}

function node(object, name) {
  const key = localKey(object, name);
  return key ? object[key] : undefined;
}

function text(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return text(value[0]);
  if (typeof value !== 'object') return String(value).trim();
  return text(value['#text'] ?? value['@_href'] ?? value['@_url'] ?? value['@_value'] ?? value.name ?? value.title ?? '');
}

function list(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function stripMarkup(value, maxLength = 5000) {
  return text(value)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function imageUrl(value) {
  if (Array.isArray(value)) value = value[0];
  if (value && typeof value === 'object') {
    value = value['@_href'] || value['@_url'] || node(value, 'url');
  }
  try {
    const url = new URL(text(value));
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function audioUrl(value) {
  const candidates = list(value);
  for (const candidate of candidates) {
    const raw = typeof candidate === 'object'
      ? candidate['@_url'] || candidate['@_href'] || candidate['@_src']
      : candidate;
    try {
      const url = new URL(text(raw));
      const hostname = url.hostname.replace(/^\[|\]$/g, '');
      if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
          hostname !== 'localhost' && !hostname.endsWith('.local') &&
          (!net.isIP(hostname) || isPublicAddress(hostname))) return url.href;
    } catch {}
  }
  return '';
}

function durationSeconds(value) {
  const raw = text(value);
  if (!raw) return null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Math.floor(Number(raw));
  if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(raw)) {
    return raw.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  }
  return null;
}

function parsePodcastFeed(xml, feedUrl) {
  if (typeof xml !== 'string' || !xml.trim() || xml.length > MAX_FEED_BYTES) {
    throw new Error('Podcast feed is empty or too large.');
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Podcast feed contains an unsupported XML declaration.');
  const validation = XMLValidator.validate(xml);
  if (validation !== true) throw new Error('Podcast feed contains malformed XML.');
  const parsed = parser.parse(xml);
  const channel = node(node(parsed, 'rss'), 'channel');
  const atom = node(parsed, 'feed');
  if (!channel && !atom) throw new Error('The URL did not return an RSS or Atom podcast feed.');
  const source = channel || atom;
  const atomItems = list(node(atom, 'entry'));
  const items = channel ? list(node(channel, 'item')) : atomItems;
  const feedImage = imageUrl(node(source, 'image')) || imageUrl(node(source, 'logo')) || imageUrl(node(source, 'icon'));
  const episodes = [];
  const seen = new Set();
  for (const item of items) {
    let enclosure = node(item, 'enclosure');
    if (!enclosure && atom) {
      enclosure = list(node(item, 'link')).filter(link => text(link?.['@_rel']) === 'enclosure');
    }
    if (!enclosure) enclosure = node(item, 'content');
    const url = audioUrl(enclosure);
    if (!url) continue;
    const guid = text(node(item, 'guid')) || text(node(item, 'id')) || url;
    if (seen.has(guid)) continue;
    seen.add(guid);
    const episodeImage = imageUrl(node(item, 'image')) || imageUrl(node(item, 'thumbnail')) || feedImage;
    const transcripts = list(node(item, 'transcript')).map(transcript => ({
      url: imageUrl(transcript) || text(transcript?.['@_url']),
      type: text(transcript?.['@_type']),
      language: text(transcript?.['@_language'])
    })).filter(transcript => transcript.url);
    const chapters = node(item, 'chapters');
    episodes.push({
      guid,
      title: stripMarkup(node(item, 'title'), 300) || 'Untitled episode',
      description: stripMarkup(node(item, 'encoded') || node(item, 'description') || node(item, 'summary')),
      audioUrl: url,
      audioType: text(enclosure?.['@_type']),
      duration: durationSeconds(node(item, 'duration')),
      published: text(node(item, 'pubDate') || node(item, 'published') || node(item, 'updated')),
      image: episodeImage,
      explicit: /^(yes|true|explicit)$/i.test(text(node(item, 'explicit'))),
      chaptersUrl: text(chapters?.['@_url']) || '',
      transcripts
    });
    if (episodes.length >= MAX_EPISODES) break;
  }
  const categories = list(node(source, 'category')).map(item => stripMarkup(item?.['@_text'] || item?.['@_term'] || item, 120)).filter(Boolean);
  const language = text(node(source, 'language'));
  const feedTitle = stripMarkup(node(source, 'title'), 300) || 'Untitled podcast';
  const author = stripMarkup(node(source, 'author') || node(source, 'creator') || node(source, 'managingEditor'), 200);
  return {
    feedUrl,
    title: feedTitle,
    author,
    description: stripMarkup(node(source, 'summary') || node(source, 'description')),
    image: feedImage,
    language,
    categories: [...new Set(categories)],
    link: text(node(source, 'link')?.['@_href']) || text(node(source, 'link')),
    episodes
  };
}

async function getPodcastFeed(feedUrl) {
  const key = String(feedUrl || '');
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  const xml = await fetchPublicFeed(key);
  const value = parsePodcastFeed(xml, key);
  if (cache.size >= 200) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expires: Date.now() + 10 * 60 * 1000 });
  return value;
}

module.exports = { getPodcastFeed, parsePodcastFeed };
