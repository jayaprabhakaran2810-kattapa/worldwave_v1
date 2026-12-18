async function requestJson(path, signal) {
  const response = await fetch(path, { signal });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Podcast service returned ${response.status}.`);
  return data;
}

export async function searchPodcasts(query, { country = '', language = '', signal } = {}) {
  const params = new URLSearchParams({ q: query });
  if (country) params.set('country', country);
  if (language) params.set('language', language);
  return requestJson(`/api/podcasts/search?${params}`, signal);
}

export async function loadPodcastFeed(feedUrl, signal) {
  const params = new URLSearchParams({ url: feedUrl });
  return requestJson(`/api/podcasts/feed?${params}`, signal);
}

export async function loadPodcastEpisodes(feedUrl, signal) {
  const params = new URLSearchParams({ feedUrl });
  return requestJson(`/api/podcasts/episodes?${params}`, signal);
}

export async function resolvePodcastEpisode(feedUrl, guid, signal) {
  const params = new URLSearchParams({ feedUrl, guid });
  return requestJson(`/api/podcasts/resolve?${params}`, signal);
}
