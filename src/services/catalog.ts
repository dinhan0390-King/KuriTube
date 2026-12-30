import bundledConfigJson from '../../config/channels.json';
import bundledFeedJson from '../../config/feed.json';
import { CATALOG_CACHE_KEY, REMOTE_CONFIG_URL, REMOTE_FEED_URL } from '../config';
import type {
  CatalogState,
  GroupTab,
  RemoteConfig,
  RemoteFeed,
  VideoItem,
} from '../types/kuritube';
import { fetchText } from './http';
import {
  extractPlaylistId,
  extractVideoId,
  fetchChannelVideosFromPage,
  fetchRssVideos,
  fetchVideoOEmbed,
  getThumbnailUrl,
  resolveChannelId,
} from './youtube';

const defaultConfig = bundledConfigJson as RemoteConfig;
const defaultFeed = bundledFeedJson as RemoteFeed;

function slugifyGroup(name: string): string {
  const normalized = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'nhom';
}

function buildBlockedSet(config: RemoteConfig): Set<string> {
  const set = new Set<string>();
  for (const raw of config.blockedVideoIds ?? []) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    set.add(extractVideoId(trimmed) ?? trimmed);
  }
  return set;
}

function buildGroups(
  videos: VideoItem[],
  groupMeta: Map<string, { name: string; icon?: string; color?: string }>,
): GroupTab[] {
  const counts = new Map<string, number>();
  for (const video of videos) {
    counts.set(video.groupId, (counts.get(video.groupId) ?? 0) + 1);
  }

  const tabs: GroupTab[] = [
    { id: 'all', name: 'Tất cả', icon: '✨', count: videos.length },
  ];

  for (const [id, count] of counts.entries()) {
    if (count <= 0) continue;
    const meta = groupMeta.get(id);
    tabs.push({
      id,
      name: meta?.name ?? id,
      icon: meta?.icon,
      color: meta?.color,
      count,
    });
  }

  return tabs;
}

function buildSyncFromConfig(
  config: RemoteConfig,
  source: 'bundled' | 'cache',
): CatalogState {
  const blocked = buildBlockedSet(config);
  const groupMeta = new Map<string, { name: string; icon?: string; color?: string }>();
  const videos: VideoItem[] = [];
  const seen = new Set<string>();

  for (const entry of config.videos ?? []) {
    const rawUrl = typeof entry === 'string' ? entry : entry.url ?? entry.videoId ?? '';
    const videoId = extractVideoId(rawUrl);
    if (!videoId || blocked.has(videoId) || seen.has(videoId)) continue;
    seen.add(videoId);

    const groupName =
      typeof entry === 'string' ? 'Video đã chọn' : entry.group?.trim() || 'Video đã chọn';
    const groupId = `group:${slugifyGroup(groupName)}`;
    if (!groupMeta.has(groupId)) {
      groupMeta.set(groupId, { name: groupName, icon: '🎵' });
    }

    videos.push({
      id: videoId,
      title:
        typeof entry === 'string'
          ? 'Video yêu thích'
          : entry.title?.trim() || 'Video yêu thích',
      channelName: groupName,
      groupId,
      groupName,
      thumbnail: getThumbnailUrl(videoId),
    });
  }

  return {
    appTitle: config.appTitle?.trim() || 'KuriTube',
    videos,
    groups: buildGroups(videos, groupMeta),
    fetchedAt: Date.now(),
    source,
  };
}

export function loadCachedCatalog(): CatalogState {
  try {
    const raw = window.localStorage.getItem(CATALOG_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CatalogState;
      if (parsed && Array.isArray(parsed.videos) && parsed.videos.length > 0) {
        return {
          ...parsed,
          source: 'cache',
        };
      }
    }
  } catch {
    // Ignore invalid cache
  }
  if (defaultFeed && Array.isArray(defaultFeed.videos) && defaultFeed.videos.length > 0) {
    return {
      appTitle: defaultFeed.appTitle?.trim() || 'KuriTube',
      videos: defaultFeed.videos,
      groups: defaultFeed.groups,
      fetchedAt: Date.now(),
      source: 'bundled',
    };
  }
  return buildSyncFromConfig(defaultConfig, 'bundled');
}

function saveCatalogCache(state: CatalogState): void {
  try {
    window.localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors
  }
}

