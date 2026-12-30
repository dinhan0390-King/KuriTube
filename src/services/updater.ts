import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { REMOTE_VERSION_URL } from '../config';
import { fetchText } from './http';

export interface AppVersionInfo {
  versionCode: number;
  versionName: string;
}

export interface RemoteVersionInfo {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  notes?: string;
}

export interface DownloadProgress {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
}

export interface UpdateAvailability {
  current: AppVersionInfo;
  remote: RemoteVersionInfo;
}

export interface DownloadAndInstallResult {
  status: 'needs_permission' | 'installing';
}

interface AppUpdaterPluginInterface {
  getAppVersion(): Promise<AppVersionInfo>;
  canRequestPackageInstalls(): Promise<{ granted: boolean }>;
  openInstallPermissionSettings(): Promise<{ opened: boolean }>;
  cleanupOldUpdate(): Promise<{ cleaned: boolean }>;
  downloadAndInstall(options: { url: string }): Promise<DownloadAndInstallResult>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (progress: DownloadProgress) => void,
  ): Promise<PluginListenerHandle>;
}

const AppUpdater = registerPlugin<AppUpdaterPluginInterface>('AppUpdater');

export async function cleanupOldApk(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await AppUpdater.cleanupOldUpdate();
  } catch {
    // Ignore cleanup errors
  }
}

export async function checkForAppUpdate(): Promise<UpdateAvailability | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const current = await AppUpdater.getAppVersion();
    const raw = await fetchText(`${REMOTE_VERSION_URL}?t=${Date.now()}`, 10000);
    const parsed = JSON.parse(raw) as Partial<RemoteVersionInfo>;
    if (
      !parsed ||
      typeof parsed.versionCode !== 'number' ||
      typeof parsed.versionName !== 'string' ||
      typeof parsed.apkUrl !== 'string' ||
      !parsed.apkUrl.startsWith('https://')
    ) {
      return null;
    }

    if (parsed.versionCode > current.versionCode) {
      return {
        current,
        remote: {
          versionCode: parsed.versionCode,
          versionName: parsed.versionName,
          apkUrl: parsed.apkUrl,
          notes: parsed.notes,
        },
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function startAppUpdate(
  apkUrl: string,
  onProgress: (progress: DownloadProgress) => void,
): Promise<DownloadAndInstallResult> {
  const handle = await AppUpdater.addListener('downloadProgress', onProgress);
  try {
    return await AppUpdater.downloadAndInstall({ url: apkUrl });
  } finally {
    await handle.remove();
  }
}
