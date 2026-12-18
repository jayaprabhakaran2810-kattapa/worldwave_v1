module.exports = function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  return res.status(200).json({
    providers: [
      { id: 'apple', name: 'Apple Podcasts Search', enabled: true, credentials: false },
      { id: 'gpodder', name: 'gPodder', enabled: true, credentials: false },
      { id: 'podcast-index', name: 'Podcast Index', enabled: Boolean(process.env.PODCAST_INDEX_API_KEY && process.env.PODCAST_INDEX_API_SECRET), credentials: true },
      { id: 'listen-notes', name: 'Listen Notes', enabled: Boolean(process.env.LISTEN_NOTES_API_KEY), credentials: true }
    ]
  });
};
