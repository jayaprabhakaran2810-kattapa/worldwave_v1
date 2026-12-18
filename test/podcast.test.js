const assert = require('node:assert/strict');
const test = require('node:test');
const podcastFeed = require('../lib/podcast-feed');
const { parsePodcastFeed, getPodcastFeed } = podcastFeed;

test('parses RSS episodes, duration, artwork, and sanitized descriptions', () => {
  const xml = `<?xml version="1.0"?>
    <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
      <channel>
        <title>Radio &amp; Stories</title>
        <description><![CDATA[<p>Useful <b>show</b><script>alert(1)</script></p>]]></description>
        <itunes:image href="https://cdn.example.test/cover.jpg"/>
        <item>
          <guid>episode-1</guid>
          <title><![CDATA[<b>First episode</b>]]></title>
          <description><![CDATA[<p>Episode details</p><script>bad()</script>]]></description>
          <enclosure url="https://cdn.example.test/episode.mp3" type="audio/mpeg"/>
          <itunes:duration>1:02:03</itunes:duration>
          <itunes:explicit>yes</itunes:explicit>
        </item>
        <item>
          <guid>unsupported</guid>
          <enclosure url="file:///tmp/episode.mp3" type="audio/mpeg"/>
        </item>
      </channel>
    </rss>`;

  const feed = parsePodcastFeed(xml, 'https://cdn.example.test/feed.xml');
  assert.equal(feed.title, 'Radio & Stories');
  assert.equal(feed.description, 'Useful show');
  assert.equal(feed.image, 'https://cdn.example.test/cover.jpg');
  assert.equal(feed.episodes.length, 1);
  assert.deepEqual(feed.episodes[0], {
    guid: 'episode-1',
    title: 'First episode',
    description: 'Episode details',
    audioUrl: 'https://cdn.example.test/episode.mp3',
    audioType: 'audio/mpeg',
    duration: 3723,
    published: '',
    image: 'https://cdn.example.test/cover.jpg',
    explicit: true,
    chaptersUrl: '',
    transcripts: []
  });
});

