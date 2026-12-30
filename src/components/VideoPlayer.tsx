import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  AlertCircle,
} from 'lucide-react';
import { useRemoteKeys } from '../hooks/useRemoteKeys';
import type { KuriKey, VideoItem } from '../types/kuritube';

interface YTPlayerInstance {
  destroy(): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  loadVideoById(videoId: string): void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    config: {
      width?: string | number;
      height?: string | number;
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existing = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      existing?.();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YT Player unavailable'));
    };

    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      ytApiPromise = null;
      reject(new Error('Failed to load YouTube IFrame API'));
    };
    document.head.appendChild(script);
  });

  return ytApiPromise;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface VideoPlayerProps {
  videos: VideoItem[];
  currentIndex: number;
  eyeCare: boolean;
  onChangeIndex: (nextIndex: number) => void;
  onToggleEyeCare: () => void;
  onBack: () => void;
}

type OsdZone = 'top' | 'controls' | 'upnext';

const STATE_ENDED = 0;
const STATE_PLAYING = 1;
const STATE_PAUSED = 2;

export function VideoPlayer({
  videos,
  currentIndex,
  eyeCare,
  onChangeIndex,
  onToggleEyeCare,
  onBack,
}: VideoPlayerProps) {
  const video = videos[currentIndex];
  const nextIndex = (currentIndex + 1) % videos.length;
  const prevIndex = (currentIndex - 1 + videos.length) % videos.length;
  const nextVideo = videos.length > 1 ? videos[nextIndex] : null;

  const upNextEntries = useMemo(
    () =>
      videos
        .map((item, idx) => ({ item, idx }))
        .filter(({ idx }) => idx !== currentIndex),
    [videos, currentIndex],
  );

  const playerMountRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const seekBadgeTimerRef = useRef<number | null>(null);
  const readyRef = useRef(false);

  const [playerState, setPlayerState] = useState<number>(-1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [osdVisible, setOsdVisible] = useState(true);
  const [repeatOne, setRepeatOne] = useState(false);
  const [errorCode, setErrorCode] = useState<number | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [endCountdown, setEndCountdown] = useState<number | null>(null);
  const [seekBadge, setSeekBadge] = useState<string | null>(null);

  const [osdZone, setOsdZone] = useState<OsdZone>('controls');
  const [topIdx, setTopIdx] = useState(0);
  const [ctrlIdx, setCtrlIdx] = useState(2); // Play/Pause button
  const [upNextIdx, setUpNextIdx] = useState(0);
  const [errIdx, setErrIdx] = useState(0);
  const [endIdx, setEndIdx] = useState(0);

  const repeatOneRef = useRef(repeatOne);
  useEffect(() => {
    repeatOneRef.current = repeatOne;
  }, [repeatOne]);

  const upNextRefs = useRef<Array<HTMLButtonElement | null>>([]);
  useEffect(() => {
    if (osdVisible && osdZone === 'upnext' && upNextRefs.current[upNextIdx]) {
      upNextRefs.current[upNextIdx]?.scrollIntoView({
        inline: 'nearest',
        block: 'nearest',
        behavior: 'smooth',
      });
    }
  }, [osdVisible, osdZone, upNextIdx]);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHideOsd = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      setOsdVisible(false);
    }, 4000);
  }, [clearHideTimer]);

  const revealOsd = useCallback(
    (autoHide: boolean) => {
      setOsdVisible(true);
      if (autoHide) scheduleHideOsd();
      else clearHideTimer();
    },
    [scheduleHideOsd, clearHideTimer],
  );

  // Reset UI states on video change
  useEffect(() => {
    setErrorCode(null);
    setEndCountdown(null);
    setCurrentTime(0);
    setDuration(0);
    setPlayerState(-1);
    setOsdZone('controls');
    setCtrlIdx(2);
    setUpNextIdx(0);
    revealOsd(true);
  }, [video.id, reloadNonce, revealOsd]);

  // Mount YouTube IFrame Player
  useEffect(() => {
    let cancelled = false;
    readyRef.current = false;

    const mount = playerMountRef.current;
    if (!mount) return;
    mount.innerHTML = '';
    const hostDiv = document.createElement('div');
    hostDiv.style.width = '100%';
    hostDiv.style.height = '100%';
    mount.appendChild(hostDiv);

    const hardenIframe = () => {
      const iframe = mount.querySelector('iframe');
      if (iframe) {
        iframe.setAttribute('tabindex', '-1');
        iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        iframe.setAttribute(
          'allow',
          'autoplay; encrypted-media; picture-in-picture',
        );
        iframe.style.pointerEvents = 'none';
        iframe.style.border = '0';
        iframe.style.width = '100%';
        iframe.style.height = '100%';
      }
    };

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled) return;
        const player = new YT.Player(hostDiv, {
          width: '100%',
          height: '100%',
          videoId: video.id,
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
            enablejsapi: 1,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              readyRef.current = true;
              hardenIframe();
              try {
                ev.target.playVideo();
              } catch {
                // Ignore autoplay refusal
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              setPlayerState(ev.data);
              if (ev.data === STATE_PLAYING) {
                setErrorCode(null);
                setEndCountdown(null);
                scheduleHideOsd();
              } else if (ev.data === STATE_PAUSED) {
                setOsdVisible(true);
                clearHideTimer();
              } else if (ev.data === STATE_ENDED) {
                if (repeatOneRef.current) {
                  try {
                    ev.target.seekTo(0, true);
                    ev.target.playVideo();
                  } catch {
                    // Ignore
                  }
                } else {
                  setOsdVisible(true);
                  clearHideTimer();
                  setEndIdx(0);
                  setEndCountdown(3);
                }
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              setErrorCode(ev.data || 1);
              setErrIdx(0);
              clearHideTimer();
            },
          },
        });
        playerRef.current = player;
        window.setTimeout(hardenIframe, 100);
        window.setTimeout(hardenIframe, 500);
      })
      .catch(() => {
        if (!cancelled) {
          setErrorCode(999);
          setErrIdx(0);
        }
      });

    return () => {
      cancelled = true;
      readyRef.current = false;
      clearHideTimer();
      try {
        playerRef.current?.destroy();
      } catch {
        // Ignore cleanup errors
      }
      playerRef.current = null;
    };
  }, [video.id, reloadNonce, scheduleHideOsd, clearHideTimer]);

  // Poll playback progress while active
  useEffect(() => {
    const id = window.setInterval(() => {
      const p = playerRef.current;
      if (!p || !readyRef.current) return;
      try {
        const t = p.getCurrentTime();
        const d = p.getDuration();
        if (Number.isFinite(t)) setCurrentTime(t);
        if (Number.isFinite(d) && d > 0) setDuration(d);
      } catch {
        // Ignore
      }
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  // End-of-video auto-next countdown
  useEffect(() => {
    if (endCountdown === null) return;
    if (endCountdown <= 0) {
      if (nextVideo) {
        onChangeIndex(nextIndex);
      } else {
        onBack();
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setEndCountdown((c) => (c === null ? null : c - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [endCountdown, nextVideo, nextIndex, onChangeIndex, onBack]);

  useEffect(
    () => () => {
      if (seekBadgeTimerRef.current !== null) {
        window.clearTimeout(seekBadgeTimerRef.current);
      }
    },
    [],
  );

  const showSeekFeedback = useCallback((label: string) => {
    setSeekBadge(label);
    if (seekBadgeTimerRef.current !== null) {
      window.clearTimeout(seekBadgeTimerRef.current);
    }
    seekBadgeTimerRef.current = window.setTimeout(() => setSeekBadge(null), 900);
  }, []);

  const seekBy = useCallback(
    (delta: number) => {
      const p = playerRef.current;
      if (!p || !readyRef.current) return;
      try {
        const cur = p.getCurrentTime() || 0;
        const dur = p.getDuration() || 0;
        const next = Math.max(0, dur > 0 ? Math.min(dur - 0.5, cur + delta) : cur + delta);
        p.seekTo(next, true);
        setCurrentTime(next);
        showSeekFeedback(delta > 0 ? `+${delta}s` : `${delta}s`);
      } catch {
        // Ignore
      }
    },
    [showSeekFeedback],
  );

  const togglePlay = useCallback(() => {
    const p = playerRef.current;
    if (!p || !readyRef.current) return;
    try {
      const st = p.getPlayerState();
      if (st === STATE_PLAYING) {
        p.pauseVideo();
        revealOsd(false);
      } else {
        p.playVideo();
        revealOsd(true);
      }
    } catch {
      // Ignore
    }
  }, [revealOsd]);

  const replayCurrent = useCallback(() => {
    const p = playerRef.current;
    setEndCountdown(null);
    setErrorCode(null);
    if (p && readyRef.current) {
      try {
        p.seekTo(0, true);
        p.playVideo();
        revealOsd(true);
        return;
      } catch {
        // Fall through to reload
      }
    }
    setReloadNonce((n) => n + 1);
  }, [revealOsd]);

  const activateControl = useCallback(
    (idx: number) => {
      revealOsd(playerState === STATE_PLAYING);
      switch (idx) {
        case 0:
          onChangeIndex(prevIndex);
          break;
        case 1:
          seekBy(-10);
          break;
        case 2:
          togglePlay();
          break;
        case 3:
          seekBy(10);
          break;
        case 4:
          onChangeIndex(nextIndex);
          break;
        case 5:
          setRepeatOne((r) => !r);
          break;
        default:
          break;
      }
    },
    [playerState, prevIndex, nextIndex, onChangeIndex, seekBy, togglePlay, revealOsd],
  );

  const handleKey = useCallback(
    (key: KuriKey) => {
      if (key === 'Back') {
        onBack();
        return;
      }

      if (errorCode !== null) {
        if (key === 'ArrowLeft') setErrIdx((i) => Math.max(0, i - 1));
        else if (key === 'ArrowRight') setErrIdx((i) => Math.min(2, i + 1));
        else if (key === 'Enter') {
          if (errIdx === 0) setReloadNonce((n) => n + 1);
          else if (errIdx === 1) onChangeIndex(nextIndex);
          else onBack();
        }
        return;
      }

      if (endCountdown !== null) {
        if (key === 'ArrowLeft') setEndIdx((i) => Math.max(0, i - 1));
        else if (key === 'ArrowRight') setEndIdx((i) => Math.min(2, i + 1));
        else if (key === 'Enter') {
          if (endIdx === 0 && nextVideo) onChangeIndex(nextIndex);
          else if (endIdx === 1) replayCurrent();
          else onBack();
        }
        return;
      }

      if (key === 'MediaPlayPause') {
        togglePlay();
        return;
      }
      if (key === 'MediaTrackNext') {
        onChangeIndex(nextIndex);
        return;
      }
      if (key === 'MediaTrackPrevious') {
        onChangeIndex(prevIndex);
        return;
      }
      if (key === 'MediaRewind') {
        seekBy(-10);
        return;
      }
      if (key === 'MediaFastForward') {
        seekBy(10);
        return;
      }

      // Hidden OSD shortcut keys
      if (!osdVisible) {
        if (key === 'Enter') {
          togglePlay();
        } else if (key === 'ArrowLeft') {
          seekBy(-10);
        } else if (key === 'ArrowRight') {
          seekBy(10);
        } else if (key === 'ArrowUp' || key === 'ArrowDown') {
          revealOsd(playerState === STATE_PLAYING);
        }
        return;
      }

      // OSD visible navigation
      if (playerState === STATE_PLAYING) {
        scheduleHideOsd();
      }

      if (key === 'ArrowLeft') {
        if (osdZone === 'top') setTopIdx((i) => Math.max(0, i - 1));
        else if (osdZone === 'controls') setCtrlIdx((i) => Math.max(0, i - 1));
        else setUpNextIdx((i) => Math.max(0, i - 1));
        return;
      }

      if (key === 'ArrowRight') {
        if (osdZone === 'top') setTopIdx((i) => Math.min(1, i + 1));
        else if (osdZone === 'controls') setCtrlIdx((i) => Math.min(5, i + 1));
        else setUpNextIdx((i) => Math.min(upNextEntries.length - 1, i + 1));
        return;
      }

      if (key === 'ArrowUp') {
        if (osdZone === 'upnext') setOsdZone('controls');
        else if (osdZone === 'controls') setOsdZone('top');
        return;
      }

      if (key === 'ArrowDown') {
        if (osdZone === 'top') setOsdZone('controls');
        else if (osdZone === 'controls' && upNextEntries.length > 0) {
          setOsdZone('upnext');
        }
        return;
      }

      if (key === 'Enter') {
        if (osdZone === 'top') {
          if (topIdx === 0) onBack();
          else onToggleEyeCare();
        } else if (osdZone === 'controls') {
          activateControl(ctrlIdx);
        } else if (upNextEntries[upNextIdx]) {
          onChangeIndex(upNextEntries[upNextIdx].idx);
        }
      }
    },
    [
      onBack,
      errorCode,
      errIdx,
      endCountdown,
      endIdx,
      nextVideo,
      nextIndex,
      prevIndex,
      onChangeIndex,
      replayCurrent,
      togglePlay,
      seekBy,
      osdVisible,
      osdZone,
      topIdx,
      ctrlIdx,
      upNextIdx,
      upNextEntries,
      playerState,
      revealOsd,
      scheduleHideOsd,
      onToggleEyeCare,
      activateControl,
    ],
  );

  useRemoteKeys(handleKey, 'player');

  const isPlaying = playerState === STATE_PLAYING;
  const isPaused = playerState === STATE_PAUSED;
  const showOverlay = osdVisible || isPaused || endCountdown !== null || errorCode !== null;
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const p = playerRef.current;
    if (!p || !readyRef.current || duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const target = ratio * duration;
    try {
      p.seekTo(target, true);
      setCurrentTime(target);
      revealOsd(isPlaying);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="player-screen">
      {/* YouTube IFrame host (pointer-events disabled via CSS & JS) */}
      <div ref={playerMountRef} className="player-iframe-host" />

      {/* Solid pause backdrop to completely mask YouTube's pause recommendations */}
      {isPaused && endCountdown === null && errorCode === null && (
        <div className="pause-backdrop" aria-hidden="true">
          <img src={video.thumbnail} alt="" className="pause-backdrop-img" />
          <div className="pause-backdrop-scrim" />
        </div>
      )}

      {/* Fullscreen protective shield preventing taps on YouTube logo/links */}
      <div
        className="player-shield"
        onClick={() => {
          if (endCountdown !== null || errorCode !== null) return;
          if (isPaused) {
            revealOsd(false);
          } else if (osdVisible) {
            clearHideTimer();
            setOsdVisible(false);
          } else {
            revealOsd(true);
          }
        }}
      />

      {/* Seek feedback badge */}
      {seekBadge && <div className="seek-badge">{seekBadge}</div>}

      {/* Error State Overlay */}
      {errorCode !== null && (
        <div className="player-modal-overlay">
          <div className="player-modal-card">
            <AlertCircle size={48} className="modal-icon-warn" />
            <h2>Video này tạm chưa phát được</h2>
            <p>Bé có thể bấm thử lại hoặc chuyển sang video tiếp theo nhé.</p>
            <div className="modal-actions">
              <button
                type="button"
                className={`modal-btn is-primary ${errIdx === 0 ? 'is-focused' : ''}`}
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                <RotateCcw size={20} />
                <span>Thử lại</span>
              </button>
              <button
                type="button"
                className={`modal-btn ${errIdx === 1 ? 'is-focused' : ''}`}
                onClick={() => onChangeIndex(nextIndex)}
              >
                <SkipForward size={20} />
                <span>Video tiếp theo</span>
              </button>
              <button
                type="button"
                className={`modal-btn ${errIdx === 2 ? 'is-focused' : ''}`}
                onClick={onBack}
              >
                <ArrowLeft size={20} />
                <span>Quay lại</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* End-of-video Countdown Overlay (blocks YouTube end-screen recommendations) */}
      {endCountdown !== null && errorCode === null && (
        <div className="player-modal-overlay">
          <div className="player-modal-card">
            {nextVideo ? (
              <>
                <span className="countdown-label">Tiếp theo sau {endCountdown} giây...</span>
                <img
                  src={nextVideo.thumbnail}
                  alt={nextVideo.title}
                  className="countdown-thumb"
                />
                <h2 className="countdown-title">{nextVideo.title}</h2>
                <div className="modal-actions">
                  <button
                    type="button"
                    className={`modal-btn is-primary ${endIdx === 0 ? 'is-focused' : ''}`}
                    onClick={() => onChangeIndex(nextIndex)}
                  >
                    <Play size={20} fill="currentColor" />
                    <span>Xem ngay</span>
                  </button>
                  <button
                    type="button"
                    className={`modal-btn ${endIdx === 1 ? 'is-focused' : ''}`}
                    onClick={replayCurrent}
                  >
                    <RotateCcw size={20} />
                    <span>Xem lại</span>
                  </button>
                  <button
                    type="button"
                    className={`modal-btn ${endIdx === 2 ? 'is-focused' : ''}`}
                    onClick={onBack}
                  >
                    <ArrowLeft size={20} />
                    <span>Danh sách</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2>Đã xem hết video rồi!</h2>
                <div className="modal-actions">
                  <button
                    type="button"
                    className={`modal-btn is-primary ${endIdx === 1 ? 'is-focused' : ''}`}
                    onClick={replayCurrent}
                  >
                    <RotateCcw size={20} />
                    <span>Xem lại</span>
                  </button>
                  <button
                    type="button"
                    className={`modal-btn ${endIdx === 2 ? 'is-focused' : ''}`}
                    onClick={onBack}
                  >
                    <ArrowLeft size={20} />
                    <span>Quay lại</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Custom OSD Controls */}
      {showOverlay && endCountdown === null && errorCode === null && (
        <div
          className="player-osd"
          onClick={(e) => {
            e.stopPropagation();
            if (isPlaying) scheduleHideOsd();
          }}
        >
          {/* Top Bar */}
          <div className="osd-top">
            <button
              type="button"
              className={`osd-pill-btn ${osdZone === 'top' && topIdx === 0 ? 'is-focused' : ''}`}
              onClick={onBack}
            >
              <ArrowLeft size={22} />
              <span>Quay lại</span>
            </button>

            <div className="osd-title-wrap">
              <div className="osd-title">{video.title}</div>
              <div className="osd-channel">{video.channelName}</div>
            </div>

            <button
              type="button"
              className={`osd-pill-btn ${eyeCare ? 'is-active' : ''} ${
                osdZone === 'top' && topIdx === 1 ? 'is-focused' : ''
              }`}
              onClick={onToggleEyeCare}
            >
              {eyeCare ? <Eye size={20} /> : <EyeOff size={20} />}
              <span>Dịu mắt</span>
            </button>
          </div>

          {/* Bottom Controls */}
          <div className="osd-bottom">
            <div className="osd-progress-row">
              <span className="osd-time">{formatTime(currentTime)}</span>
              <div className="osd-progress-track" onClick={handleProgressClick}>
                <div className="osd-progress-fill" style={{ width: `${progressPct}%` }} />
                <div className="osd-progress-thumb" style={{ left: `${progressPct}%` }} />
              </div>
              <span className="osd-time">{formatTime(duration)}</span>
            </div>

            <div className="osd-controls-row">
              <button
                type="button"
                className={`ctrl-btn ${osdZone === 'controls' && ctrlIdx === 0 ? 'is-focused' : ''}`}
                onClick={() => activateControl(0)}
                aria-label="Video trước"
              >
                <SkipBack size={26} />
              </button>

              <button
                type="button"
                className={`ctrl-btn ${osdZone === 'controls' && ctrlIdx === 1 ? 'is-focused' : ''}`}
                onClick={() => activateControl(1)}
                aria-label="Tua lùi 10 giây"
              >
                <RotateCcw size={24} />
                <span className="ctrl-sub">-10s</span>
              </button>

              <button
                type="button"
                className={`ctrl-btn is-primary ${
                  osdZone === 'controls' && ctrlIdx === 2 ? 'is-focused' : ''
                }`}
                onClick={() => activateControl(2)}
                aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
              >
                {isPlaying ? (
                  <Pause size={34} fill="currentColor" />
                ) : (
                  <Play size={34} fill="currentColor" />
                )}
              </button>

              <button
                type="button"
                className={`ctrl-btn ${osdZone === 'controls' && ctrlIdx === 3 ? 'is-focused' : ''}`}
                onClick={() => activateControl(3)}
                aria-label="Tua tới 10 giây"
              >
                <RotateCw size={24} />
                <span className="ctrl-sub">+10s</span>
              </button>

              <button
                type="button"
                className={`ctrl-btn ${osdZone === 'controls' && ctrlIdx === 4 ? 'is-focused' : ''}`}
                onClick={() => activateControl(4)}
                aria-label="Video tiếp theo"
              >
                <SkipForward size={26} />
              </button>

              <button
                type="button"
                className={`ctrl-btn ${repeatOne ? 'is-active' : ''} ${
                  osdZone === 'controls' && ctrlIdx === 5 ? 'is-focused' : ''
                }`}
                onClick={() => activateControl(5)}
                aria-label="Lặp lại 1 video"
              >
                <Repeat size={22} />
                <span className="ctrl-sub">{repeatOne ? 'Lặp' : 'Tự next'}</span>
              </button>
            </div>

            {upNextEntries.length > 0 && (
              <div className="upnext-section">
                <div className="upnext-label">Tiếp theo trong danh sách</div>
                <div className="upnext-strip">
                  {upNextEntries.map(({ item, idx }, pos) => {
                    const focused = osdZone === 'upnext' && upNextIdx === pos;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          upNextRefs.current[pos] = el;
                        }}
                        type="button"
                        className={`upnext-card ${focused ? 'is-focused' : ''}`}
                        onClick={() => onChangeIndex(idx)}
                      >
                        <img
                          src={item.thumbnail}
                          alt={item.title}
                          className="upnext-thumb"
                        />
                        <div className="upnext-title">{item.title}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
