package com.tingmuni.app;

import android.app.Application;
import android.content.pm.PackageInfo;
import android.content.res.AssetManager;
import android.os.Build;
import android.util.Log;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

public class TingMuniApp extends Application {
    private static final String TAG = "TingMuni";
    public static final String HOST = "127.0.0.1";

    private final AtomicBoolean nodeStarted = new AtomicBoolean(false);
    private volatile int serverPort = 0;
    private volatile String startError = "";

    private File appDir;
    private File userDir;
    private File importsDir;
    private File portFile;
    private File errorFile;
    private File logFile;

    @Override
    public void onCreate() {
        super.onCreate();
        startNode();
    }

    private void startNode() {
        if (!nodeStarted.compareAndSet(false, true)) return;

        try {
            File files = getFilesDir();
            appDir = new File(files, "app");
            userDir = new File(files, "user");
            importsDir = new File(userDir, "imports");
            File runDir = new File(files, "run");
            File logDir = new File(files, "logs");
            runDir.mkdirs();
            logDir.mkdirs();
            userDir.mkdirs();
            importsDir.mkdirs();
            new File(userDir, "tmp").mkdirs();

            portFile = new File(runDir, "server.port");
            errorFile = new File(runDir, "server.error");
            logFile = new File(logDir, "node.log");
            deleteQuietly(portFile);
            deleteQuietly(errorFile);

            syncAppAssets();

            final String ffmpeg = nativeBinary("libffmpeg_cli.so");
            final String ffprobe = nativeBinary("libffprobe_cli.so");
            Log.i(TAG, "appDir=" + appDir + " userDir=" + userDir + " ffmpeg=" + ffmpeg + " ffprobe=" + ffprobe);

            final String[] args = new String[] {
                    "node",
                    new File(appDir, "android-bootstrap.mjs").getAbsolutePath(),
                    appDir.getAbsolutePath(),
                    userDir.getAbsolutePath(),
                    portFile.getAbsolutePath(),
                    logFile.getAbsolutePath(),
                    ffmpeg,
                    ffprobe
            };

            Thread nodeThread = new Thread(() -> {
                try {
                    int code = NodeRunner.startNode(args);
                    if (serverPort == 0 && code != 0) {
                        startError = "Node 运行时退出，退出码 " + code;
                        appendError(startError);
                    }
                } catch (Throwable e) {
                    startError = "Node 启动失败：" + e;
                    Log.e(TAG, "Node start failed", e);
                    appendError(startError + "\n" + Log.getStackTraceString(e));
                }
            }, "tingmuni-node");
            nodeThread.start();
        } catch (Throwable e) {
            startError = "初始化失败：" + e;
            Log.e(TAG, "init failed", e);
            appendError(startError + "\n" + Log.getStackTraceString(e));
        }
    }

    private String nativeBinary(String name) {
        try {
            String dir = getApplicationInfo().nativeLibraryDir;
            if (dir == null) return "";
            File file = new File(dir, name);
            return file.isFile() ? file.getAbsolutePath() : "";
        } catch (Throwable e) {
            return "";
        }
    }

    private void syncAppAssets() throws IOException {
        String version = "1";
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            version = String.valueOf(info.lastUpdateTime);
        } catch (Exception ignored) {
        }

        File stamp = new File(appDir, ".android-version");
        if (stamp.isFile() && version.equals(readText(stamp))) return;

        deleteRecursively(appDir);
        appDir.mkdirs();
        copyAssetDir("app", appDir);
        writeText(stamp, version);
    }

    private void copyAssetDir(String assetPath, File target) throws IOException {
        AssetManager assets = getAssets();
        String[] children = assets.list(assetPath);
        if (children == null || children.length == 0) {
            copyAssetFile(assetPath, target);
            return;
        }
        if (!target.mkdirs() && !target.isDirectory()) {
            throw new IOException("无法创建目录：" + target);
        }
        for (String child : children) {
            copyAssetDir(assetPath + "/" + child, new File(target, child));
        }
    }

    private void copyAssetFile(String assetPath, File target) throws IOException {
        File parent = target.getParentFile();
        if (parent != null) parent.mkdirs();
        try (InputStream in = getAssets().open(assetPath);
             OutputStream out = new FileOutputStream(target)) {
            byte[] buffer = new byte[64 * 1024];
            int n;
            while ((n = in.read(buffer)) > 0) {
                out.write(buffer, 0, n);
            }
        }
    }

    public int waitForServerPort(long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            if (serverPort > 0) return serverPort;
            if (errorFile != null && errorFile.isFile()) {
                String text = readText(errorFile);
                if (!text.isEmpty()) {
                    startError = text;
                    return -1;
                }
            }
            if (portFile != null && portFile.isFile()) {
                try {
                    int port = Integer.parseInt(readText(portFile).trim());
                    if (port > 0) {
                        serverPort = port;
                        return port;
                    }
                } catch (Exception ignored) {
                }
            }
            if (!startError.isEmpty()) return -1;
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return -1;
            }
        }
        if (startError.isEmpty()) {
            startError = "本地服务启动超时。日志：" + (logFile == null ? "未知" : logFile.getAbsolutePath());
        }
        return -1;
    }

    public String getStartError() {
        return startError == null ? "" : startError;
    }

    public File getUserDir() {
        return userDir;
    }

    public File getImportsDir() {
        return importsDir;
    }

    public File getLogFile() {
        return logFile;
    }

    private void appendError(String text) {
        try {
            if (errorFile == null) return;
            File parent = errorFile.getParentFile();
            if (parent != null) parent.mkdirs();
            try (FileOutputStream out = new FileOutputStream(errorFile, true)) {
                out.write((text + "\n").getBytes(StandardCharsets.UTF_8));
            }
        } catch (Throwable ignored) {
        }
    }

    private static String readText(File file) {
        try {
            byte[] data = new byte[(int) Math.min(file.length(), 256 * 1024)];
            try (FileInputStream in = new FileInputStream(file)) {
                int off = 0;
                int n;
                while (off < data.length && (n = in.read(data, off, data.length - off)) > 0) {
                    off += n;
                }
                return new String(data, 0, off, StandardCharsets.UTF_8);
            }
        } catch (Throwable e) {
            return "";
        }
    }

    private static void writeText(File file, String text) throws IOException {
        File parent = file.getParentFile();
        if (parent != null) parent.mkdirs();
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static void deleteQuietly(File file) {
        if (file != null) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) deleteRecursively(child);
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }
}
