import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { HomeScreen } from './components/HomeScreen';
import { VideoPlayer } from './components/VideoPlayer';
import { EYECARE_KEY } from './config';
import { loadCachedCatalog, refreshCatalog } from './services/catalog';
import type { CatalogState } from './types/kuritube';

export function App() {
  const [catalog, setCatalog] = useState<CatalogState>(() => loadCachedCatalog());
  const [selectedGroupId, setSelectedGroupId] = useState<string>('all');
  const [activeVideoIndex, setActiveVideoIndex] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [eyeCare, setEyeCare] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(EYECARE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const toastTimerRef = useRef<number | null>(null);
  const activeVideoRef = useRef<number | null>(activeVideoIndex);
  useEffect(() => {
    activeVideoRef.current = activeVideoIndex;
  }, [activeVideoIndex]);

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
        const next = await refreshCatalog();
        setCatalog(next);
        if (manual) {
          showToast(
            next.source === 'remote'
              ? 'Đã cập nhật danh sách'
              : 'Đang dùng danh sách đã lưu',
          );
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

  // Silent background refresh on startup
  useEffect(() => {
    void syncCatalog(false);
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
      if (activeVideoRef.current !== null) {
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
    if (selectedGroupId === 'all') return catalog.videos;
    return catalog.videos.filter((v) => v.groupId === selectedGroupId);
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
          onSelectGroup={(id) => {
            setSelectedGroupId(id);
            setActiveVideoIndex(null);
          }}
          onSelectVideo={(idx) => setActiveVideoIndex(idx)}
          onToggleEyeCare={toggleEyeCare}
          onRefresh={() => void syncCatalog(true)}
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

      {toast && <div className="toast-banner">{toast}</div>}
      {eyeCare && <div className="eyecare-overlay" aria-hidden="true" />}
    </div>
  );
}

export default App;
