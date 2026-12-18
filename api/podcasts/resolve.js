const { getPodcastFeed } = require('../../lib/podcast-feed');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  const feedUrl = typeof req.query.feedUrl === 'string' ? req.query.feedUrl : '';
  const guid = typeof req.query.guid === 'string' ? req.query.guid : '';
  if (!feedUrl || feedUrl.length > 2048 || !guid || guid.length > 2048) {
    return res.status(400).json({ error: 'A feed URL and episode identifier are required.' });
  }
  try {
    const feed = await getPodcastFeed(feedUrl);
    const episode = feed.episodes.find(item => item.guid === guid);
    if (!episode) return res.status(404).json({ error: 'That playable episode is no longer available in this feed.' });
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
    return res.status(200).json({ podcast: { title: feed.title, image: feed.image, feedUrl: feed.feedUrl }, episode });
  } catch (error) {
    console.warn('Podcast audio resolution failed.', error.message);
    const status = /public|private|invalid|unsupported|too large/i.test(error.message) ? 400 : 502;
    return res.status(status).json({ error: status === 400 ? error.message : 'Episode audio could not be resolved.' });
  }
};
