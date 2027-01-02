package com.kuritube.app;

import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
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
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.source.MergingMediaSource;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.ui.PlayerView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONArray;
import org.json.JSONObject;
import org.schabi.newpipe.extractor.MediaFormat;
import org.schabi.newpipe.extractor.NewPipe;
import org.schabi.newpipe.extractor.ServiceList;
import org.schabi.newpipe.extractor.stream.AudioStream;
import org.schabi.newpipe.extractor.stream.StreamInfo;
import org.schabi.newpipe.extractor.stream.VideoStream;

@CapacitorPlugin(name = "NativePlayer")
@OptIn(markerClass = UnstableApi.class)
public class NativePlayerPlugin extends Plugin {

    private static final String TAG = "KuriNativePlayer";
    private static final int MAX_HEIGHT = 1080;
    private static final long PROGRESS_INTERVAL_MS = 400L;
    private static final String DEFAULT_WEB_BG = "#ede8df";
    private static final String STREAM_USER_AGENT =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:153.0) Gecko/20100101 Firefox/153.0";

    private static final String IOS_PRODUCER_CLIENT_NAME = "IOS_PRODUCER";
    private static final String IOS_PRODUCER_CLIENT_ID = "92";
    private static final String IOS_PRODUCER_VERSION = "0.147.945";
    private static final String IOS_PRODUCER_UA =
        "com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)";
    private static final MediaType JSON_MEDIA_TYPE =
        MediaType.get("application/json; charset=utf-8");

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
            stopProgressLoop();
        });

        executor.execute(() -> {
            try {
                MediaSource mediaSource = null;
                String iosErr = null;

                // Primary: YouTube IOS_PRODUCER InnerTube client (direct ad-free 1080p MP4 + M4A)
                try {
                    mediaSource = buildMediaSourceFromIosProducer(cleanId);
                    if (mediaSource != null) {
                        Log.i(TAG, "Resolved " + cleanId + " via IOS_PRODUCER");
                    }
                } catch (Exception e) {
                    iosErr = e.getMessage();
                    Log.w(TAG, "IOS_PRODUCER failed for " + cleanId + ": " + iosErr);
                }

                if (gen != loadGeneration.get()) {
                    call.resolve(new JSObject().put("ok", false).put("cancelled", true));
                    return;
                }

                // Secondary fallback: NewPipeExtractor v0.27.2
                if (mediaSource == null) {
                    try {
                        String url = "https://www.youtube.com/watch?v=" + cleanId;
                        StreamInfo info = StreamInfo.getInfo(ServiceList.YouTube, url);
                        mediaSource = buildBestMediaSource(info);
                        if (mediaSource != null) {
                            Log.i(TAG, "Resolved " + cleanId + " via NewPipeExtractor fallback");
                        }
                    } catch (Exception npErr) {
                        String combined = iosErr != null
                            ? "IOS_PRODUCER: " + iosErr + " | NewPipe: " + npErr.getMessage()
                            : String.valueOf(npErr.getMessage());
                        throw new Exception(combined, npErr);
                    }
                }

                if (gen != loadGeneration.get()) {
                    call.resolve(new JSObject().put("ok", false).put("cancelled", true));
                    return;
                }

                if (mediaSource == null) {
                    throw new Exception(
                        iosErr != null
                            ? "Không tìm thấy luồng video (" + iosErr + ")"
                            : "Không tìm thấy luồng video phù hợp."
                    );
                }

                final MediaSource readySource = mediaSource;
                mainHandler.post(() -> {
                    if (gen != loadGeneration.get()) {
                        return;
                    }
                    ensurePlayerReady();
                    if (player == null) {
                        stopProgressLoop();
                        emitState("error", "Không khởi tạo được trình phát ExoPlayer.");
                        call.reject("Không khởi tạo được trình phát ExoPlayer.");
                        return;
                    }
                    player.setMediaSource(readySource);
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
                mainHandler.post(() -> {
                    stopProgressLoop();
                    emitState("error", msg);
                });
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
                startProgressLoop();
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

    private MediaSource buildMediaSourceFromIosProducer(String videoId) throws Exception {
        JSONObject clientObj = new JSONObject()
            .put("clientName", IOS_PRODUCER_CLIENT_NAME)
            .put("clientVersion", IOS_PRODUCER_VERSION)
            .put("deviceMake", "Apple")
            .put("deviceModel", "iPhone16,2")
            .put("osName", "iPhone")
            .put("osVersion", "18.3.2.22D82")
            .put("hl", "en")
            .put("userAgent", IOS_PRODUCER_UA);

        JSONObject payload = new JSONObject()
            .put("videoId", videoId)
            .put("context", new JSONObject().put("client", clientObj))
            .put("contentCheckOk", true)
            .put("racyCheckOk", true);

        OkHttpClient client = NewPipeDownloader.getInstance().getHttpClient();
        Request req = new Request.Builder()
            .url("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .post(RequestBody.create(payload.toString().getBytes(StandardCharsets.UTF_8), JSON_MEDIA_TYPE))
            .header("Content-Type", "application/json")
            .header("User-Agent", IOS_PRODUCER_UA)
            .header("X-YouTube-Client-Name", IOS_PRODUCER_CLIENT_ID)
            .header("X-YouTube-Client-Version", IOS_PRODUCER_VERSION)
            .build();

        String bodyStr;
        try (Response resp = client.newCall(req).execute()) {
            if (!resp.isSuccessful()) {
                throw new Exception("HTTP " + resp.code());
            }
            ResponseBody body = resp.body();
            if (body == null) {
                throw new Exception("Empty player response");
            }
            bodyStr = body.string();
        }

        JSONObject root = new JSONObject(bodyStr);
        JSONObject playability = root.optJSONObject("playabilityStatus");
        String status = playability != null ? playability.optString("status", "") : "";
        if (!"OK".equalsIgnoreCase(status)) {
            String reason = playability != null ? playability.optString("reason", status) : "UNKNOWN";
            throw new Exception(status + ": " + reason);
        }

        JSONObject streamingData = root.optJSONObject("streamingData");
        if (streamingData == null) {
            return null;
        }

        OkHttpDataSource.Factory dataSourceFactory =
            new OkHttpDataSource.Factory(client).setUserAgent(IOS_PRODUCER_UA);

        // Priority 1: Adaptive HLS (240p..1080p) — eliminates YouTube progressive HTTP throttling stalls
        String hlsUrl = streamingData.optString("hlsManifestUrl", "");
        if (!hlsUrl.isEmpty()) {
            Log.i(TAG, "Using Adaptive HLS for " + videoId);
            return new HlsMediaSource.Factory(dataSourceFactory)
                .setAllowChunklessPreparation(true)
                .createMediaSource(MediaItem.fromUri(Uri.parse(hlsUrl)));
        }

        // Priority 2: Best adaptive video (<= 1080p, prefer H.264 MP4) + best audio (prefer original/default M4A)
        JSONArray adaptiveFormats = streamingData.optJSONArray("adaptiveFormats");
        if (adaptiveFormats != null && adaptiveFormats.length() > 0) {
            String bestVideoUrl = null;
            int bestVideoScore = Integer.MIN_VALUE;
            String bestAudioUrl = null;
            int bestAudioScore = Integer.MIN_VALUE;

            for (int i = 0; i < adaptiveFormats.length(); i++) {
                JSONObject fmt = adaptiveFormats.optJSONObject(i);
                if (fmt == null) continue;
                String url = fmt.optString("url", "");
                if (url.isEmpty()) continue;
                String mime = fmt.optString("mimeType", "").toLowerCase(Locale.ROOT);

                if (mime.startsWith("video/")) {
                    int height = fmt.optInt("height", 0);
                    if (height <= 0 || height > MAX_HEIGHT) continue;
                    int fps = fmt.optInt("fps", 30);
                    boolean isMp4 = mime.startsWith("video/mp4");
                    boolean isAvc1 = mime.contains("avc1");
                    int score = (isMp4 ? 10000 : 0) + (isAvc1 ? 500 : 0) + (height * 10) + Math.min(60, fps);
                    if (score > bestVideoScore) {
                        bestVideoScore = score;
                        bestVideoUrl = url;
                    }
                } else if (mime.startsWith("audio/")) {
                    boolean isM4a = mime.startsWith("audio/mp4");
                    int avgBitrate = Math.max(0, fmt.optInt("averageBitrate", 0));
                    JSONObject track = fmt.optJSONObject("audioTrack");
                    boolean isOriginalOrDefault = true;
                    if (track != null) {
                        String displayName = track.optString("displayName", "").toLowerCase(Locale.ROOT);
                        isOriginalOrDefault =
                            track.optBoolean("audioIsDefault", false) || displayName.contains("original");
                    }
                    int score = (isOriginalOrDefault ? 1_000_000 : 0) + (isM4a ? 100_000 : 0) + avgBitrate;
                    if (score > bestAudioScore) {
                        bestAudioScore = score;
                        bestAudioUrl = url;
                    }
                }
            }

            if (bestVideoUrl != null && bestAudioUrl != null) {
                ProgressiveMediaSource.Factory factory = new ProgressiveMediaSource.Factory(dataSourceFactory);
                MediaSource videoSrc = factory.createMediaSource(MediaItem.fromUri(Uri.parse(bestVideoUrl)));
                MediaSource audioSrc = factory.createMediaSource(MediaItem.fromUri(Uri.parse(bestAudioUrl)));
                return new MergingMediaSource(true, videoSrc, audioSrc);
            }
        }

        // Priority 3: Progressive muxed formats
        JSONArray formats = streamingData.optJSONArray("formats");
        if (formats != null && formats.length() > 0) {
            String bestUrl = null;
            int bestScore = Integer.MIN_VALUE;
            for (int i = 0; i < formats.length(); i++) {
                JSONObject fmt = formats.optJSONObject(i);
                if (fmt == null) continue;
                String url = fmt.optString("url", "");
                if (url.isEmpty()) continue;
                int height = fmt.optInt("height", 0);
                if (height > MAX_HEIGHT) continue;
                String mime = fmt.optString("mimeType", "").toLowerCase(Locale.ROOT);
                int score = (mime.startsWith("video/mp4") ? 10000 : 0) + height * 10;
                if (score > bestScore) {
                    bestScore = score;
                    bestUrl = url;
                }
            }
            if (bestUrl != null) {
                return new ProgressiveMediaSource.Factory(dataSourceFactory)
                    .createMediaSource(MediaItem.fromUri(Uri.parse(bestUrl)));
            }
        }

        return null;
    }

    private MediaSource buildBestMediaSource(StreamInfo info) {
        OkHttpDataSource.Factory dataSourceFactory =
            new OkHttpDataSource.Factory(NewPipeDownloader.getInstance().getHttpClient())
                .setUserAgent(STREAM_USER_AGENT);

        VideoStream bestVideoOnly = pickBestVideoStream(info.getVideoOnlyStreams());
        AudioStream bestAudio = pickBestAudioStream(info.getAudioStreams());
        if (bestVideoOnly != null && bestAudio != null) {
            ProgressiveMediaSource.Factory factory = new ProgressiveMediaSource.Factory(dataSourceFactory);
            MediaSource videoSrc = factory.createMediaSource(MediaItem.fromUri(Uri.parse(bestVideoOnly.getContent())));
            MediaSource audioSrc = factory.createMediaSource(MediaItem.fromUri(Uri.parse(bestAudio.getContent())));
            return new MergingMediaSource(true, videoSrc, audioSrc);
        }

        VideoStream bestMuxed = pickBestVideoStream(info.getVideoStreams());
        if (bestMuxed != null) {
            return new ProgressiveMediaSource.Factory(dataSourceFactory)
                .createMediaSource(MediaItem.fromUri(Uri.parse(bestMuxed.getContent())));
        }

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
            DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(30_000, 60_000, 1_500, 2_500)
                .build();
            DefaultTrackSelector trackSelector = new DefaultTrackSelector(getContext());
            trackSelector.setParameters(
                trackSelector.buildUponParameters()
                    .setMaxVideoSize(1920, 1080)
                    .setMaxVideoFrameRate(60)
                    .build()
            );
            player = new ExoPlayer.Builder(getContext())
                .setTrackSelector(trackSelector)
                .setLoadControl(loadControl)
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
                    stopProgressLoop();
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
