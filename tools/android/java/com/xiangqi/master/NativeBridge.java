package com.xiangqi.master;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * 页面 JS 可调用的原生桥：window.XiangqiNative.{getVersion,saveFile,shareFile,toast}
 *
 * <p>存档导出路径：API 29+ 走 MediaStore 写入
 * Download/DSH-Go/弈境/（无需权限）；API 24-28 有 WRITE_EXTERNAL_STORAGE 时写公共下载目录，
 * 没授权时降级到应用私有目录。返回 "ok:&lt;可读路径&gt;" 或 "err:&lt;原因&gt;"。</p>
 *
 * <p>shareFile 在 saveFile 成功后拉系统分享（ACTION_SEND / application/json /
 * MediaStore content URI + FLAG_GRANT_READ_URI_PERMISSION）；旧系统没有 content URI 时降级为仅保存。</p>
 */
public final class NativeBridge {
    private static final String TAG = "XiangqiBridge";
    private static final String MIME_JSON = "application/json";
    private static final String DOWNLOAD_RELATIVE_DIR = "Download/DSH-Go/弈境/";
    private static final String DOWNLOAD_DIR_NAME = "DSH-Go/弈境";
    private static final String DEFAULT_FILE_NAME = "xiangqi-数据.json";
    private static final int MAX_FILE_NAME = 120;

    private final MainActivity activity;
    private Uri lastShareUri;

    NativeBridge(MainActivity activity) {
        this.activity = activity;
    }

    /** 应用版本名（来自 PackageManager，与 APK versionName 一致）。 */
    @JavascriptInterface
    public String getVersion() {
        try {
            return activity.getPackageManager()
                    .getPackageInfo(activity.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "unknown";
        }
    }

    /** 写文件到手机「下载」目录（或私有目录降级），返回 "ok:&lt;路径&gt;" / "err:&lt;原因&gt;"。 */
    @JavascriptInterface
    public String saveFile(String name, String content) {
        String fileName = sanitizeFileName(name);
        byte[] bytes = (content == null ? "" : content).getBytes(StandardCharsets.UTF_8);
        try {
            SaveTarget target = writeToDownloads(fileName, bytes);
            lastShareUri = target.shareUri;
            return "ok:" + target.displayPath;
        } catch (Exception publicError) {
            try {
                SaveTarget target = writeToPrivate(fileName, bytes);
                lastShareUri = null;
                return "ok:" + target.displayPath;
            } catch (Exception privateError) {
                return "err:" + describe(privateError);
            }
        }
    }

    /** 先保存再拉系统分享；分享失败/旧系统降级为仅保存（仍返回 ok:路径）。 */
    @JavascriptInterface
    public String shareFile(String name, String content) {
        final String saved = saveFile(name, content);
        if (!saved.startsWith("ok:")) return saved;
        final Uri shareUri = lastShareUri;
        if (shareUri == null) return saved; // API<29 没有 MediaStore URI：降级为仅保存
        final String displayPath = saved.substring("ok:".length());
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType(MIME_JSON);
                    send.putExtra(Intent.EXTRA_STREAM, shareUri);
                    send.putExtra(Intent.EXTRA_SUBJECT, "弈境·中国象棋 · 存档");
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    activity.startActivity(Intent.createChooser(send, "分享存档"));
                } catch (ActivityNotFoundException e) {
                    showToast("已保存到 " + displayPath + "（设备无可分享应用）");
                } catch (Exception e) {
                    showToast("已保存到 " + displayPath + "（分享失败）");
                }
            }
        });
        return saved;
    }

    /** 主线程 Toast；可在 JS bridge 线程调用。 */
    @JavascriptInterface
    public void toast(String message) {
        showToast(message == null ? "" : message);
    }

    private void showToast(final String message) {
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(activity, message, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private SaveTarget writeToDownloads(String fileName, byte[] bytes) throws IOException {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver resolver = activity.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
            values.put(MediaStore.Downloads.MIME_TYPE, MIME_JSON);
            values.put(MediaStore.Downloads.RELATIVE_PATH, DOWNLOAD_RELATIVE_DIR);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException("MediaStore 插入失败");
            OutputStream out = null;
            try {
                out = resolver.openOutputStream(uri, "w");
                if (out == null) throw new IOException("MediaStore 打开输出流失败");
                out.write(bytes);
                out.flush();
            } finally {
                if (out != null) {
                    try {
                        out.close();
                    } catch (IOException ignored) {
                    }
                }
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(uri, done, null, null);
            return new SaveTarget(DOWNLOAD_RELATIVE_DIR + fileName, uri);
        }

        // API 24-28：公共下载目录需要运行时权限，没有就抛异常交给私有目录降级。
        if (activity.checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
            throw new SecurityException("缺少 WRITE_EXTERNAL_STORAGE 权限");
        }
        File dir = new File(Environment.getExternalStoragePublicDirectory(
                Environment.DIRECTORY_DOWNLOADS), DOWNLOAD_DIR_NAME);
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建目录: " + dir);
        File target = new File(dir, fileName);
        writeFile(target, bytes);
        return new SaveTarget(target.getAbsolutePath(), null);
    }

    private SaveTarget writeToPrivate(String fileName, byte[] bytes) throws IOException {
        File dir = new File(activity.getFilesDir(), "exports");
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建目录: " + dir);
        File target = new File(dir, fileName);
        writeFile(target, bytes);
        return new SaveTarget(target.getAbsolutePath(), null);
    }

    private static void writeFile(File target, byte[] bytes) throws IOException {
        FileOutputStream out = null;
        try {
            out = new FileOutputStream(target, false);
            out.write(bytes);
            out.flush();
        } finally {
            if (out != null) {
                try {
                    out.close();
                } catch (IOException ignored) {
                }
            }
        }
    }

    /** 只保留文件名本身：去路径、去 Windows 非法字符、限长、空则用默认名。 */
    static String sanitizeFileName(String name) {
        String value = name == null ? "" : name.trim();
        if (value.isEmpty()) return DEFAULT_FILE_NAME;
        int slash = Math.max(value.lastIndexOf('/'), value.lastIndexOf('\\'));
        if (slash >= 0) value = value.substring(slash + 1).trim();
        StringBuilder cleaned = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c < 0x20 || c == ':' || c == '*' || c == '?' || c == '"'
                    || c == '<' || c == '>' || c == '|') {
                continue;
            }
            cleaned.append(c);
        }
        String result = cleaned.toString().trim();
        if (result.isEmpty() || ".".equals(result) || "..".equals(result)) return DEFAULT_FILE_NAME;
        if (result.length() > MAX_FILE_NAME) result = result.substring(0, MAX_FILE_NAME);
        return result;
    }

    private static String describe(Throwable error) {
        String message = error.getMessage();
        if (message == null || message.isEmpty()) message = error.getClass().getSimpleName();
        return message;
    }

    private static final class SaveTarget {
        final String displayPath;
        final Uri shareUri;

        SaveTarget(String displayPath, Uri shareUri) {
            this.displayPath = displayPath;
            this.shareUri = shareUri;
        }
    }
}
