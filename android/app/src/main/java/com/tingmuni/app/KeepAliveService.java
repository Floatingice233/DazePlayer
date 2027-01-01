package com.tingmuni.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.IBinder;

public class KeepAliveService extends Service {
    public static final String ACTION_STOP = "com.tingmuni.app.action.STOP";
    public static final String ACTION_MEDIA_PLAY = "com.tingmuni.app.action.MEDIA_PLAY";
    public static final String ACTION_MEDIA_PAUSE = "com.tingmuni.app.action.MEDIA_PAUSE";
    public static final String ACTION_MEDIA_NEXT = "com.tingmuni.app.action.MEDIA_NEXT";
    public static final String ACTION_MEDIA_PREV = "com.tingmuni.app.action.MEDIA_PREV";
    public static final String ACTION_MEDIA_STOP = "com.tingmuni.app.action.MEDIA_STOP";
    public static final String ACTION_MEDIA_LIKE = "com.tingmuni.app.action.MEDIA_LIKE";
    public static final String CHANNEL_ID = "tingmuni_running";
    public static final int NOTIFICATION_ID = 1001;

    private static KeepAliveService instance;
    private static Notification mediaNotification;

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        ensureChannel(this);
    }

    @Override
    public void onDestroy() {
        if (instance == this) instance = null;
        super.onDestroy();
    }

    public static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                context.getString(R.string.notification_channel_name),
                NotificationManager.IMPORTANCE_LOW);
        channel.setDescription(context.getString(R.string.notification_channel_desc));
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (isMediaAction(action)) {
            MainActivity.onServiceMediaAction(action);
            return START_STICKY;
        }
        ensureChannel(this);
        postForeground(mediaNotification != null ? mediaNotification : buildRunningNotification());
        return START_STICKY;
    }

    private static boolean isMediaAction(String action) {
        return ACTION_MEDIA_PLAY.equals(action)
                || ACTION_MEDIA_PAUSE.equals(action)
                || ACTION_MEDIA_NEXT.equals(action)
                || ACTION_MEDIA_PREV.equals(action)
                || ACTION_MEDIA_STOP.equals(action)
                || ACTION_MEDIA_LIKE.equals(action);
    }

    private void postForeground(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    /** 播放状态变化时由 MainActivity 调用：把前台通知换成媒体控制卡片 */
    public static void showMediaNotification(Notification notification) {
        mediaNotification = notification;
        KeepAliveService service = instance;
        if (service != null) service.postForeground(notification);
    }

    /** 没有曲目在播放时，恢复成「正在运行」通知 */
    public static void showRunningNotification() {
        mediaNotification = null;
        KeepAliveService service = instance;
        if (service != null) service.postForeground(service.buildRunningNotification());
    }

    public static Notification getMediaNotification() {
        return mediaNotification;
    }

    private Notification buildRunningNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent openIntent = PendingIntent.getActivity(this, 0, open, flags);

        Intent stop = new Intent(this, KeepAliveService.class);
        stop.setAction(ACTION_STOP);
        PendingIntent stopIntent = PendingIntent.getService(this, 1, stop, flags);

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder = new Notification.Builder(this, CHANNEL_ID);
        } else {
            builder = new Notification.Builder(this);
        }
        builder.setSmallIcon(R.drawable.ic_stat_music)
                .setContentTitle(getString(R.string.notification_title))
                .setContentText(getString(R.string.notification_text))
                .setContentIntent(openIntent)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setColor(Color.rgb(59, 130, 246))
                .addAction(new Notification.Action.Builder(
                        Icon.createWithResource(this, R.drawable.ic_stat_music),
                        getString(R.string.notification_stop),
                        stopIntent).build());
        return builder.build();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopForeground(true);
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
