export interface ChannelConfigEntry {
  name?: string;
  url?: string;
  channelId?: string;
  icon?: string;
  color?: string;
}

export interface PlaylistConfigEntry {
  name?: string;
  url?: string;
  playlistId?: string;
  icon?: string;
  color?: string;
}

export type VideoConfigEntry =
  | string
  | {
      url?: string;
      videoId?: string;
      title?: string;
      group?: string;
    };

export interface RemoteConfig {
  appTitle?: string;
  allowShorts?: boolean;
  minDurationSeconds?: number;
  maxVideosPerChannel?: number;
  channels?: ChannelConfigEntry[];
  playlists?: PlaylistConfigEntry[];
  videos?: VideoConfigEntry[];
  blockedVideoIds?: string[];
}

export interface VideoItem {
  id: string;
  title: string;
  channelName: string;
  groupId: string;
  groupName: string;
  thumbnail: string;
  publishedAt?: string;
  durationSeconds?: number;
  durationText?: string;
}

export interface RemoteFeed {
  version?: number;
  appTitle?: string;
  generatedAt?: string;
  minDurationSeconds?: number;
  maxVideosPerChannel?: number;
  groups: GroupTab[];
  videos: VideoItem[];
}

export interface GroupTab {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  count: number;
}

export interface CatalogState {
  appTitle: string;
  videos: VideoItem[];
  groups: GroupTab[];
  fetchedAt: number;
  source: 'remote' | 'cache' | 'bundled';
}

export type KuriKey =
  | 'ArrowUp'
  | 'ArrowDown'
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'Enter'
  | 'Back'
  | 'MediaPlayPause'
  | 'MediaTrackNext'
  | 'MediaTrackPrevious'
  | 'MediaRewind'
  | 'MediaFastForward';
