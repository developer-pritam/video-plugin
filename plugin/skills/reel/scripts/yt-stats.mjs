#!/usr/bin/env node
// Public stats for a YouTube channel and every video on it, via the YouTube Data API v3 (API key only).
//
//   node yt-stats.mjs --channel @handle|UCxxxx [--out yt-stats.json] [--limit 200]
//
// Needs YOUTUBE_API_KEY (Google Cloud console → enable "YouTube Data API v3" → Credentials → API key).
// An API key only sees public counters: views, likes, comments, subscribers. Retention, watch time,
// "viewed vs swiped away", and traffic sources live in the YouTube Analytics API, which needs OAuth.
//
// Output: { channel: { id, title, subscribers, views, videos },
//           videos: [{ id, title, publishedAt, seconds, short, views, likes, comments, viewsPerDay, likeRate }] }
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { done, fail, fetchJson, key, loadEnv, log, parseArgs } from './lib/common.mjs';

loadEnv();
const args = parseArgs();
const API = 'https://www.googleapis.com/youtube/v3';
const apiKey = key('YOUTUBE_API_KEY');
const limit = Number(args.limit || 500);

try {
  if (!args.channel) fail('usage: yt-stats.mjs --channel @handle|UCxxxx [--out yt-stats.json] [--limit 200]');
  if (!apiKey) fail('no YOUTUBE_API_KEY in the environment, .env, or ~/.config/reel/env');

  const ch = String(args.channel);
  const lookup = ch.startsWith('UC') ? { id: ch } : { forHandle: ch.startsWith('@') ? ch : `@${ch}` };
  const channels = await get('channels', { part: 'snippet,statistics,contentDetails', ...lookup });
  const c = channels.items?.[0];
  if (!c) fail(`channel not found: ${ch}`);

  const ids = [];
  let pageToken;
  do {
    const page = await get('playlistItems', {
      part: 'contentDetails',
      playlistId: c.contentDetails.relatedPlaylists.uploads,
      maxResults: 50,
      pageToken,
    });
    ids.push(...page.items.map((i) => i.contentDetails.videoId));
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < limit);
  log(`${ids.length} uploads`);

  const now = Date.now();
  const videos = [];
  for (let i = 0; i < ids.length; i += 50) {
    const batch = await get('videos', { part: 'snippet,statistics,contentDetails', id: ids.slice(i, i + 50).join(',') });
    for (const v of batch.items) {
      const views = Number(v.statistics.viewCount || 0);
      const likes = Number(v.statistics.likeCount || 0);
      const seconds = isoSeconds(v.contentDetails.duration);
      const days = Math.max((now - Date.parse(v.snippet.publishedAt)) / 86400000, 1 / 24);
      videos.push({
        id: v.id,
        title: v.snippet.title,
        publishedAt: v.snippet.publishedAt,
        seconds,
        short: seconds <= 180,
        views,
        likes,
        comments: Number(v.statistics.commentCount || 0),
        viewsPerDay: Math.round(views / days),
        likeRate: views ? Math.round((likes / views) * 10000) / 100 : 0,
      });
    }
  }
  videos.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

  const result = {
    channel: {
      id: c.id,
      title: c.snippet.title,
      subscribers: Number(c.statistics.subscriberCount || 0),
      views: Number(c.statistics.viewCount || 0),
      videos: Number(c.statistics.videoCount || 0),
    },
    videos,
  };
  if (args.out) writeFileSync(resolve(String(args.out)), JSON.stringify(result, null, 2));
  done({ ok: true, out: args.out ? resolve(String(args.out)) : null, ...result });
} catch (err) {
  fail(err.message);
}

async function get(endpoint, params) {
  const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).filter(([, v]) => v != null)), key: apiKey });
  return fetchJson(`${API}/${endpoint}?${qs}`);
}

function isoSeconds(d) {
  const m = String(d).match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) || [];
  return (Number(m[1] || 0) * 86400) + (Number(m[2] || 0) * 3600) + (Number(m[3] || 0) * 60) + Number(m[4] || 0);
}
