package com.kuritube.app;

import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.util.Locale;

public class MainActivity extends BridgeActivity {

    private static final String APP_HOST = "com.kuritube.app";

    private static final String[] ALLOWED_SUBFRAME_SUFFIXES = new String[] {
        "youtube.com",
        "youtube-nocookie.com",
        "ytimg.com",
        "googlevideo.com",
        "google.com",
        "gstatic.com",
        "googleapis.com",
        "doubleclick.net"
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(NativePlayerPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setSupportMultipleWindows(false);
            settings.setJavaScriptCanOpenWindowsAutomatically(false);
            settings.setDomStorageEnabled(true);

            this.bridge.setWebViewClient(new BridgeWebViewClient(this.bridge) {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    if (uri == null) {
                        return true;
                    }
                    String scheme = uri.getScheme() != null
                        ? uri.getScheme().toLowerCase(Locale.ROOT)
                        : "";
                    String host = uri.getHost() != null
                        ? uri.getHost().toLowerCase(Locale.ROOT)
                        : "";

                    if (request.isForMainFrame()) {
                        if ("https".equals(scheme) && APP_HOST.equals(host)) {
                            return super.shouldOverrideUrlLoading(view, request);
                        }
                        // Block all external navigations / YouTube app / browser redirects
                        return true;
                    }

                    if (!"https".equals(scheme)) {
                        return true;
                    }

                    if (isAllowedSubframeHost(host)) {
                        return false;
                    }
                    return true;
                }
            });
        }

        applyImmersiveFullscreen();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        String mapped = mapRemoteKey(event.getKeyCode());
        if (mapped != null) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) {
                if (this.bridge != null && this.bridge.getWebView() != null) {
                    final String js =
                        "window.__kuriHandleKey && window.__kuriHandleKey('" + mapped + "');";
                    this.bridge.getWebView().evaluateJavascript(js, null);
                }
            }
            // Swallow both DOWN and UP so WebView/iframe cannot steal focus or double-trigger
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private String mapRemoteKey(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_UP:
                return "ArrowUp";
            case KeyEvent.KEYCODE_DPAD_DOWN:
                return "ArrowDown";
            case KeyEvent.KEYCODE_DPAD_LEFT:
                return "ArrowLeft";
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                return "ArrowRight";
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                return "Enter";
            case KeyEvent.KEYCODE_BACK:
            case KeyEvent.KEYCODE_ESCAPE:
                return "Back";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
                return "MediaPlayPause";
            case KeyEvent.KEYCODE_MEDIA_NEXT:
                return "MediaTrackNext";
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                return "MediaTrackPrevious";
            case KeyEvent.KEYCODE_MEDIA_REWIND:
                return "MediaRewind";
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                return "MediaFastForward";
            default:
                return null;
        }
    }

    private boolean isAllowedSubframeHost(String host) {
        if (APP_HOST.equals(host)) {
            return true;
        }
        for (String suffix : ALLOWED_SUBFRAME_SUFFIXES) {
            if (host.equals(suffix) || host.endsWith("." + suffix)) {
                return true;
            }
        }
        return false;
    }

    private void applyImmersiveFullscreen() {
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }
}
