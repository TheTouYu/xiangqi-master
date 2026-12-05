package com.xiangqi.master;

import android.app.Application;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.webkit.WebView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 真机诊断日志：启动里程碑 + 未捕获异常栈，写入手机
 * Download/DSH-Go/弈境/xiangqi-diag-&lt;时间&gt;.txt（API 29+ 走 MediaStore，无需权限）。
 *
 * <p><b>开关 {@link #ENABLED}</b>：v1.8.2 修复验证期开启，正式对外分发前改为 false（关闭后零 I/O）。
 * 开启时里程碑先缓冲，只在 页加载完成 / 崩溃 / onPause / 启动 2.5s 后批量落盘，
 * 避免 v1.8.1 每条同步重写 MediaStore 造成的启动卡顿（真机实测注意点）。</p>
 */
final class Diag {
    /** 诊断埋点开关：正式发布保持 false（关闭后不产生任何磁盘 I/O）；真机排查时临时改 true 重新构建。 */
    static final boolean ENABLED = false;

    private static final Object LOCK = new Object();
    private static final Object TIME_LOCK = new Object();
    private static final StringBuilder BUFFER = new StringBuilder(8192);
    private static final SimpleDateFormat TIME = new SimpleDateFormat("HH:mm:ss.SSS", Locale.US);
    private static final String FILE_NAME = "xiangqi-diag-"
            + new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date()) + ".txt";
    private static Context context;
    private static Uri mediaUri;
    private static File fallbackFile;
    private static boolean installed;

    private Diag() {
    }

    /** 安装崩溃处理器并缓冲设备/WebView 头信息（Application.onCreate 最早调用）。 */
    static void install(Application application) {
        if (!ENABLED || installed) return;
        installed = true;
        context = application;
        Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new CrashHandler(previous));
        header();
        // 启动 2.5s 后兜底落盘一次（正常路径由 page:finished / onPause / 崩溃触发）。
        try {
            new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
                @Override
                public void run() {
                    flushNow();
                }
            }, 2500L);
        } catch (Throwable ignored) {
        }
    }

    /** 启动里程碑：只写内存缓冲，不阻塞主线程。 */
    static void mark(String name) {
        log(name, null);
    }

    /** 带细节的诊断行（缓冲）。 */
    static void log(String name, String detail) {
        if (!ENABLED) return;
        synchronized (LOCK) {
            BUFFER.append(now()).append("  ").append(name == null ? "" : name);
            if (detail != null && detail.length() > 0) {
                BUFFER.append("  ").append(detail);
            }
            BUFFER.append('\n');
        }
    }

    /** 已捕获异常（不退出进程）：追加栈并立即落盘。 */
    static void crash(String where, Throwable error) {
        if (!ENABLED) return;
        synchronized (LOCK) {
            BUFFER.append(now()).append("  !! CAUGHT ").append(where == null ? "" : where).append('\n');
            BUFFER.append(stackOf(error)).append('\n');
        }
        flushNow();
    }

    /** 立即落盘（页加载完成 / onPause / 崩溃时调用）。 */
    static void flushNow() {
        flush();
    }

    static String logLocationHint() {
        return "Download/DSH-Go/弈境/" + FILE_NAME;
    }

    static String stackOf(Throwable error) {
        if (error == null) return "(null)";
        StringWriter writer = new StringWriter();
        error.printStackTrace(new PrintWriter(writer));
        return writer.toString();
    }

    private static String now() {
        synchronized (TIME_LOCK) {
            return TIME.format(new Date());
        }
    }

    private static void header() {
        if (context == null) return;
        String app = "unknown";
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            app = info.versionName + " (" + info.versionCode + ")";
        } catch (Throwable ignored) {
        }
        String webview = "unknown";
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                PackageInfo info = WebView.getCurrentWebViewPackage();
                webview = info == null ? "null (! WebView provider 缺失)" : (info.packageName + " " + info.versionName);
            } catch (Throwable error) {
                webview = "error: " + error;
            }
        }
        synchronized (LOCK) {
            BUFFER.append("=== xiangqi APK 诊断日志（v1.8.2 修复验证） ===\n");
            BUFFER.append("startedAt=").append(new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssZ", Locale.US)
                    .format(new Date())).append('\n');
            BUFFER.append("device=").append(Build.MANUFACTURER).append(' ').append(Build.MODEL)
                    .append(" android=").append(Build.VERSION.RELEASE)
                    .append(" sdk=").append(Build.VERSION.SDK_INT).append('\n');
            BUFFER.append("app=").append(app).append('\n');
            BUFFER.append("webview=").append(webview).append('\n');
            BUFFER.append("logFile=").append(logLocationHint()).append('\n');
        }
    }

    private static void flush() {
        if (!ENABLED || context == null) return;
        byte[] bytes;
        synchronized (LOCK) {
            bytes = BUFFER.toString().getBytes(StandardCharsets.UTF_8);
        }
        try {
            ContentResolver resolver = context.getContentResolver();
            Uri uri = ensureMediaUri(resolver);
            if (uri != null) {
                OutputStream out = resolver.openOutputStream(uri, "w");
                if (out != null) {
                    try {
                        out.write(bytes);
                        out.flush();
                    } finally {
                        try {
                            out.close();
                        } catch (IOException ignored) {
                        }
                    }
                    return;
                }
            }
        } catch (Throwable ignored) {
        }
        // 降级：App 外部私有目录（普通用户不可见，仅作兜底）
        try {
            File file = fallbackFile;
            if (file == null) {
                File dir = context.getExternalFilesDir(null);
                if (dir == null) dir = context.getFilesDir();
                if (dir == null) return;
                if (!dir.exists()) dir.mkdirs();
                file = new File(dir, FILE_NAME);
                fallbackFile = file;
            }
            FileOutputStream out = new FileOutputStream(file, false);
            try {
                out.write(bytes);
                out.flush();
            } finally {
                try {
                    out.close();
                } catch (IOException ignored) {
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private static Uri ensureMediaUri(ContentResolver resolver) throws IOException {
        if (mediaUri != null) return mediaUri;
        if (Build.VERSION.SDK_INT < 29) return null;
        deleteOldLogs(resolver);
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, FILE_NAME);
        values.put(MediaStore.Downloads.MIME_TYPE, "text/plain");
        values.put(MediaStore.Downloads.RELATIVE_PATH, "Download/DSH-Go/弈境/");
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("MediaStore insert 返回 null");
        mediaUri = uri;
        return uri;
    }

    /** 只保留最近一份诊断日志：删除本 App 之前写的 xiangqi-diag-*.txt（无权限时只能看到自己的文件）。 */
    private static void deleteOldLogs(ContentResolver resolver) {
        if (Build.VERSION.SDK_INT < 29) return;
        try {
            Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            String selection = MediaStore.Downloads.DISPLAY_NAME + " LIKE ?";
            String[] args = new String[]{"xiangqi-diag-%.txt"};
            Cursor cursor = resolver.query(collection, new String[]{MediaStore.Downloads._ID}, selection, args, null);
            if (cursor == null) return;
            try {
                while (cursor.moveToNext()) {
                    long id = cursor.getLong(0);
                    resolver.delete(ContentUris.withAppendedId(collection, id), null, null);
                }
            } finally {
                try {
                    cursor.close();
                } catch (Throwable ignored) {
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private static final class CrashHandler implements Thread.UncaughtExceptionHandler {
        private final Thread.UncaughtExceptionHandler previous;

        CrashHandler(Thread.UncaughtExceptionHandler previous) {
            this.previous = previous;
        }

        @Override
        public void uncaughtException(Thread thread, Throwable error) {
            try {
                if (ENABLED) {
                    synchronized (LOCK) {
                        BUFFER.append('\n').append(now()).append("  !!! UNCAUGHT thread=")
                                .append(thread == null ? "?" : thread.getName()).append('\n');
                        BUFFER.append("logFile=").append(logLocationHint()).append('\n');
                        BUFFER.append(stackOf(error)).append('\n');
                    }
                    flushNow();
                }
            } catch (Throwable ignored) {
            }
            if (previous != null) {
                previous.uncaughtException(thread, error);
            }
        }
    }
}
