import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Eye, EyeOff, Play, RefreshCw, Sparkles } from 'lucide-react';
import { useRemoteKeys } from '../hooks/useRemoteKeys';
import type { UpdateAvailability } from '../services/updater';
import type { GroupTab, KuriKey, VideoItem } from '../types/kuritube';

interface HomeScreenProps {
  appTitle: string;
  groups: GroupTab[];
  videos: VideoItem[];
  selectedGroupId: string;
  eyeCare: boolean;
  refreshing: boolean;
  availableUpdate: UpdateAvailability | null;
  modalOpen: boolean;
  onSelectGroup: (groupId: string) => void;
  onSelectVideo: (videoIndex: number) => void;
  onToggleEyeCare: () => void;
  onRefresh: () => void;
  onOpenUpdateModal: () => void;
}

type FocusZone = 'header' | 'groups' | 'grid';

export function HomeScreen({
  appTitle,
  groups,
  videos,
  selectedGroupId,
  eyeCare,
  refreshing,
  availableUpdate,
  modalOpen,
  onSelectGroup,
  onSelectVideo,
  onToggleEyeCare,
  onRefresh,
  onOpenUpdateModal,
}: HomeScreenProps) {
  const showGroups = groups.length > 2;
  const headerCount = availableUpdate ? 3 : 2;
  const eyeCareBtnIdx = availableUpdate ? 1 : 0;
  const refreshBtnIdx = availableUpdate ? 2 : 1;

  const [zone, setZone] = useState<FocusZone>(videos.length > 0 ? 'grid' : 'header');
  const [headerIdx, setHeaderIdx] = useState(refreshBtnIdx);
  const [groupIdx, setGroupIdx] = useState(0);
  const [gridIdx, setGridIdx] = useState(0);

  const headerRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const groupRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const idx = groups.findIndex((g) => g.id === selectedGroupId);
    if (idx >= 0) setGroupIdx(idx);
  }, [groups, selectedGroupId]);

  useEffect(() => {
    setHeaderIdx((i) => Math.min(i, headerCount - 1));
  }, [headerCount]);

  useEffect(() => {
    if (videos.length === 0) {
      setGridIdx(0);
      if (zone === 'grid') setZone('header');
    } else if (gridIdx >= videos.length) {
      setGridIdx(videos.length - 1);
    }
  }, [videos.length, gridIdx, zone]);

  // Scroll focused element smoothly into view on TV
  useEffect(() => {
    let el: HTMLElement | null = null;
    if (zone === 'header') el = headerRefs.current[headerIdx] ?? null;
    else if (zone === 'groups') el = groupRefs.current[groupIdx] ?? null;
    else el = cardRefs.current[gridIdx] ?? null;

    if (el) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }
  }, [zone, headerIdx, groupIdx, gridIdx]);

  const measureColumns = useCallback((): number => {
    const els = cardRefs.current.slice(0, videos.length).filter(Boolean) as HTMLButtonElement[];
    if (els.length <= 1) return 1;
    const firstTop = els[0].offsetTop;
    let cols = 0;
    for (const el of els) {
      if (Math.abs(el.offsetTop - firstTop) <= 8) cols += 1;
      else break;
    }
    return Math.max(1, cols);
  }, [videos.length]);

  const handleKey = useCallback(
    (key: KuriKey) => {
      if (modalOpen) return;

      if (key === 'ArrowLeft') {
        if (zone === 'header') {
          setHeaderIdx((i) => Math.max(0, i - 1));
        } else if (zone === 'groups') {
          setGroupIdx((i) => Math.max(0, i - 1));
        } else if (zone === 'grid') {
          setGridIdx((i) => Math.max(0, i - 1));
        }
        return;
      }

      if (key === 'ArrowRight') {
        if (zone === 'header') {
          setHeaderIdx((i) => Math.min(headerCount - 1, i + 1));
        } else if (zone === 'groups') {
          setGroupIdx((i) => Math.min(groups.length - 1, i + 1));
        } else if (zone === 'grid') {
          setGridIdx((i) => Math.min(videos.length - 1, i + 1));
        }
        return;
      }

      if (key === 'ArrowUp') {
        if (zone === 'grid') {
          const cols = measureColumns();
          if (gridIdx - cols >= 0) {
            setGridIdx(gridIdx - cols);
          } else {
            setZone(showGroups ? 'groups' : 'header');
          }
        } else if (zone === 'groups') {
          setZone('header');
        }
        return;
      }

      if (key === 'ArrowDown') {
        if (zone === 'header') {
          if (showGroups) setZone('groups');
          else if (videos.length > 0) setZone('grid');
        } else if (zone === 'groups') {
          if (videos.length > 0) setZone('grid');
        } else if (zone === 'grid') {
          const cols = measureColumns();
          if (gridIdx + cols < videos.length) {
            setGridIdx(gridIdx + cols);
          } else if (gridIdx < videos.length - 1) {
            setGridIdx(videos.length - 1);
          }
        }
        return;
      }

      if (key === 'Enter') {
        if (zone === 'header') {
          if (availableUpdate && headerIdx === 0) onOpenUpdateModal();
          else if (headerIdx === eyeCareBtnIdx) onToggleEyeCare();
          else onRefresh();
        } else if (zone === 'groups') {
          const group = groups[groupIdx];
          if (group) {
            onSelectGroup(group.id);
            setGridIdx(0);
          }
        } else if (zone === 'grid' && videos[gridIdx]) {
          onSelectVideo(gridIdx);
        }
      }
    },
    [
      modalOpen,
      zone,
      headerIdx,
      headerCount,
      eyeCareBtnIdx,
      availableUpdate,
      groupIdx,
      gridIdx,
      groups,
      videos,
      showGroups,
      measureColumns,
      onOpenUpdateModal,
      onToggleEyeCare,
      onRefresh,
      onSelectGroup,
      onSelectVideo,
    ],
  );

  useRemoteKeys(handleKey, 'home');

  const gridClassName = useMemo(() => {
    if (videos.length === 1) return 'video-grid is-single';
    if (videos.length === 2) return 'video-grid is-pair';
    return 'video-grid';
  }, [videos.length]);

  return (
    <div className="home-screen">
      <header className="home-header">
        <div className="brand">
          <div className="brand-badge">
            <img src="./kuri-logo.png" alt="KuriTube" className="brand-avatar" />
            <span className="brand-play-dot" aria-hidden="true">
              <Play size={11} fill="currentColor" strokeWidth={2.4} />
            </span>
          </div>
          <div className="brand-text">
            <h1 className="brand-title">{appTitle}</h1>
            <span className="video-count-pill">
              <Sparkles size={13} />
              {videos.length} video
              {refreshing && <span className="sync-dot" aria-label="Đang cập nhật" />}
            </span>
          </div>
        </div>

        <div className="header-actions">
          {availableUpdate && (
            <button
              ref={(el) => {
                headerRefs.current[0] = el;
              }}
              type="button"
              className={`icon-pill-btn is-update ${
                zone === 'header' && headerIdx === 0 ? 'is-focused' : ''
              }`}
              onClick={() => {
                setZone('header');
                setHeaderIdx(0);
                onOpenUpdateModal();
              }}
              aria-label={`Cập nhật phiên bản mới v${availableUpdate.remote.versionName}`}
            >
              <Download size={20} />
              <span>Bản mới v{availableUpdate.remote.versionName}</span>
            </button>
          )}

          <button
            ref={(el) => {
              headerRefs.current[eyeCareBtnIdx] = el;
            }}
            type="button"
            className={`icon-pill-btn ${eyeCare ? 'is-active' : ''} ${
              zone === 'header' && headerIdx === eyeCareBtnIdx ? 'is-focused' : ''
            }`}
            onClick={() => {
              setZone('header');
              setHeaderIdx(eyeCareBtnIdx);
              onToggleEyeCare();
            }}
            aria-label="Chế độ dịu mắt"
          >
            {eyeCare ? <Eye size={20} /> : <EyeOff size={20} />}
            <span>Dịu mắt</span>
          </button>

          <button
            ref={(el) => {
              headerRefs.current[refreshBtnIdx] = el;
            }}
            type="button"
            className={`icon-pill-btn ${
              zone === 'header' && headerIdx === refreshBtnIdx ? 'is-focused' : ''
            }`}
            onClick={() => {
              setZone('header');
              setHeaderIdx(refreshBtnIdx);
              onRefresh();
            }}
            aria-label="Cập nhật danh sách"
          >
            <RefreshCw size={20} className={refreshing ? 'spin' : ''} />
            <span>Cập nhật</span>
          </button>
        </div>
      </header>

      {showGroups && (
        <nav className="group-bar" aria-label="Nhóm video">
          {groups.map((group, idx) => {
            const active = group.id === selectedGroupId;
            const focused = zone === 'groups' && groupIdx === idx;
            return (
              <button
                key={group.id}
                ref={(el) => {
                  groupRefs.current[idx] = el;
                }}
                type="button"
                className={`group-chip ${active ? 'is-active' : ''} ${
                  focused ? 'is-focused' : ''
                }`}
                onClick={() => {
                  setZone('groups');
                  setGroupIdx(idx);
                  onSelectGroup(group.id);
                  setGridIdx(0);
                }}
              >
                {group.icon && <span className="group-icon">{group.icon}</span>}
                <span>{group.name}</span>
                <span className="group-count">{group.count}</span>
              </button>
            );
          })}
        </nav>
      )}

      <main className="home-content">
        {videos.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">📺</div>
            <h2>Chưa có video nào</h2>
            <p>Bấm &ldquo;Cập nhật&rdquo; để tải lại danh sách từ GitHub nhé.</p>
          </div>
        ) : (
          <div className={gridClassName}>
            {videos.map((video, idx) => {
              const focused = zone === 'grid' && gridIdx === idx;
              return (
                <button
                  key={video.id}
                  ref={(el) => {
                    cardRefs.current[idx] = el;
                  }}
                  type="button"
                  className={`video-card ${focused ? 'is-focused' : ''}`}
                  onClick={() => {
                    setZone('grid');
                    setGridIdx(idx);
                    onSelectVideo(idx);
                  }}
                >
                  <div className="video-thumb-wrap">
                    <img
                      src={video.thumbnail}
                      alt={video.title}
                      className="video-thumb"
                      loading="eager"
                      decoding="async"
                    />
                    {video.durationText && (
                      <span className="video-duration-badge">{video.durationText}</span>
                    )}
                    <div className="video-play-badge" aria-hidden="true">
                      <Play size={26} fill="currentColor" strokeWidth={1.8} />
                    </div>
                  </div>
                  <div className="video-meta">
                    <div className="video-title">{video.title}</div>
                    <div className="video-channel">{video.channelName}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
