import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { HomeScreen } from './components/HomeScreen';
import { UpdateModal } from './components/UpdateModal';
import { VideoPlayer } from './components/VideoPlayer';
import { EYECARE_KEY } from './config';
import { loadCachedCatalog, refreshCatalog } from './services/catalog';
import {
  checkForAppUpdate,
  cleanupOldApk,
  type UpdateAvailability,
} from './services/updater';
import type { CatalogState } from './types/kuritube';

export function App() {
  const [catalog, setCatalog] = useState<CatalogState>(() => loadCachedCatalog());
  const [selectedGroupId, setSelectedGroupId] = useState<string>('all');
  const [activeVideoIndex, setActiveVideoIndex] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateAvailability | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [eyeCare, setEyeCare] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(EYECARE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const toastTimerRef = useRef<number | null>(null);
  const lastSyncAtRef = useRef<number>(0);
  const activeVideoRef = useRef<number | null>(activeVideoIndex);
  const updateModalOpenRef = useRef<boolean>(updateModalOpen);

  useEffect(() => {
    activeVideoRef.current = activeVideoIndex;
  }, [activeVideoIndex]);

  useEffect(() => {
    updateModalOpenRef.current = updateModalOpen;
  }, [updateModalOpen]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const syncCatalog = useCallback(
    async (manual: boolean) => {
      setRefreshing(true);
      try {
        const [next, updateInfo] = await Promise.all([
          refreshCatalog(),
          checkForAppUpdate(),
        ]);
        setCatalog(next);
        setAvailableUpdate(updateInfo);
        lastSyncAtRef.current = Date.now();
        if (manual) {
          if (updateInfo) {
            showToast(`Đã có KuriTube v${updateInfo.remote.versionName}!`);
          } else {
            showToast(
              next.source === 'remote'
                ? 'Đã cập nhật danh sách'
                : 'Đang dùng danh sách đã lưu',
            );
          }
        }
      } catch {
        if (manual) {
          showToast('Chưa tải được danh sách mới');
        }
      } finally {
        setRefreshing(false);
      }
    },
    [showToast],
  );

  // Silent cleanup & background refresh + update check on startup
  useEffect(() => {
    void cleanupOldApk();
    void syncCatalog(false);
  }, [syncCatalog]);

  // Auto-refresh daily when TV/Tablet stays awake or resumes from background
  useEffect(() => {
    const STALE_MS = 60 * 60 * 1000; // 1 hour
    const TIMER_MS = 6 * 60 * 60 * 1000; // 6 hours

    const maybeRefresh = () => {
      if (Date.now() - lastSyncAtRef.current > STALE_MS) {
        void syncCatalog(false);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        maybeRefresh();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(() => {
      void syncCatalog(false);
    }, TIMER_MS);

    let removeAppState: (() => void) | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          maybeRefresh();
        }
      }).then((handle) => {
        removeAppState = () => {
          void handle.remove();
        };
      });
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
      removeAppState?.();
    };
  }, [syncCatalog]);

  // Reset selected group if it disappeared after refresh
  useEffect(() => {
    if (
      selectedGroupId !== 'all' &&
      !catalog.groups.some((g) => g.id === selectedGroupId)
    ) {
      setSelectedGroupId('all');
    }
  }, [catalog.groups, selectedGroupId]);

  // Native Android back button backup handler
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let removeListener: (() => void) | null = null;
    void CapacitorApp.addListener('backButton', () => {
      if (updateModalOpenRef.current) {
        setUpdateModalOpen(false);
      } else if (activeVideoRef.current !== null) {
        setActiveVideoIndex(null);
      } else {
        void CapacitorApp.exitApp();
      }
    }).then((handle) => {
      removeListener = () => {
        void handle.remove();
      };
    });
    return () => {
      removeListener?.();
    };
  }, []);

  const toggleEyeCare = useCallback(() => {
    setEyeCare((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(EYECARE_KEY, next ? '1' : '0');
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const visibleVideos = useMemo(() => {
    if (selectedGroupId !== 'all') {
      return catalog.videos.filter((v) => v.groupId === selectedGroupId);
    }
    // Round-robin interleave across groups so "Tất cả" showcases the newest video from every channel
    const buckets = new Map<string, typeof catalog.videos>();
    for (const v of catalog.videos) {
      let arr = buckets.get(v.groupId);
      if (!arr) {
        arr = [];
        buckets.set(v.groupId, arr);
      }
      arr.push(v);
    }
    const lists = Array.from(buckets.values());
    const result: typeof catalog.videos = [];
    let maxLen = 0;
    for (const list of lists) {
      if (list.length > maxLen) maxLen = list.length;
    }
    for (let i = 0; i < maxLen; i += 1) {
      for (const list of lists) {
        if (i < list.length) {
          result.push(list[i]);
        }
      }
    }
    return result;
  }, [catalog.videos, selectedGroupId]);

  const safeActiveIndex =
    activeVideoIndex !== null && visibleVideos[activeVideoIndex]
      ? activeVideoIndex
      : null;

  return (
    <div className="app-root">
      {safeActiveIndex === null ? (
        <HomeScreen
          appTitle={catalog.appTitle}
          groups={catalog.groups}
          videos={visibleVideos}
          selectedGroupId={selectedGroupId}
          eyeCare={eyeCare}
          refreshing={refreshing}
          availableUpdate={availableUpdate}
          modalOpen={updateModalOpen && availableUpdate !== null}
          onSelectGroup={(id) => {
            setSelectedGroupId(id);
            setActiveVideoIndex(null);
          }}
          onSelectVideo={(idx) => setActiveVideoIndex(idx)}
          onToggleEyeCare={toggleEyeCare}
          onRefresh={() => void syncCatalog(true)}
          onOpenUpdateModal={() => setUpdateModalOpen(true)}
        />
      ) : (
        <VideoPlayer
          videos={visibleVideos}
          currentIndex={safeActiveIndex}
          eyeCare={eyeCare}
          onChangeIndex={(idx) => setActiveVideoIndex(idx)}
          onToggleEyeCare={toggleEyeCare}
          onBack={() => setActiveVideoIndex(null)}
        />
      )}

      {updateModalOpen && availableUpdate && (
        <UpdateModal
          update={availableUpdate}
          onClose={() => setUpdateModalOpen(false)}
        />
      )}

      {toast && <div className="toast-banner">{toast}</div>}
      {eyeCare && <div className="eyecare-overlay" aria-hidden="true" />}
    </div>
  );
}

export default App;