test('parses playable Atom entries', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom">
    <title>Atom Radio</title>
    <entry>
      <id>urn:episode:42</id>
      <title>Episode 42</title>
      <link rel="enclosure" href="https://media.example.test/42.mp3" type="audio/mpeg"/>
      <summary>Atom episode description</summary>
      <published>2025-01-02T03:04:05Z</published>
    </entry>
  </feed>`;

  const feed = parsePodcastFeed(xml, 'https://media.example.test/feed.atom');
  assert.equal(feed.title, 'Atom Radio');
  assert.equal(feed.episodes.length, 1);
  assert.equal(feed.episodes[0].guid, 'urn:episode:42');
  assert.equal(feed.episodes[0].audioUrl, 'https://media.example.test/42.mp3');
  assert.equal(feed.episodes[0].description, 'Atom episode description');
});

test('rejects unsafe XML declarations, malformed feeds, and private feed hosts', async () => {
  assert.throws(
    () => parsePodcastFeed('<!DOCTYPE rss [<!ENTITY x "y">]><rss/>', 'https://example.test/feed.xml'),
    /unsupported XML declaration/
  );
  assert.throws(
    () => parsePodcastFeed('<rss><channel></rss>', 'https://example.test/feed.xml'),
    /malformed XML/
  );
  await assert.rejects(getPodcastFeed('http://127.0.0.1/feed.xml'), /Private feed hosts/);
  await assert.rejects(getPodcastFeed('http://localhost/feed.xml'), /Private feed hosts/);
});

test('search combines duplicate provider listings and reports partial provider failures', async () => {
  const originalFetch = global.fetch;
  const originalIndexKey = process.env.PODCAST_INDEX_API_KEY;
  const originalIndexSecret = process.env.PODCAST_INDEX_API_SECRET;
  const originalListenNotesKey = process.env.LISTEN_NOTES_API_KEY;
  delete process.env.PODCAST_INDEX_API_KEY;
  delete process.env.PODCAST_INDEX_API_SECRET;
  delete process.env.LISTEN_NOTES_API_KEY;

  try {
    global.fetch = async input => {
      const url = new URL(input);
      if (url.hostname === 'itunes.apple.com') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [{
              collectionId: 42,
              collectionName: 'Shared Show',
              artistName: 'Host',
              feedUrl: 'https://feeds.example.test/shared.xml',
              description: 'Apple description'
            }]
          })
        };
      }
      if (url.hostname === 'gpodder.net') {
        if (url.searchParams.get('q') === 'partial-provider-failure') throw new Error('gPodder offline');
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'gpodder:42',
              title: 'Shared Show',
              author: 'Host',
              url: 'https://feeds.example.test/shared.xml',
              description: 'gPodder description'
            },
            {
              id: 'gpodder:43',
              title: 'Another Show',
              author: 'Another Host',
              url: 'https://feeds.example.test/another.xml'
            }
          ]
        };
      }
      throw new Error(`Unexpected provider URL: ${url.hostname}`);
    };

    const handler = require('../api/podcasts/search');
    const invoke = async q => {
      const response = {
        headers: {},
        setHeader(name, value) { this.headers[name] = value; },
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
      };
      await handler({ method: 'GET', query: { q } }, response);
      return response;
    };

    const merged = await invoke(`dedupe-${Date.now()}`);
    assert.equal(merged.statusCode, 200);
    assert.equal(merged.body.podcasts.length, 2);
    const shared = merged.body.podcasts.find(item => item.title === 'Shared Show');
    assert.deepEqual(shared.providers, ['Apple Podcasts', 'gPodder']);
    assert.equal(shared.description, 'Apple description');

    const partial = await invoke('partial-provider-failure');
    assert.equal(partial.statusCode, 200);
    assert.equal(partial.body.podcasts.length, 1);
    assert.equal(partial.body.providers.find(item => item.name === 'gPodder').ok, false);
  } finally {
    global.fetch = originalFetch;
    if (originalIndexKey === undefined) delete process.env.PODCAST_INDEX_API_KEY;
    else process.env.PODCAST_INDEX_API_KEY = originalIndexKey;
    if (originalIndexSecret === undefined) delete process.env.PODCAST_INDEX_API_SECRET;
    else process.env.PODCAST_INDEX_API_SECRET = originalIndexSecret;
    if (originalListenNotesKey === undefined) delete process.env.LISTEN_NOTES_API_KEY;
    else process.env.LISTEN_NOTES_API_KEY = originalListenNotesKey;
  }
});

test('resolves only the exact requested episode from its feed', async () => {
  const originalGetPodcastFeed = podcastFeed.getPodcastFeed;
  const handlerPath = require.resolve('../api/podcasts/resolve');
  podcastFeed.getPodcastFeed = async feedUrl => ({
    feedUrl,
    title: 'Test Podcast',
    image: '',
    episodes: [{ guid: 'episode-1', title: 'First episode', audioUrl: 'https://media.example.test/1.mp3' }]
  });
  delete require.cache[handlerPath];

  try {
    const handler = require('../api/podcasts/resolve');
    const invoke = async guid => {
      const response = {
        setHeader() {},
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
      };
      await handler({ method: 'GET', query: { feedUrl: 'https://feeds.example.test/show.xml', guid } }, response);
      return response;
    };

    const exact = await invoke('episode-1');
    assert.equal(exact.statusCode, 200);
    assert.equal(exact.body.episode.audioUrl, 'https://media.example.test/1.mp3');
    assert.equal((await invoke('not-in-feed')).statusCode, 404);
  } finally {
    podcastFeed.getPodcastFeed = originalGetPodcastFeed;
    delete require.cache[handlerPath];
  }
});
