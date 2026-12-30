import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, ShieldAlert, X } from 'lucide-react';
import { useRemoteKeys } from '../hooks/useRemoteKeys';
import {
  startAppUpdate,
  type DownloadProgress,
  type UpdateAvailability,
} from '../services/updater';
import type { KuriKey } from '../types/kuritube';

interface UpdateModalProps {
  update: UpdateAvailability;
  onClose: () => void;
}

type ModalPhase = 'idle' | 'downloading' | 'needs_permission' | 'installing' | 'error';

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateModal({ update, onClose }: UpdateModalProps) {
  const [phase, setPhase] = useState<ModalPhase>('idle');
  const [progress, setProgress] = useState<DownloadProgress>({
    percent: 0,
    downloadedBytes: 0,
    totalBytes: 0,
  });
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [focusIdx, setFocusIdx] = useState<number>(0);

  useEffect(() => {
    setFocusIdx(0);
  }, [phase]);

  const runUpdate = useCallback(async () => {
    setPhase('downloading');
    setProgress({ percent: 0, downloadedBytes: 0, totalBytes: 0 });
    setErrorMsg('');
    try {
      const result = await startAppUpdate(update.remote.apkUrl, (p) => {
        setProgress(p);
      });
      if (result.status === 'needs_permission') {
        setPhase('needs_permission');
      } else {
        setPhase('installing');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Chưa tải được bản cập nhật. Hãy thử lại nhé.',
      );
      setPhase('error');
    }
  }, [update.remote.apkUrl]);

  const handleKey = useCallback(
    (key: KuriKey) => {
      if (key === 'Back') {
        if (phase !== 'downloading') {
          onClose();
        }
        return;
      }

      if (phase === 'downloading') {
        return;
      }

      if (phase === 'installing') {
        if (key === 'Enter') {
          onClose();
        }
        return;
      }

      if (key === 'ArrowLeft') {
        setFocusIdx(0);
      } else if (key === 'ArrowRight') {
        setFocusIdx(1);
      } else if (key === 'Enter') {
        if (focusIdx === 0) {
          void runUpdate();
        } else {
          onClose();
        }
      }
    },
    [phase, focusIdx, onClose, runUpdate],
  );

  useRemoteKeys(handleKey, 'home');

  return (
    <div
      className="update-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Cập nhật KuriTube"
      onClick={() => {
        if (phase !== 'downloading') onClose();
      }}
    >
      <div className="update-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="update-modal-icon">
          {phase === 'error' ? (
            <AlertCircle size={40} className="update-icon-coral" />
          ) : phase === 'needs_permission' ? (
            <ShieldAlert size={40} className="update-icon-gold" />
          ) : phase === 'installing' ? (
            <CheckCircle2 size={40} className="update-icon-green" />
          ) : (
            <Download size={40} className="update-icon-coral" />
          )}
        </div>

        <h2 className="update-modal-title">Đã có KuriTube v{update.remote.versionName}</h2>
        <div className="update-modal-version">
          Phiên bản hiện tại: v{update.current.versionName}
        </div>

        {phase === 'idle' && (
          <>
            {update.remote.notes && (
              <p className="update-modal-notes">{update.remote.notes}</p>
            )}
            <div className="update-modal-actions">
              <button
                type="button"
                className={`modal-btn is-primary ${focusIdx === 0 ? 'is-focused' : ''}`}
                onClick={() => void runUpdate()}
              >
                <Download size={20} />
                <span>Cập nhật ngay</span>
              </button>
              <button
                type="button"
                className={`modal-btn ${focusIdx === 1 ? 'is-focused' : ''}`}
                onClick={onClose}
              >
                <X size={20} />
                <span>Để sau</span>
              </button>
            </div>
          </>
        )}

        {phase === 'downloading' && (
          <div className="update-progress-wrap">
            <div className="update-progress-text">
              Đang tải bản cập nhật... <strong>{progress.percent}%</strong>
            </div>
            <div className="update-progress-track">
              <div
                className="update-progress-fill"
                style={{ width: `${Math.max(4, progress.percent)}%` }}
              />
            </div>
            <div className="update-progress-bytes">
              {formatMb(progress.downloadedBytes)}
              {progress.totalBytes > 0 ? ` / ${formatMb(progress.totalBytes)}` : ''}
            </div>
          </div>
        )}

        {phase === 'needs_permission' && (
          <>
            <p className="update-modal-notes">
              Hãy bật <strong>&ldquo;Cho phép từ nguồn này&rdquo;</strong> cho KuriTube
              trong phần Cài đặt vừa mở, rồi bấm <strong>&ldquo;Thử cài lại&rdquo;</strong>{' '}
              nhé!
            </p>
            <div className="update-modal-actions">
              <button
                type="button"
                className={`modal-btn is-primary ${focusIdx === 0 ? 'is-focused' : ''}`}
                onClick={() => void runUpdate()}
              >
                <Download size={20} />
                <span>Thử cài lại</span>
              </button>
              <button
                type="button"
                className={`modal-btn ${focusIdx === 1 ? 'is-focused' : ''}`}
                onClick={onClose}
              >
                <span>Đóng</span>
              </button>
            </div>
          </>
        )}

        {phase === 'installing' && (
          <>
            <p className="update-modal-notes">
              Đang mở trình cài đặt Android... Hãy bấm <strong>Cập nhật / Cài đặt</strong>{' '}
              trên hộp thoại nhé!
            </p>
            <div className="update-modal-actions">
              <button
                type="button"
                className="modal-btn is-primary is-focused"
                onClick={onClose}
              >
                <span>Đóng</span>
              </button>
            </div>
          </>
        )}

        {phase === 'error' && (
          <>
            <p className="update-modal-notes is-error">{errorMsg}</p>
            <div className="update-modal-actions">
              <button
                type="button"
                className={`modal-btn is-primary ${focusIdx === 0 ? 'is-focused' : ''}`}
                onClick={() => void runUpdate()}
              >
                <Download size={20} />
                <span>Thử lại</span>
              </button>
              <button
                type="button"
                className={`modal-btn ${focusIdx === 1 ? 'is-focused' : ''}`}
                onClick={onClose}
              >
                <span>Đóng</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
