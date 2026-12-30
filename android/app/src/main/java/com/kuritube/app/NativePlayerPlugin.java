package com.kuritube.app;

import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.source.MergingMediaSource;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import androidx.media3.ui.PlayerView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.schabi.newpipe.extractor.MediaFormat;
import org.schabi.newpipe.extractor.NewPipe;
import org.schabi.newpipe.extractor.ServiceList;
import org.schabi.newpipe.extractor.stream.AudioStream;
import org.schabi.newpipe.extractor.stream.StreamInfo;
import org.schabi.newpipe.extractor.stream.VideoStream;

@CapacitorPlugin(name = "NativePlayer")
@OptIn(markerClass = UnstableApi.class)
public class NativePlayerPlugin extends Plugin {

    private static final int MAX_HEIGHT = 1080;
    private static final long PROGRESS_INTERVAL_MS = 400L;
    private static final String DEFAULT_WEB_BG = "#ede8df";
    private static final String STREAM_USER_AGENT =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:153.0) Gecko/20100101 Firefox/153.0";

    private static boolean newPipeInitialized = false;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicInteger loadGeneration = new AtomicInteger(0);

    private ExoPlayer player;
    private PlayerView playerView;
    private boolean active = false;

    private final Runnable progressRunnable = new Runnable() {
        @Override
        public void run() {
            if (!active || player == null) {
                return;
            }
            long posMs = Math.max(0L, player.getCurrentPosition());
            long durMs = player.getDuration();
            JSObject payload = new JSObject();
            payload.put("currentTime", posMs / 1000.0);
            payload.put("duration", durMs != C.TIME_UNSET && durMs > 0 ? durMs / 1000.0 : 0.0);
            notifyListeners("playerProgress", payload);
            mainHandler.postDelayed(this, PROGRESS_INTERVAL_MS);
        }
    };

    @Override
    public void load() {
        super.load();
        synchronized (NativePlayerPlugin.class) {
            if (!newPipeInitialized) {
                NewPipe.init(NewPipeDownloader.getInstance());
                newPipeInitialized = true;
            }
        }
    }

    @PluginMethod
    public void load(PluginCall call) {
        String videoId = call.getString("videoId");
        if (videoId == null || videoId.trim().isEmpty()) {
            call.reject("Thiếu mã videoId.");
            return;
        }
        final String cleanId = videoId.trim();
        final int gen = loadGeneration.incrementAndGet();

        mainHandler.post(() -> {
            ensurePlayerReady();
            active = true;
            if (playerView != null) {
                playerView.setVisibility(View.VISIBLE);
            }
            setWebViewBackground(Color.TRANSPARENT);
            emitState("buffering", null);
            if (player != null) {
                player.stop();
                player.clearMediaItems();
            }
            startProgressLoop();
        });

        executor.execute(() -> {
            try {
                String url = "https://www.youtube.com/watch?v=" + cleanId;
                StreamInfo info = StreamInfo.getInfo(ServiceList.YouTube, url);
                if (gen != loadGeneration.get()) {
                    call.resolve(new JSObject().put("ok", false).put("cancelled", true));
                    return;
                }

                MediaSource mediaSource = buildBestMediaSource(info);
                if (mediaSource == null) {
                    throw new Exception("Không tìm thấy luồng video phù hợp.");
                }

                mainHandler.post(() -> {
                    if (gen != loadGeneration.get()) {
                        return;
                    }
                    ensurePlayerReady();
                    if (player == null) {
                        emitState("error", "Không khởi tạo được trình phát ExoPlayer.");
                        call.reject("Không khởi tạo được trình phát ExoPlayer.");
                        return;
                    }
                    player.setMediaSource(mediaSource);
                    player.prepare();
                    player.setPlayWhenReady(true);
                    startProgressLoop();
                    call.resolve(new JSObject().put("ok", true));
                });
            } catch (Exception e) {
                if (gen != loadGeneration.get()) {
                    return;
                }
                final String msg = e.getMessage() != null ? e.getMessage() : "Lỗi tải luồng video.";
                mainHandler.post(() -> emitState("error", msg));
                call.reject(msg, e);
            }
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        mainHandler.post(() -> {
            if (player != null) {
                player.setPlayWhenReady(true);
                player.play();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        mainHandler.post(() -> {
            if (player != null) {
                player.pause();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        Double seconds = call.getDouble("seconds", 0.0);
        final long targetMs = (long) Math.max(0.0, (seconds != null ? seconds : 0.0) * 1000.0);
        mainHandler.post(() -> {
            if (player != null) {
                player.seekTo(targetMs);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        loadGeneration.incrementAndGet();
        mainHandler.post(() -> {
            active = false;
            stopProgressLoop();
            if (player != null) {
                player.pause();
                player.stop();
                player.clearMediaItems();
            }
            if (playerView != null) {
                playerView.setVisibility(View.GONE);
            }
            setWebViewBackground(Color.parseColor(DEFAULT_WEB_BG));
            call.resolve();
        });
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        mainHandler.post(() -> {
            if (player != null && player.isPlaying()) {
                player.pause();
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        loadGeneration.incrementAndGet();
        active = false;
        stopProgressLoop();
        if (player != null) {
            player.release();
            player = null;
        }
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    private MediaSource buildBestMediaSource(StreamInfo info) {
        OkHttpDataSource.Factory dataSourceFactory =
            new OkHttpDataSource.Factory(NewPipeDownloader.getInstance().getHttpClient())
                .setUserAgent(STREAM_USER_AGENT);

        // Priority 1: Best HD video-only stream (<= 1080p, prefer MP4/H.264) + best audio stream (prefer M4A)
        VideoStream bestVideoOnly = pickBestVideoStream(info.getVideoOnlyStreams());
        AudioStream bestAudio = pickBestAudioStream(info.getAudioStreams());
        if (bestVideoOnly != null && bestAudio != null) {
            ProgressiveMediaSource.Factory factory = new ProgressiveMediaSource.Factory(dataSourceFactory);
            MediaSource videoSrc = factory.createMediaSource(MediaItem.fromUri(Uri.parse(bestVideoOnly.getContent())));
            MediaSource audioSrc = factory.createMediaSource(MediaItem.fromUri(Uri.parse(bestAudio.getContent())));
            return new MergingMediaSource(true, videoSrc, audioSrc);
        }

        // Priority 2: Best muxed progressive video stream (<= 1080p, prefer MP4)
        VideoStream bestMuxed = pickBestVideoStream(info.getVideoStreams());
        if (bestMuxed != null) {
            return new ProgressiveMediaSource.Factory(dataSourceFactory)
                .createMediaSource(MediaItem.fromUri(Uri.parse(bestMuxed.getContent())));
        }

        // Priority 3: HLS stream fallback
        String hlsUrl = info.getHlsUrl();
        if (hlsUrl != null && !hlsUrl.isEmpty()) {
            return new HlsMediaSource.Factory(dataSourceFactory)
                .createMediaSource(MediaItem.fromUri(Uri.parse(hlsUrl)));
        }

        return null;
    }

    private VideoStream pickBestVideoStream(List<VideoStream> streams) {
        if (streams == null || streams.isEmpty()) {
            return null;
        }
        VideoStream best = null;
        int bestScore = Integer.MIN_VALUE;
        for (VideoStream s : streams) {
            if (s == null || !s.isUrl()) continue;
            String content = s.getContent();
            if (content == null || content.isEmpty()) continue;
            int height = s.getHeight();
            if (height <= 0 || height > MAX_HEIGHT) continue;

            boolean isMp4 = s.getFormat() == MediaFormat.MPEG_4;
            int codecBonus = 0;
            String codec = s.getCodec();
            if (codec != null && codec.startsWith("avc1")) {
                codecBonus = 500;
            }
            int score = (isMp4 ? 10000 : 0) + codecBonus + (height * 10) + Math.min(60, s.getFps());
            if (score > bestScore) {
                bestScore = score;
                best = s;
            }
        }
        return best;
    }

    private AudioStream pickBestAudioStream(List<AudioStream> streams) {
        if (streams == null || streams.isEmpty()) {
            return null;
        }
        AudioStream best = null;
        int bestScore = Integer.MIN_VALUE;
        for (AudioStream s : streams) {
            if (s == null || !s.isUrl()) continue;
            String content = s.getContent();
            if (content == null || content.isEmpty()) continue;
            boolean isM4a = s.getFormat() == MediaFormat.M4A;
            int score = (isM4a ? 100000 : 0) + Math.max(0, s.getAverageBitrate());
            if (score > bestScore) {
                bestScore = score;
                best = s;
            }
        }
        return best;
    }

    private void ensurePlayerReady() {
        if (bridge == null || bridge.getWebView() == null || getContext() == null) {
            return;
        }
        if (playerView == null) {
            WebView webView = bridge.getWebView();
            if (webView.getParent() instanceof ViewGroup) {
                ViewGroup parent = (ViewGroup) webView.getParent();
                View inflated = LayoutInflater.from(getContext())
                    .inflate(R.layout.native_player_view, parent, false);
                if (inflated instanceof PlayerView) {
                    playerView = (PlayerView) inflated;
                    parent.addView(playerView, 0);
                }
            }
        }
        if (player == null) {
            AudioAttributes audioAttrs = new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                .build();
            player = new ExoPlayer.Builder(getContext())
                .setAudioAttributes(audioAttrs, true)
                .build();
            player.addListener(new Player.Listener() {
                @Override
                public void onPlaybackStateChanged(int playbackState) {
                    emitPlaybackState();
                }

                @Override
                public void onIsPlayingChanged(boolean isPlaying) {
                    emitPlaybackState();
                }

                @Override
                public void onPlayerError(@NonNull PlaybackException error) {
                    emitState("error", error.getMessage());
                }
            });
            if (playerView != null) {
                playerView.setPlayer(player);
            }
        }
    }

    private void emitPlaybackState() {
        if (!active || player == null) {
            return;
        }
        int st = player.getPlaybackState();
        if (st == Player.STATE_ENDED) {
            emitState("ended", null);
        } else if (st == Player.STATE_BUFFERING) {
            emitState("buffering", null);
        } else if (st == Player.STATE_READY) {
            emitState(player.isPlaying() ? "playing" : "paused", null);
        }
    }

    private void emitState(String state, String message) {
        JSObject payload = new JSObject();
        payload.put("state", state);
        if (message != null) {
            payload.put("message", message);
        }
        notifyListeners("playerState", payload);
    }

    private void setWebViewBackground(int color) {
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().setBackgroundColor(color);
        }
    }

    private void startProgressLoop() {
        stopProgressLoop();
        mainHandler.post(progressRunnable);
    }

    private void stopProgressLoop() {
        mainHandler.removeCallbacks(progressRunnable);
    }
}
