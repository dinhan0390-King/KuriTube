import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type NativePlaybackState = 'buffering' | 'playing' | 'paused' | 'ended' | 'error';

export interface NativePlayerStateEvent {
  state: NativePlaybackState;
  message?: string;
}

export interface NativePlayerProgressEvent {
  currentTime: number;
  duration: number;
}

interface NativePlayerPluginInterface {
  load(options: { videoId: string }): Promise<{ ok: boolean; cancelled?: boolean }>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seekTo(options: { seconds: number }): Promise<void>;
  stop(): Promise<void>;
  addListener(
    eventName: 'playerState',
    listenerFunc: (event: NativePlayerStateEvent) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'playerProgress',
    listenerFunc: (event: NativePlayerProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
}

export const NativePlayer = registerPlugin<NativePlayerPluginInterface>('NativePlayer');
