import { Capacitor, CapacitorHttp } from '@capacitor/core';

export async function fetchText(
  url: string,
  timeoutMs = 12000,
  extraHeaders?: Record<string, string>,
): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    const response = await CapacitorHttp.get({
      url,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      headers: {
        'Cache-Control': 'no-cache',
        'Accept-Language': 'vi,ja;q=0.9,en;q=0.8',
        ...(extraHeaders ?? {}),
      },
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status} for ${url}`);
    }
    if (typeof response.data === 'string') {
      return response.data;
    }
    return JSON.stringify(response.data);
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const targetUrl = import.meta.env.DEV
      ? `/__proxy?url=${encodeURIComponent(url)}`
      : url;
    const response = await fetch(targetUrl, {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} for ${url}`);
    }
    return await response.text();
  } finally {
    window.clearTimeout(timer);
  }
}
