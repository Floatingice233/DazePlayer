package com.tingmuni.app;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentValues;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.res.Configuration;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.drawable.Icon;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Log;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String TAG = "TingMuni";
    private static final int REQ_FILE_CHOOSER = 2001;
    private static final int REQ_PICK_AUDIO = 2002;
    private static final int REQ_NOTIFICATIONS = 2003;
    private static final int REQ_PICK_IMAGE = 2004;
    private static final String LYRIC_CHANNEL_ID = "tingmuni_lyric";
    private static final int LYRIC_NOTIFICATION_ID = 1002;

    private TingMuniApp app;
    private WebView webView;
    private FrameLayout rootView;
    private TextView loadingView;
    private ValueCallback<Uri[]> fileChooserCallback;

    private static MainActivity instance;
    private MediaSession mediaSession;
    private final Handler mediaHandler = new Handler(Looper.getMainLooper());
    private ExecutorService mediaExecutor;
    private final Map<String, Bitmap> coverCache = new HashMap<>();
    private String coverUrlCurrent = "";
    private String coverLoadingUrl = "";
    private Bitmap coverBitmapCurrent = null;
    private JSONObject mediaStateLast = null;
    private boolean lyricNotificationShown = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        app = (TingMuniApp) getApplication();
        instance = this;
        mediaExecutor = Executors.newSingleThreadExecutor();

        Window window = getWindow();
        window.setStatusBarColor(Color.rgb(11, 13, 19));
        window.setNavigationBarColor(Color.rgb(11, 13, 19));

        rootView = new FrameLayout(this);
        rootView.setBackgroundColor(Color.rgb(11, 13, 19));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(11, 13, 19));
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        rootView.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        loadingView = new TextView(this);
        loadingView.setText("正在启动本地服务…");
        loadingView.setTextColor(Color.rgb(152, 160, 182));
        loadingView.setTextSize(15);
        loadingView.setGravity(Gravity.CENTER);
        loadingView.setPadding(48, 48, 48, 48);
        rootView.addView(loadingView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(rootView);
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        applySystemBars(!night);
        configureWebView();
        initMediaSession();
        startKeepAliveService();
        requestNotificationPermissionIfNeeded();

        new Thread(() -> {
            final int port = app.waitForServerPort(90000);
            runOnUiThread(() -> {
                if (port > 0) {
                    loadApp(port);
                } else {
                    showStartupError(app.getStartError());
                }
            });
        }, "tingmuni-wait").start();
    }

    private void startKeepAliveService() {
        Intent service = new Intent(this, KeepAliveService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(service);
        } else {
            startService(service);
        }
    }

    /** 状态栏 / 导航栏跟随页面主题：浅色主题白底深色图标，深色主题深底浅色图标 */
    private void applySystemBars(boolean light) {
        Window window = getWindow();
        int color = light ? Color.rgb(255, 255, 255) : Color.rgb(18, 20, 28);
        window.setStatusBarColor(color);
        window.setNavigationBarColor(color);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        View decor = window.getDecorView();
        int flags = decor.getSystemUiVisibility();
        int lightFlags = 0;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) lightFlags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) lightFlags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        flags = light ? (flags | lightFlags) : (flags & ~lightFlags);
        decor.setSystemUiVisibility(flags);
        if (rootView != null) rootView.setBackgroundColor(color);
        if (webView != null) webView.setBackgroundColor(color);
    }

    @Override
    protected void onDestroy() {
        if (instance == this) instance = null;
        cancelLyricNotification();
        try {
            if (mediaSession != null) {
                mediaSession.setActive(false);
                mediaSession.release();
            }
        } catch (Throwable ignored) {
        }
        if (mediaExecutor != null) mediaExecutor.shutdownNow();
        super.onDestroy();
    }

    /** 通知栏按钮 -> 前台服务 -> Activity -> WebView */
    static void onServiceMediaAction(String action) {
        MainActivity activity = instance;
        if (activity != null) activity.handleMediaAction(action);
    }

    private void handleMediaAction(String action) {
        if (KeepAliveService.ACTION_MEDIA_PLAY.equals(action)) dispatchMediaAction("play");
        else if (KeepAliveService.ACTION_MEDIA_PAUSE.equals(action)) dispatchMediaAction("pause");
        else if (KeepAliveService.ACTION_MEDIA_NEXT.equals(action)) dispatchMediaAction("next");
        else if (KeepAliveService.ACTION_MEDIA_PREV.equals(action)) dispatchMediaAction("prev");
        else if (KeepAliveService.ACTION_MEDIA_STOP.equals(action)) dispatchMediaAction("stop");
        else if (KeepAliveService.ACTION_MEDIA_LIKE.equals(action)) dispatchMediaAction("like");
    }

    private void initMediaSession() {
        mediaSession = new MediaSession(this, "TingMuni");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                dispatchMediaAction("play");
            }

            @Override
            public void onPause() {
                dispatchMediaAction("pause");
            }

            @Override
            public void onSkipToNext() {
                dispatchMediaAction("next");
            }

            @Override
            public void onSkipToPrevious() {
                dispatchMediaAction("prev");
            }

            @Override
            public void onStop() {
                dispatchMediaAction("stop");
            }

            @Override
            public void onSeekTo(long pos) {
                dispatchMediaSeek(pos / 1000.0);
            }

            @Override
            public void onCustomAction(String action, Bundle extras) {
                if ("like".equals(action)) dispatchMediaAction("like");
                else if ("close".equals(action)) dispatchMediaAction("stop");
            }
        }, mediaHandler);
    }

    private void dispatchMediaAction(String action) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String js = "window.__androidMediaAction && window.__androidMediaAction("
                    + JSONObject.quote(action) + ");";
            webView.evaluateJavascript(js, null);
        });
    }

    private void dispatchMediaSeek(double seconds) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String js = "window.__androidMediaSeek && window.__androidMediaSeek(" + seconds + ");";
            webView.evaluateJavascript(js, null);
        });
    }

    /** 由页面通过桥接上报当前播放状态（JSON），在这里更新系统媒体卡片 */
    private void applyMediaState(JSONObject o) {
        if (mediaSession == null) return;
        mediaStateLast = o;
        boolean hasTrack = o.optBoolean("hasTrack", false);
        String title = o.optString("title", "");
        if (!hasTrack || title.isEmpty()) {
            coverUrlCurrent = "";
            coverBitmapCurrent = null;
            try {
                mediaSession.setActive(false);
                mediaSession.setPlaybackState(new PlaybackState.Builder()
                        .setState(PlaybackState.STATE_STOPPED, 0, 0f)
                        .build());
                mediaSession.setMetadata(null);
            } catch (Throwable ignored) {
            }
            KeepAliveService.showRunningNotification();
            cancelLyricNotification();
            return;
        }
        boolean playing = o.optBoolean("playing", false);
        double posSec = Math.max(0, o.optDouble("position", 0));
        double durSec = Math.max(0, o.optDouble("duration", 0));
        String artist = o.optString("artist", "");
        String album = o.optString("album", "");
        String lyric = o.optString("lyric", "").trim();
        String cover = o.optString("cover", "");
        boolean favorite = o.optBoolean("favorite", false);

        if (!cover.equals(coverUrlCurrent)) {
            coverUrlCurrent = cover;
            coverBitmapCurrent = cover.isEmpty() ? null : coverCache.get(cover);
            if (!cover.isEmpty() && coverBitmapCurrent == null) loadCover(cover);
        }

        MediaMetadata.Builder mb = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, album)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, Math.round(durSec * 1000));
        if (coverBitmapCurrent != null) {
            mb.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, coverBitmapCurrent);
            mb.putBitmap(MediaMetadata.METADATA_KEY_ART, coverBitmapCurrent);
        }
        try {
            mediaSession.setMetadata(mb.build());
        } catch (Throwable ignored) {
        }

        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO
                | PlaybackState.ACTION_STOP;
        int state = playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        try {
            mediaSession.setPlaybackState(new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(state, Math.round(posSec * 1000), playing ? 1.0f : 0f)
                    .addCustomAction(new PlaybackState.CustomAction.Builder(
                            "like",
                            favorite ? "取消喜欢" : "喜欢",
                            favorite ? R.drawable.ic_media_liked : R.drawable.ic_media_like).build())
                    .addCustomAction(new PlaybackState.CustomAction.Builder(
                            "close",
                            "关闭",
                            R.drawable.ic_media_close).build())
                    .build());
            mediaSession.setActive(true);
        } catch (Throwable ignored) {
        }

        KeepAliveService.showMediaNotification(
                buildMediaNotification(title, artist, playing, coverBitmapCurrent, favorite));
        updateLyricNotification(title, lyric);
    }

    private void ensureLyricChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        if (manager.getNotificationChannel(LYRIC_CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
                LYRIC_CHANNEL_ID, "歌词", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("在通知栏单独显示当前歌词");
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    /** 系统媒体卡片只有两行文字，歌词单独发一条低优先级通知，显示在媒体卡片下方 */
    private void updateLyricNotification(String title, String lyric) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        if (lyric == null || lyric.isEmpty()) {
            cancelLyricNotification();
            return;
        }
        ensureLyricChannel();
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) piFlags |= PendingIntent.FLAG_IMMUTABLE;
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openIntent = PendingIntent.getActivity(this, 0, open, piFlags);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            b = new Notification.Builder(this, LYRIC_CHANNEL_ID);
        } else {
            b = new Notification.Builder(this);
        }
        b.setSmallIcon(R.drawable.ic_stat_music)
                .setContentTitle(title.isEmpty() ? "歌词" : title)
                .setContentText(lyric)
                .setStyle(new Notification.BigTextStyle().bigText(lyric))
                .setContentIntent(openIntent)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setColor(Color.rgb(59, 130, 246))
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_STATUS);
        try {
            manager.notify(LYRIC_NOTIFICATION_ID, b.build());
            lyricNotificationShown = true;
        } catch (Throwable ignored) {
        }
    }

    private void cancelLyricNotification() {
        if (!lyricNotificationShown) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) {
            try {
                manager.cancel(LYRIC_NOTIFICATION_ID);
            } catch (Throwable ignored) {
            }
        }
        lyricNotificationShown = false;
    }

    private PendingIntent mediaServiceIntent(int requestCode, String action, int flags) {
        Intent intent = new Intent(this, KeepAliveService.class);
        intent.setAction(action);
        return PendingIntent.getService(this, requestCode, intent, flags);
    }

    private Notification buildMediaNotification(String title, String artist, boolean playing, Bitmap cover, boolean favorite) {
        KeepAliveService.ensureChannel(this);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) piFlags |= PendingIntent.FLAG_IMMUTABLE;

        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openIntent = PendingIntent.getActivity(this, 0, open, piFlags);

        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            b = new Notification.Builder(this, KeepAliveService.CHANNEL_ID);
        } else {
            b = new Notification.Builder(this);
        }
        b.setSmallIcon(R.drawable.ic_stat_music)
                .setContentTitle(title)
                .setContentText(artist)
                .setContentIntent(openIntent)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setColor(Color.rgb(59, 130, 246))
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setStyle(new Notification.MediaStyle()
                        .setMediaSession(mediaSession.getSessionToken())
                        .setShowActionsInCompactView(1, 2, 3));
        if (cover != null) b.setLargeIcon(cover);

        Notification.Action like = new Notification.Action.Builder(
                Icon.createWithResource(this, favorite ? R.drawable.ic_media_liked : R.drawable.ic_media_like),
                favorite ? "取消喜欢" : "喜欢",
                mediaServiceIntent(11, KeepAliveService.ACTION_MEDIA_LIKE, piFlags)).build();
        Notification.Action prev = new Notification.Action.Builder(
                Icon.createWithResource(this, R.drawable.ic_media_prev),
                "上一首",
                mediaServiceIntent(12, KeepAliveService.ACTION_MEDIA_PREV, piFlags)).build();
        Notification.Action toggle = new Notification.Action.Builder(
                Icon.createWithResource(this, playing ? R.drawable.ic_media_pause : R.drawable.ic_media_play),
                playing ? "暂停" : "播放",
                mediaServiceIntent(13, playing ? KeepAliveService.ACTION_MEDIA_PAUSE : KeepAliveService.ACTION_MEDIA_PLAY, piFlags)).build();
        Notification.Action next = new Notification.Action.Builder(
                Icon.createWithResource(this, R.drawable.ic_media_next),
                "下一首",
                mediaServiceIntent(14, KeepAliveService.ACTION_MEDIA_NEXT, piFlags)).build();
        Notification.Action close = new Notification.Action.Builder(
                Icon.createWithResource(this, R.drawable.ic_media_close),
                "关闭",
                mediaServiceIntent(15, KeepAliveService.ACTION_MEDIA_STOP, piFlags)).build();
        b.addAction(like).addAction(prev).addAction(toggle).addAction(next).addAction(close);
        return b.build();
    }

    private void loadCover(String url) {
        if (mediaExecutor == null || mediaExecutor.isShutdown()) return;
        if (url.equals(coverLoadingUrl)) return;
        coverLoadingUrl = url;
        mediaExecutor.execute(() -> {
            Bitmap bmp = fetchCoverBitmap(url);
            mediaHandler.post(() -> {
                if (url.equals(coverLoadingUrl)) coverLoadingUrl = "";
                if (bmp != null) {
                    if (coverCache.size() > 10) coverCache.clear();
                    coverCache.put(url, bmp);
                }
                if (url.equals(coverUrlCurrent) && bmp != null) {
                    coverBitmapCurrent = bmp;
                    if (mediaStateLast != null) applyMediaState(mediaStateLast);
                }
            });
        });
    }

    private Bitmap fetchCoverBitmap(String urlStr) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(12000);
            conn.setInstanceFollowRedirects(true);
            try (InputStream in = conn.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[16 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                byte[] data = out.toByteArray();
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
                int sample = 1;
                int max = Math.max(bounds.outWidth, bounds.outHeight);
                while (max / sample > 720) sample *= 2;
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sample;
                return BitmapFactory.decodeByteArray(data, 0, data.length, opts);
            }
        } catch (Throwable e) {
            Log.w(TAG, "cover fetch failed", e);
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, REQ_NOTIFICATIONS);
        }
    }

    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setTextZoom(100);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setUserAgentString(settings.getUserAgentString() + " TingMuniAndroid/1.0");

        webView.addJavascriptInterface(new Bridge(), "TingMuniAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost();
                if ("127.0.0.1".equals(host) || "localhost".equals(host)) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Throwable e) {
                    Log.w(TAG, "open external failed", e);
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.requestFocus();
                view.postInvalidateOnAnimation();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showStartupError("页面加载失败：" + error.getDescription());
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileChooserCallback != null) {
                    fileChooserCallback.onReceiveValue(null);
                }
                fileChooserCallback = callback;
                try {
                    Intent intent = params.createIntent();
                    startActivityForResult(intent, REQ_FILE_CHOOSER);
                } catch (Throwable e) {
                    fileChooserCallback = null;
                    callback.onReceiveValue(null);
                    toast("无法打开文件选择器");
                }
                return true;
            }

            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage message) {
                Log.i(TAG, "web: " + message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
                return true;
            }
        });
    }

    private void loadApp(int port) {
        loadingView.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        webView.requestFocus();
        webView.loadUrl("http://127.0.0.1:" + port + "/?android=1");
    }

    private void showStartupError(String message) {
        String text = "启动失败\n\n" + (message == null || message.isEmpty() ? "未知错误" : message);
        File log = app.getLogFile();
        if (log != null) text += "\n\n日志：" + log.getAbsolutePath();
        loadingView.setText(text);
        loadingView.setVisibility(View.VISIBLE);
        Log.e(TAG, text);
    }

    private void launchAudioPicker() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "audio/*", "video/*" });
        try {
            startActivityForResult(intent, REQ_PICK_AUDIO);
        } catch (Throwable e) {
            resolveAudioPick(errorJson("无法打开文件选择器：" + e.getMessage()));
        }
    }

    private void resolveAudioPick(String json) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String script = "window.__androidPickResolve && window.__androidPickResolve(" + json + ");";
            webView.evaluateJavascript(script, null);
        });
    }

    private void launchImagePicker() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/*");
        try {
            startActivityForResult(intent, REQ_PICK_IMAGE);
        } catch (Throwable e) {
            resolveImagePick(errorJson("无法打开图片选择器：" + e.getMessage()));
        }
    }

    private void resolveImagePick(String json) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String script = "window.__androidImagePickResolve && window.__androidImagePickResolve(" + json + ");";
            webView.evaluateJavascript(script, null);
        });
    }

    private void handleImageUri(Uri uri) {
        new Thread(() -> {
            try {
                String name = queryDisplayName(uri);
                if (name == null || name.trim().isEmpty()) name = "backdrop.jpg";
                ContentResolver resolver = getContentResolver();
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                try (InputStream in = resolver.openInputStream(uri)) {
                    if (in == null) throw new IllegalStateException("无法读取所选图片");
                    BitmapFactory.decodeStream(in, null, bounds);
                }
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
                    throw new IllegalStateException("这不是有效的图片");
                }
                int sample = 1;
                int maxSide = Math.max(bounds.outWidth, bounds.outHeight);
                while (maxSide / sample > 1920) sample *= 2;
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sample;
                Bitmap bmp;
                try (InputStream in = resolver.openInputStream(uri)) {
                    if (in == null) throw new IllegalStateException("无法读取所选图片");
                    bmp = BitmapFactory.decodeStream(in, null, opts);
                }
                if (bmp == null) throw new IllegalStateException("无法解码这张图片");
                bmp = applyExifOrientation(uri, bmp);
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.JPEG, 88, out);
                String b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                JSONObject json = new JSONObject();
                json.put("ok", true);
                json.put("dataUrl", "data:image/jpeg;base64," + b64);
                json.put("name", name);
                resolveImagePick(json.toString());
            } catch (Throwable e) {
                resolveImagePick(errorJson(e.getMessage() == null ? e.toString() : e.getMessage()));
            }
        }, "tingmuni-image").start();
    }

    private Bitmap applyExifOrientation(Uri uri, Bitmap bmp) {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) return bmp;
            ExifInterface exif = new ExifInterface(in);
            int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            int degree = 0;
            if (orientation == ExifInterface.ORIENTATION_ROTATE_90) degree = 90;
            else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) degree = 180;
            else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) degree = 270;
            if (degree == 0) return bmp;
            Matrix matrix = new Matrix();
            matrix.postRotate(degree);
            Bitmap rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), matrix, true);
            if (rotated != bmp) bmp.recycle();
            return rotated;
        } catch (Throwable e) {
            return bmp;
        }
    }

    private String errorJson(String message) {
        try {
            JSONObject json = new JSONObject();
            json.put("ok", false);
            json.put("error", message == null ? "未知错误" : message);
            return json.toString();
        } catch (Throwable e) {
            return "{\"ok\":false,\"error\":\"未知错误\"}";
        }
    }

    private void handleAudioUri(Uri uri) {
        new Thread(() -> {
            File dest = null;
            try {
                String name = queryDisplayName(uri);
                if (name == null || name.trim().isEmpty()) name = "audio";
                name = sanitizeName(name);
                File imports = app.getImportsDir();
                if (imports == null) throw new IllegalStateException("没有可用的导入目录");
                if (!imports.exists()) imports.mkdirs();
                dest = uniqueFile(imports, name);
                try (InputStream in = getContentResolver().openInputStream(uri);
                     OutputStream out = new FileOutputStream(dest)) {
                    if (in == null) throw new IllegalStateException("无法读取所选文件");
                    byte[] buffer = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
                }

                long durationMs = 0;
                String title = "";
                String artist = "";
                MediaMetadataRetriever retriever = new MediaMetadataRetriever();
                try {
                    retriever.setDataSource(dest.getAbsolutePath());
                    durationMs = parseLong(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION));
                    title = nullToEmpty(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE));
                    artist = nullToEmpty(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST));
                } catch (Throwable e) {
                    Log.w(TAG, "read metadata failed", e);
                } finally {
                    try {
                        retriever.release();
                    } catch (Throwable ignored) {
                    }
                }

                JSONObject json = new JSONObject();
                json.put("ok", true);
                json.put("path", dest.getAbsolutePath());
                json.put("fileName", dest.getName());
                json.put("duration", durationMs / 1000.0);
                json.put("title", title);
                json.put("artist", artist);
                resolveAudioPick(json.toString());
            } catch (Throwable e) {
                if (dest != null) {
                    //noinspection ResultOfMethodCallIgnored
                    dest.delete();
                }
                resolveAudioPick(errorJson(e.getMessage() == null ? e.toString() : e.getMessage()));
            }
        }, "tingmuni-import").start();
    }

    private String queryDisplayName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) return cursor.getString(index);
            }
        } catch (Throwable ignored) {
        }
        String last = uri.getLastPathSegment();
        return last == null ? "audio" : last;
    }

    private static String sanitizeName(String name) {
        String cleaned = name.replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_").trim();
        if (cleaned.isEmpty()) cleaned = "audio";
        return cleaned.length() > 120 ? cleaned.substring(cleaned.length() - 120) : cleaned;
    }

    private static File uniqueFile(File dir, String name) {
        File file = new File(dir, name);
        if (!file.exists()) return file;
        String base = name;
        String ext = "";
        int dot = name.lastIndexOf('.');
        if (dot > 0) {
            base = name.substring(0, dot);
            ext = name.substring(dot);
        }
        long stamp = System.currentTimeMillis();
        for (int i = 0; i < 1000; i += 1) {
            file = new File(dir, base + "-" + stamp + (i == 0 ? "" : "-" + i) + ext);
            if (!file.exists()) return file;
        }
        return new File(dir, base + "-" + System.nanoTime() + ext);
    }

    private static long parseLong(String value) {
        try {
            return Long.parseLong(value);
        } catch (Throwable e) {
            return 0;
        }
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER) {
            ValueCallback<Uri[]> callback = fileChooserCallback;
            fileChooserCallback = null;
            if (callback == null) return;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            }
            callback.onReceiveValue(results);
            return;
        }
        if (requestCode == REQ_PICK_AUDIO) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                handleAudioUri(data.getData());
            } else {
                resolveAudioPick(errorJson("已取消"));
            }
            return;
        }
        if (requestCode == REQ_PICK_IMAGE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                handleImageUri(data.getData());
            } else {
                resolveImagePick("{\"canceled\":true}");
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            moveTaskToBack(true);
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{return !!(window.__androidBack && window.__androidBack());}catch(e){return false;}})()",
                value -> {
                    if (!"true".equals(value)) {
                        moveTaskToBack(true);
                    }
                });
    }

    private void toast(String message) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show());
    }

    private void saveToDownloads(String path, String mime, String name) {
        new Thread(() -> {
            JSONObject result = new JSONObject();
            try {
                File src = new File(path);
                if (!src.isFile()) throw new IllegalStateException("找不到导出文件");
                String safeName = sanitizeName(name == null || name.isEmpty() ? src.getName() : name);
                String safeMime = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, safeMime);
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/TingMuni");
                    Uri target = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (target == null) throw new IllegalStateException("无法创建下载文件");
                    try (InputStream in = new FileInputStream(src);
                         OutputStream out = getContentResolver().openOutputStream(target)) {
                        if (out == null) throw new IllegalStateException("无法写入下载文件");
                        copy(in, out);
                    }
                } else {
                    File dir = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "TingMuni");
                    if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("无法创建下载目录");
                    File target = uniqueFile(dir, safeName);
                    try (InputStream in = new FileInputStream(src);
                         OutputStream out = new FileOutputStream(target)) {
                        copy(in, out);
                    }
                }
                result.put("ok", true);
                result.put("name", safeName);
                runOnUiThread(() -> {
                    toast("已保存到下载/TingMuni");
                    notifySaved(result);
                });
            } catch (Throwable e) {
                try {
                    result.put("ok", false);
                    result.put("error", e.getMessage() == null ? e.toString() : e.getMessage());
                } catch (Throwable ignored) {
                }
                runOnUiThread(() -> {
                    toast("保存失败：" + (e.getMessage() == null ? e.toString() : e.getMessage()));
                    notifySaved(result);
                });
            }
        }, "tingmuni-save").start();
    }

    private void notifySaved(JSONObject result) {
        if (webView == null) return;
        webView.evaluateJavascript("window.__androidSaved && window.__androidSaved(" + result + ");", null);
    }

    private static void copy(InputStream in, OutputStream out) throws Exception {
        byte[] buffer = new byte[64 * 1024];
        int n;
        while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
    }

    public class Bridge {
        @JavascriptInterface
        public String getVersion() {
            return "1.0.0";
        }

        @JavascriptInterface
        public void pickAudio() {
            runOnUiThread(MainActivity.this::launchAudioPicker);
        }

        @JavascriptInterface
        public void pickImage() {
            runOnUiThread(MainActivity.this::launchImagePicker);
        }

        @JavascriptInterface
        public void saveToDownloads(String path, String mime, String name) {
            MainActivity.this.saveToDownloads(path, mime, name);
        }

        @JavascriptInterface
        public void setKeepScreenOn(boolean on) {
            runOnUiThread(() -> {
                if (webView != null) webView.setKeepScreenOn(on);
            });
        }

        @JavascriptInterface
        public void toast(String message) {
            MainActivity.this.toast(message);
        }

        @JavascriptInterface
        public void log(String message) {
            try {
                File log = new File(app.getUserDir(), "web.log");
                synchronized (MainActivity.class) {
                    try (FileOutputStream out = new FileOutputStream(log, true)) {
                        out.write((String.valueOf(message) + "\n").getBytes(StandardCharsets.UTF_8));
                    }
                }
            } catch (Throwable ignored) {
            }
        }

        @JavascriptInterface
        public void ready() {
            runOnUiThread(() -> {
                if (webView == null) return;
                loadingView.setVisibility(View.GONE);
                webView.setVisibility(View.VISIBLE);
                webView.requestFocus();
                webView.postInvalidateOnAnimation();
            });
        }

        @JavascriptInterface
        public void mediaState(String json) {
            try {
                JSONObject o = new JSONObject(json);
                mediaHandler.post(() -> applyMediaState(o));
            } catch (Throwable ignored) {
            }
        }

        @JavascriptInterface
        public void setSystemBars(String theme) {
            runOnUiThread(() -> applySystemBars("light".equals(theme)));
        }
    }
}
