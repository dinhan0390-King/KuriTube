import { CHANNEL_ID_CACHE_KEY, OEMBED_CACHE_KEY } from '../config';
import type { VideoItem } from '../types/kuritube';
import { fetchText } from './http';

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{20,}$/;

function readJsonCache<T>(key: string): Record<string, T> {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeJsonCache<T>(key: string, cache: Record<string, T>): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

export function extractVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (VIDEO_ID_RE.test(trimmed)) return trimmed;

  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const vParam = parsed.searchParams.get('v');
    if (vParam && VIDEO_ID_RE.test(vParam)) return vParam;

    if (parsed.hostname.includes('youtu.be')) {
      const seg = parsed.pathname.split('/').filter(Boolean)[0];
      if (seg && VIDEO_ID_RE.test(seg)) return seg;
    }

    const parts = parsed.pathname.split('/').filter(Boolean);
    for (const marker of ['embed', 'shorts', 'live', 'v']) {
      const idx = parts.indexOf(marker);
      if (idx >= 0 && parts[idx + 1] && VIDEO_ID_RE.test(parts[idx + 1])) {
        return parts[idx + 1];
      }
    }
  } catch {
    // Fall through
  }
  return null;
}

export function extractPlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let candidate: string | null = null;
  if (/^[A-Za-z0-9_-]{12,}$/.test(trimmed) && !trimmed.startsWith('UC')) {
    candidate = trimmed;
  } else {
    try {
      const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
      candidate = parsed.searchParams.get('list');
    } catch {
      return null;
    }
  }

  if (!candidate || candidate.startsWith('RD')) {
    return null;
  }
  return candidate;
}

export function extractChannelId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (CHANNEL_ID_RE.test(trimmed)) return trimmed;

  const match = trimmed.match(/\/channel\/(UC[A-Za-z0-9_-]{20,})/);
  return match ? match[1] : null;
}

export function getThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export async function resolveChannelId(urlOrId: string): Promise<string | null> {
  const direct = extractChannelId(urlOrId);
  if (direct) return direct;

  const key = urlOrId.trim();
  if (!key) return null;

  const cache = readJsonCache<string>(CHANNEL_ID_CACHE_KEY);
  if (cache[key] && CHANNEL_ID_RE.test(cache[key])) {
    return cache[key];
  }

  const normalizedUrl = key.startsWith('http')
    ? key
    : `https://www.youtube.com/${key.startsWith('@') ? key : `@${key}`}`;

  const html = await fetchText(normalizedUrl, 15000);
  const patterns = [
    /"externalId":"(UC[A-Za-z0-9_-]{20,})"/,
    /channel_id=(UC[A-Za-z0-9_-]{20,})/,
    /"browseId":"(UC[A-Za-z0-9_-]{20,})"/,
  ];
  for (const re of patterns) {
    const match = html.match(re);
    if (match?.[1]) {
      cache[key] = match[1];
      writeJsonCache(CHANNEL_ID_CACHE_KEY, cache);
      return match[1];
    }
  }
  return null;
}

export async function fetchRssVideos(
  feedUrl: string,
  fallbackChannelName: string,
  groupId: string,
  groupName: string,
  allowShorts: boolean,
): Promise<VideoItem[]> {
  const xmlText = await fetchText(feedUrl, 15000);
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  const entries = Array.from(doc.getElementsByTagName('entry'));
  const items: VideoItem[] = [];

  for (const entry of entries) {
    const videoIdEl =
      entry.getElementsByTagName('yt:videoId')[0] ??
      entry.getElementsByTagNameNS('*', 'videoId')[0];
    const videoId = videoIdEl?.textContent?.trim();
    if (!videoId || !VIDEO_ID_RE.test(videoId)) continue;

    const linkEls = Array.from(entry.getElementsByTagName('link'));
    const altLink = linkEls.find((el) => el.getAttribute('rel') === 'alternate') ?? linkEls[0];
    const href = altLink?.getAttribute('href') ?? '';
    if (!allowShorts && href.includes('/shorts/')) continue;

    const title = entry.getElementsByTagName('title')[0]?.textContent?.trim() || 'Video YouTube';
    const authorName =
      entry.getElementsByTagName('author')[0]?.getElementsByTagName('name')[0]?.textContent?.trim() ||
      fallbackChannelName;
    const publishedAt = entry.getElementsByTagName('published')[0]?.textContent?.trim();

    items.push({
      id: videoId,
      title,
      channelName: authorName,
      groupId,
      groupName,
      thumbnail: getThumbnailUrl(videoId),
      publishedAt,
    });
  }

  return items;
}

