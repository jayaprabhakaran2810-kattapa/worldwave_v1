const { getPodcastFeed } = require('../../lib/podcast-feed');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  const feedUrl = typeof req.query.feedUrl === 'string' ? req.query.feedUrl : '';
  if (!feedUrl || feedUrl.length > 2048) return res.status(400).json({ error: 'A valid public feed URL is required.' });
  try {
    const feed = await getPodcastFeed(feedUrl);
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
    return res.status(200).json({ podcast: feed, episodes: feed.episodes });
  } catch (error) {
    console.warn('Podcast episode feed unavailable.', error.message);
    const status = /public|private|invalid|unsupported|too large/i.test(error.message) ? 400 : 502;
    return res.status(status).json({ error: status === 400 ? error.message : 'Podcast episodes are temporarily unavailable.' });
  }
};
