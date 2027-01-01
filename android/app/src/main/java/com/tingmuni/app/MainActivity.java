package com.tingmuni.app;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Log;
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

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private static final String TAG = "TingMuni";
    private static final int REQ_FILE_CHOOSER = 2001;
    private static final int REQ_PICK_AUDIO = 2002;
    private static final int REQ_NOTIFICATIONS = 2003;

    private TingMuniApp app;
    private WebView webView;
    private TextView loadingView;
    private ValueCallback<Uri[]> fileChooserCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        app = (TingMuniApp) getApplication();

        Window window = getWindow();
        window.setStatusBarColor(Color.rgb(11, 13, 19));
        window.setNavigationBarColor(Color.rgb(11, 13, 19));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(11, 13, 19));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(11, 13, 19));
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        loadingView = new TextView(this);
        loadingView.setText("正在启动本地服务…");
        loadingView.setTextColor(Color.rgb(152, 160, 182));
        loadingView.setTextSize(15);
        loadingView.setGravity(Gravity.CENTER);
        loadingView.setPadding(48, 48, 48, 48);
        root.addView(loadingView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(root);
        configureWebView();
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
    }
}