export function extractYtInitialData(html: string): unknown | null {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
  let start = -1;
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx >= 0) {
      start = html.indexOf('{', idx + marker.length);
      break;
    }
  }
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return null;

  try {
    return JSON.parse(html.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

export async function fetchChannelVideosFromPage(
  channelId: string,
  fallbackChannelName: string,
  groupId: string,
  groupName: string,
  maxVideos = 20,
): Promise<VideoItem[]> {
  const url = `https://www.youtube.com/channel/${encodeURIComponent(channelId)}/videos`;
  const html = await fetchText(url, 15000, {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Cookie: 'CONSENT=YES+cb',
  });
  const data = extractYtInitialData(html);
  if (!data) return [];

  const items: VideoItem[] = [];
  const seen = new Set<string>();

  const pushVideo = (videoId: unknown, rawTitle: unknown) => {
    if (items.length >= maxVideos) return;
    if (typeof videoId !== 'string' || !VIDEO_ID_RE.test(videoId) || seen.has(videoId)) {
      return;
    }
    const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
    if (!title) return;
    seen.add(videoId);
    items.push({
      id: videoId,
      title,
      channelName: fallbackChannelName,
      groupId,
      groupName,
      thumbnail: getThumbnailUrl(videoId),
    });
  };

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object' || items.length >= maxVideos) return;
    if (Array.isArray(node)) {
      for (const el of node) {
        walk(el);
        if (items.length >= maxVideos) break;
      }
      return;
    }
    const rec = node as Record<string, unknown>;
    if (rec.lockupViewModel && typeof rec.lockupViewModel === 'object') {
      const lvm = rec.lockupViewModel as Record<string, unknown>;
      const metadata = lvm.metadata as Record<string, unknown> | undefined;
      const metaVm = metadata?.lockupMetadataViewModel as Record<string, unknown> | undefined;
      const titleObj = metaVm?.title as Record<string, unknown> | undefined;
      pushVideo(lvm.contentId, titleObj?.content);
    }
    if (rec.videoRenderer && typeof rec.videoRenderer === 'object') {
      const vr = rec.videoRenderer as Record<string, unknown>;
      const titleObj = vr.title as Record<string, unknown> | undefined;
      const runs = Array.isArray(titleObj?.runs) ? titleObj.runs : [];
      const joined = runs
        .map((r) => (r && typeof r === 'object' ? String((r as Record<string, unknown>).text ?? '') : ''))
        .join('');
      pushVideo(vr.videoId, joined || titleObj?.simpleText);
    }
    for (const value of Object.values(rec)) {
      walk(value);
      if (items.length >= maxVideos) break;
    }
  };

  walk(data);
  return items;
}

interface OEmbedCacheEntry {
  title: string;
  authorName: string;
}

export async function fetchVideoOEmbed(
  videoId: string,
): Promise<OEmbedCacheEntry | null> {
  const cache = readJsonCache<OEmbedCacheEntry>(OEMBED_CACHE_KEY);
  if (cache[videoId]?.title) {
    return cache[videoId];
  }

  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`,
    )}&format=json`;
    const raw = await fetchText(url, 10000);
    const data = JSON.parse(raw) as { title?: string; author_name?: string };
    if (!data.title) return null;
    const result: OEmbedCacheEntry = {
      title: data.title,
      authorName: data.author_name || 'YouTube',
    };
    cache[videoId] = result;
    writeJsonCache(OEMBED_CACHE_KEY, cache);
    return result;
  } catch {
    return null;
  }
}
