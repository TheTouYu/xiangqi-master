package com.xiangqi.master;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * 弈境·中国象棋 · Android 离线壳。
 *
 * <p>用 WebView 承载 dist/ 里的纯静态 ES Module 游戏（含 Web Worker），
 * 但 file:// 无法加载模块与 Worker，所以在 127.0.0.1 随机端口起一个只读的
 * 本地 HTTP 服务（{@link LocalAssetServer}），资源来自 APK 内的 assets/www/。</p>
 *
 * <p>无第三方依赖（不用 androidx），只使用 Android framework API。</p>
 */
public class MainActivity extends Activity {
    private static final String TAG = "Xiangqi";
    private static final String START_PATH = "/index.html";
    private static final String SHIM_ASSET = "native-bridge.js";
    private static final int REQ_FILE_CHOOSER = 1001;
    private static final int REQ_STORAGE_PERMISSION = 1002;
    private static final long DOUBLE_BACK_INTERVAL_MS = 2000L;

    private WebView webView;
    private LocalAssetServer assetServer;
    private ValueCallback<Uri[]> pendingFileChooser;
    private String shimSource;
    private long lastBackPressAt = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // 游戏过程中不息屏（KEEP_SCREEN_ON）。
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // 刘海屏（API 28+）允许内容延伸到挖孔区域，配合沉浸式铺满。
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams attrs = getWindow().getAttributes();
            attrs.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(attrs);
        }
        hideSystemBars();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(0x14, 0x10, 0x0C));
        configureWebView(webView);
        setContentView(webView);

        requestLegacyStoragePermissionIfNeeded();
        startLocalServerAndLoad();
    }

    /** WebView 配置：JS / DOM storage / database 开启，音频无需手势，禁 file 访问，硬件加速在 Manifest 开。 */
    private void configureWebView(WebView view) {
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        // 游戏音效走 Web Audio：不要求用户手势即可播（解锁仍由游戏内 attachUnlock 处理）。
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setLoadWithOverviewMode(false);
        settings.setUseWideViewPort(false);
        settings.setTextZoom(100);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        view.setVerticalScrollBarEnabled(false);
        view.setHorizontalScrollBarEnabled(false);
        view.setOverScrollMode(View.OVER_SCROLL_NEVER);

        // JS bridge：window.XiangqiNative.{getVersion,saveFile,shareFile,toast}
        view.addJavascriptInterface(new NativeBridge(this), "XiangqiNative");

        view.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView v, String url) {
                injectNativeShim(v);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return handleNavigation(request == null ? null : request.getUrl());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return handleNavigation(Uri.parse(url));
            }
        });

        // 页面里 <input type="file">（导入存档）走系统文件选择器。
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (pendingFileChooser != null) {
                    pendingFileChooser.onReceiveValue(null);
                    pendingFileChooser = null;
                }
                pendingFileChooser = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES,
                        new String[]{"application/json", "text/plain", "application/octet-stream", "*/*"});
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false);
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择存档文件"), REQ_FILE_CHOOSER);
                } catch (ActivityNotFoundException e) {
                    Log.w(TAG, "没有可用的文件选择器", e);
                    pendingFileChooser = null;
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }
        });
    }

    /** 只允许 127.0.0.1 留在 WebView；其它 http(s) 链接交给系统浏览器，避免破坏离线壳。 */
    private boolean handleNavigation(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme() == null ? "" : uri.getScheme();
        if ("http".equals(scheme) || "https".equals(scheme)) {
            String host = uri.getHost() == null ? "" : uri.getHost();
            if ("127.0.0.1".equals(host) || "localhost".equals(host)) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (ActivityNotFoundException ignored) {
                // 没浏览器就留在 WebView，不崩溃
                return false;
            }
            return true;
        }
        return false;
    }

    /** 把 assets/native-bridge.js 注入页面：把 Blob 下载（导出数据）转发给原生保存。 */
    private void injectNativeShim(WebView view) {
        try {
            if (shimSource == null) shimSource = readAssetText(SHIM_ASSET);
            if (shimSource != null) view.evaluateJavascript(shimSource, null);
        } catch (Exception e) {
            Log.w(TAG, "注入原生桥垫片失败（导出功能降级为普通下载）", e);
        }
    }

    private String readAssetText(String name) throws IOException {
        InputStream in = null;
        try {
            in = getAssets().open(name);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
            return out.toString("UTF-8");
        } finally {
            if (in != null) {
                try {
                    in.close();
                } catch (IOException ignored) {
                }
            }
        }
    }

    private void startLocalServerAndLoad() {
        try {
            assetServer = new LocalAssetServer(getAssets());
            int port = assetServer.start();
            String url = "http://127.0.0.1:" + port + START_PATH;
            Log.i(TAG, "本地资源服务: " + url);
            if (assetServer.usedFallbackPort()) {
                // origin 变了：新 origin 下读不到旧端口写的 localStorage（存档/段位/收藏/设置）。
                Log.w(TAG, "首选端口 " + LocalAssetServer.PREFERRED_PORT + " 被占用，改用回退端口 " + port
                        + "：origin 变化会导致旧存档不可见（仅极端情况；重启 App 或释放端口后恢复）。");
            }
            webView.loadUrl(url);
        } catch (IOException e) {
            Log.e(TAG, "本地资源服务启动失败", e);
            showToast("本地资源服务启动失败：" + e.getMessage());
        }
    }

    /** API<29 写公共「下载」目录需要 WRITE_EXTERNAL_STORAGE 运行时权限；拒绝则 JS bridge 降级到私有目录。 */
    private void requestLegacyStoragePermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 29) return;
        if (checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        try {
            requestPermissions(new String[]{android.Manifest.permission.WRITE_EXTERNAL_STORAGE},
                    REQ_STORAGE_PERMISSION);
        } catch (Exception e) {
            Log.w(TAG, "申请存储权限失败（将保存到应用私有目录）", e);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE_CHOOSER) {
            ValueCallback<Uri[]> callback = pendingFileChooser;
            pendingFileChooser = null;
            if (callback == null) return;
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                Uri uri = data.getData();
                if (uri != null) {
                    result = new Uri[]{uri};
                } else if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                    result = new Uri[]{data.getClipData().getItemAt(0).getUri()};
                }
            }
            callback.onReceiveValue(result);
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        // 优先处理 WebView 内部历史（正常单页游戏只有一条历史）。
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        long now = SystemClock.uptimeMillis();
        if (now - lastBackPressAt <= DOUBLE_BACK_INTERVAL_MS) {
            super.onBackPressed();
            return;
        }
        lastBackPressAt = now;
        showToast("再按一次退出");
    }

    private void showToast(final String message) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (!isFinishing()) {
                    Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show();
                }
            }
        });
    }

    /** 全屏沉浸式：隐藏状态栏 / 导航栏，向下滑动可临时唤出。 */
    private void hideSystemBars() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            window.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        hideSystemBars();
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (pendingFileChooser != null) {
            pendingFileChooser.onReceiveValue(null);
            pendingFileChooser = null;
        }
        if (assetServer != null) {
            assetServer.stop();
            assetServer = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