export async function refreshCatalog(): Promise<CatalogState> {
  // Fast path: 1 single request for the daily pre-synced feed.json (15 videos >= 10m per channel)
  try {
    const feedRaw = await fetchText(`${REMOTE_FEED_URL}?t=${Date.now()}`, 12000);
    const feed = JSON.parse(feedRaw) as Partial<RemoteFeed>;
    if (
      feed &&
      Array.isArray(feed.videos) &&
      feed.videos.length > 0 &&
      Array.isArray(feed.groups) &&
      feed.groups.length > 0
    ) {
      const nextState: CatalogState = {
        appTitle: feed.appTitle?.trim() || 'KuriTube',
        videos: feed.videos,
        groups: feed.groups,
        fetchedAt: Date.now(),
        source: 'remote',
      };
      saveCatalogCache(nextState);
      return nextState;
    }
  } catch {
    // Fall back to direct channels.json + RSS / /videos fetch below
  }

  let config: RemoteConfig = defaultConfig;
  let source: 'remote' | 'bundled' = 'bundled';

  try {
    const text = await fetchText(`${REMOTE_CONFIG_URL}?t=${Date.now()}`, 12000);
    const parsed = JSON.parse(text) as RemoteConfig;
    if (parsed && typeof parsed === 'object') {
      config = parsed;
      source = 'remote';
    }
  } catch {
    config = defaultConfig;
    source = 'bundled';
  }

  const allowShorts = Boolean(config.allowShorts);
  const blocked = buildBlockedSet(config);
  const groupMeta = new Map<string, { name: string; icon?: string; color?: string }>();

  const videoTasks = (config.videos ?? []).map(async (entry): Promise<VideoItem | null> => {
    const rawUrl = typeof entry === 'string' ? entry : entry.url ?? entry.videoId ?? '';
    const videoId = extractVideoId(rawUrl);
    if (!videoId || blocked.has(videoId)) return null;

    const explicitTitle = typeof entry === 'string' ? undefined : entry.title?.trim();
    const explicitGroup = typeof entry === 'string' ? undefined : entry.group?.trim();

    let title = explicitTitle;
    let authorName = explicitGroup;

    if (!title || !authorName) {
      const meta = await fetchVideoOEmbed(videoId);
      title = title || meta?.title || 'Video yêu thích';
      authorName = authorName || meta?.authorName || 'Video đã chọn';
    }

    const groupName = explicitGroup || authorName || 'Video đã chọn';
    const groupId = `group:${slugifyGroup(groupName)}`;
    if (!groupMeta.has(groupId)) {
      groupMeta.set(groupId, { name: groupName, icon: '🎵' });
    }

    return {
      id: videoId,
      title,
      channelName: authorName,
      groupId,
      groupName,
      thumbnail: getThumbnailUrl(videoId),
    };
  });

  const playlistTasks = (config.playlists ?? []).map(
    async (entry, index): Promise<VideoItem[]> => {
      const sourceRef = entry.playlistId ?? entry.url ?? '';
      const playlistId = extractPlaylistId(sourceRef);
      if (!playlistId) return [];

      const groupName = entry.name?.trim() || `Playlist ${index + 1}`;
      const groupId = `pl:${playlistId}`;
      groupMeta.set(groupId, {
        name: groupName,
        icon: entry.icon?.trim() || '📚',
        color: entry.color?.trim(),
      });

      const feedUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(
        playlistId,
      )}`;
      return fetchRssVideos(feedUrl, groupName, groupId, groupName, allowShorts);
    },
  );

  const channelTasks = (config.channels ?? []).map(
    async (entry, index): Promise<VideoItem[]> => {
      const sourceRef = entry.channelId ?? entry.url ?? '';
      const channelId = await resolveChannelId(sourceRef);
      if (!channelId) return [];

      const groupName = entry.name?.trim() || `Kênh ${index + 1}`;
      const groupId = `ch:${channelId}`;
      groupMeta.set(groupId, {
        name: groupName,
        icon: entry.icon?.trim() || '📺',
        color: entry.color?.trim(),
      });

      const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(
        channelId,
      )}`;
      let rssItems: VideoItem[] = [];
      let rssFailed = false;
      try {
        rssItems = await fetchRssVideos(feedUrl, groupName, groupId, groupName, allowShorts);
      } catch {
        rssFailed = true;
      }

      if (rssFailed || (!allowShorts && rssItems.length < 5)) {
        try {
          const pageItems = await fetchChannelVideosFromPage(
            channelId,
            groupName,
            groupId,
            groupName,
            20,
          );
          if (pageItems.length > 0) {
            return pageItems;
          }
        } catch {
          // Fall back to RSS items if page fetch fails
        }
      }

      return rssItems;
    },
  );

  const [videoResults, playlistResults, channelResults] = await Promise.all([
    Promise.allSettled(videoTasks),
    Promise.allSettled(playlistTasks),
    Promise.allSettled(channelTasks),
  ]);

  const merged: VideoItem[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: VideoItem | null | undefined) => {
    if (!item || blocked.has(item.id) || seen.has(item.id)) return;
    seen.add(item.id);
    merged.push(item);
  };

  for (const r of videoResults) {
    if (r.status === 'fulfilled') pushUnique(r.value);
  }
  for (const r of playlistResults) {
    if (r.status === 'fulfilled') {
      for (const item of r.value) pushUnique(item);
    }
  }
  for (const r of channelResults) {
    if (r.status === 'fulfilled') {
      for (const item of r.value) pushUnique(item);
    }
  }

  // If network failed completely and returned zero items, keep previous cache if available
  if (merged.length === 0) {
    const cached = loadCachedCatalog();
    if (cached.videos.length > 0) {
      return cached;
    }
  }

  const nextState: CatalogState = {
    appTitle: config.appTitle?.trim() || 'KuriTube',
    videos: merged,
    groups: buildGroups(merged, groupMeta),
    fetchedAt: Date.now(),
    source,
  };

  saveCatalogCache(nextState);
  return nextState;
}
