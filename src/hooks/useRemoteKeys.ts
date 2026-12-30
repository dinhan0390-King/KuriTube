import { useEffect, useRef } from 'react';
import type { KuriKey } from '../types/kuritube';

declare global {
  interface Window {
    __kuriHandleKey?: (key: KuriKey) => void;
  }
}

export function useRemoteKeys(
  handler: (key: KuriKey) => void,
  mode: 'home' | 'player',
): void {
  const handlerRef = useRef(handler);
  const modeRef = useRef(mode);
  const lastKeyRef = useRef<{ key: KuriKey; time: number } | null>(null);

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const dispatch = (key: KuriKey) => {
      const now = Date.now();
      const prev = lastKeyRef.current;
      if (prev && prev.key === key && now - prev.time < 40) {
        return;
      }
      lastKeyRef.current = { key, time: now };
      document.body.classList.add('tv-mode');
      handlerRef.current(key);
    };

    window.__kuriHandleKey = dispatch;

    const onKeyDown = (event: KeyboardEvent) => {
      let mapped: KuriKey | null = null;
      switch (event.key) {
        case 'ArrowUp':
        case 'ArrowDown':
        case 'ArrowLeft':
        case 'ArrowRight':
        case 'Enter':
        case 'MediaPlayPause':
        case 'MediaTrackNext':
        case 'MediaTrackPrevious':
          mapped = event.key;
          break;
        case ' ':
          mapped = modeRef.current === 'player' ? 'MediaPlayPause' : 'Enter';
          break;
        case 'Escape':
        case 'Backspace':
          mapped = 'Back';
          break;
        case 'MediaRewind':
        case 'Rewind':
          mapped = 'MediaRewind';
          break;
        case 'MediaFastForward':
        case 'FastForward':
          mapped = 'MediaFastForward';
          break;
        default:
          break;
      }

      if (mapped) {
        event.preventDefault();
        dispatch(mapped);
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        document.body.classList.remove('tv-mode');
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, true);

    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      if (window.__kuriHandleKey === dispatch) {
        delete window.__kuriHandleKey;
      }
    };
  }, []);
}
