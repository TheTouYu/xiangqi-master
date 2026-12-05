package com.xiangqi.master;

import android.content.res.AssetManager;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;

/**
 * 只读本地 HTTP 服务：把 APK 内 assets/www/ 下的 dist 静态资源提供给 WebView。
 *
 * <p>为什么需要它：游戏是纯 ES Module + Web Worker，file:// 下 module/worker 都加载不了，
 * 必须有一个 http://127.0.0.1:&lt;端口&gt; 的来源。服务只绑定回环地址，不监听局域网。</p>
 *
 * <p><b>端口必须固定（18765）</b>：WebView 的 localStorage 按 origin
 * （scheme + host + port）隔离。游戏存档/段位/收藏/设置都存在 localStorage，
 * 如果端口每次启动都变，玩家重启 App 后就读不到上一份存档，等于丢档。
 * 因此优先绑固定端口；仅当端口被占用时依次尝试 18765+1 .. +5（fallback 会换 origin，
 * 属极端情况，日志会给出警告）。</p>
 *
 * <p>职责：路径映射 / → /index.html；去 query/fragment；防目录穿越；MIME 正确；
 * 无日志、无缓存。零第三方依赖。</p>
 */
final class LocalAssetServer {
    private static final String TAG = "XiangqiHttp";
    static final int PREFERRED_PORT = 18765;
    private static final int PORT_ATTEMPTS = 6;
    private static final String ASSET_ROOT = "www";
    private static final int MAX_REQUEST_LINE = 8192;
    private static final int MAX_HEADER_LINES = 200;
    private static final int MAX_ASSET_BYTES = 32 * 1024 * 1024;

    private final AssetManager assets;
    private ServerSocket serverSocket;
    private Thread acceptThread;
    private volatile boolean running;
    private int boundPort = -1;
    private boolean fallbackPort = false;

    LocalAssetServer(AssetManager assets) {
        this.assets = assets;
    }

    /**
     * 绑定 127.0.0.1 的固定端口 PREFERRED_PORT 并开始服务，返回实际端口。
     * 首选端口被占用时（旧进程残留/其他 App）依次尝试 +1..+5；全部失败抛 IOException。
     */
    int start() throws IOException {
        IOException lastError = null;
        for (int attempt = 0; attempt < PORT_ATTEMPTS; attempt += 1) {
            int port = PREFERRED_PORT + attempt;
            // 首选端口多试几次：Activity 重建时旧 socket 可能刚要释放
            int tries = attempt == 0 ? 3 : 1;
            for (int i = 0; i < tries; i += 1) {
                ServerSocket candidate = null;
                try {
                    candidate = new ServerSocket();
                    candidate.setReuseAddress(true);
                    candidate.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 50);
                    serverSocket = candidate;
                    boundPort = port;
                    fallbackPort = port != PREFERRED_PORT;
                    running = true;
                    acceptThread = new Thread(new Runnable() {
                        @Override
                        public void run() {
                            acceptLoop();
                        }
                    }, "xiangqi-http");
                    acceptThread.setDaemon(true);
                    acceptThread.start();
                    return port;
                } catch (IOException error) {
                    lastError = error;
                    if (candidate != null) {
                        try {
                            candidate.close();
                        } catch (IOException ignored) {
                        }
                    }
                    if (i + 1 < tries) {
                        try {
                            Thread.sleep(120L);
                        } catch (InterruptedException interrupted) {
                            Thread.currentThread().interrupt();
                            break;
                        }
                    }
                }
            }
        }
        throw new IOException("本地端口 " + PREFERRED_PORT + "-" + (PREFERRED_PORT + PORT_ATTEMPTS - 1)
                + " 都被占用，无法启动本地资源服务"
                + (lastError != null && lastError.getMessage() != null ? "（" + lastError.getMessage() + "）" : ""), lastError);
    }

    /** 实际使用的端口（start 成功后有效）。 */
    int getPort() {
        return boundPort;
    }

    /** true = 首选端口被占用，用了 +N 回退端口（origin 会变，存档读不到旧 origin，极端情况）。 */
    boolean usedFallbackPort() {
        return fallbackPort;
    }

    /** 停止服务（幂等）。Activity onDestroy 调用。 */
    void stop() {
        running = false;
        ServerSocket socket = serverSocket;
        serverSocket = null;
        if (socket != null) {
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
        Thread thread = acceptThread;
        acceptThread = null;
        if (thread != null) {
            thread.interrupt();
        }
    }

    private void acceptLoop() {
        while (running) {
            ServerSocket socket = serverSocket;
            if (socket == null) break;
            Socket client;
            try {
                client = socket.accept();
            } catch (IOException e) {
                if (running) Log.w(TAG, "accept 失败: " + e.getMessage());
                break;
            }
            try {
                client.setSoTimeout(5000);
            } catch (IOException ignored) {
            }
            Thread handler = new Thread(new Connection(client), "xiangqi-http-conn");
            handler.setDaemon(true);
            handler.start();
        }
    }

    /** 单连接：读请求行 + 丢弃请求头 → 回一个响应 → 关闭。 */
    private final class Connection implements Runnable {
        private final Socket socket;

        Connection(Socket socket) {
            this.socket = socket;
        }

        @Override
        public void run() {
            try {
                serve(socket);
            } catch (Exception e) {
                if (running) Log.w(TAG, "请求处理失败: " + e.getMessage());
            } finally {
                try {
                    socket.close();
                } catch (IOException ignored) {
                }
            }
        }
    }

    private void serve(Socket socket) throws IOException {
        InputStream in = socket.getInputStream();
        String requestLine = readLine(in);
        if (requestLine == null || requestLine.isEmpty()) return;
        // 丢弃请求头直到空行
        for (int i = 0; i < MAX_HEADER_LINES; i++) {
            String line = readLine(in);
            if (line == null || line.isEmpty()) break;
        }

        String[] parts = requestLine.split(" ");
        String method = parts.length > 0 ? parts[0] : "GET";
        String target = parts.length > 1 ? parts[1] : "/";
        boolean head = "HEAD".equals(method);
        if (!head && !"GET".equals(method)) {
            writeText(socket.getOutputStream(), head, 405, "Method Not Allowed", "text/plain; charset=utf-8", "Method Not Allowed");
            return;
        }

        String path = AssetPaths.normalizePath(target);
        if (path == null) {
            writeText(socket.getOutputStream(), head, 403, "Forbidden", "text/plain; charset=utf-8", "Forbidden");
            return;
        }

        byte[] body;
        try {
            body = readAsset(ASSET_ROOT + path);
        } catch (IOException e) {
            writeText(socket.getOutputStream(), head, 404, "Not Found", "text/plain; charset=utf-8", "Not Found: " + path);
            return;
        }
        writeBytes(socket.getOutputStream(), head, 200, "OK", AssetPaths.mimeType(path), body);
    }

    private byte[] readAsset(String assetPath) throws IOException {
        InputStream in = null;
        try {
            in = assets.open(assetPath);
            ByteArrayOutputStream out = new ByteArrayOutputStream(16 * 1024);
            byte[] buffer = new byte[16 * 1024];
            int total = 0;
            int read;
            while ((read = in.read(buffer)) != -1) {
                total += read;
                if (total > MAX_ASSET_BYTES) throw new IOException("资源过大: " + assetPath);
                out.write(buffer, 0, read);
            }
            return out.toByteArray();
        } finally {
            if (in != null) {
                try {
                    in.close();
                } catch (IOException ignored) {
                }
            }
        }
    }

    private static String readLine(InputStream in) throws IOException {
        StringBuilder sb = new StringBuilder();
        int c;
        while ((c = in.read()) != -1) {
            if (c == '\n') return sb.length() == 0 ? "" : sb.toString();
            if (c != '\r') sb.append((char) c);
            if (sb.length() > MAX_REQUEST_LINE) return sb.toString();
        }
        return sb.length() == 0 ? null : sb.toString();
    }

    private static void writeText(OutputStream out, boolean head, int code, String reason,
                                  String contentType, String text) throws IOException {
        byte[] body = text.getBytes("UTF-8");
        writeBytes(out, head, code, reason, contentType, body);
    }

    private static void writeBytes(OutputStream out, boolean head, int code, String reason,
                                   String contentType, byte[] body) throws IOException {
        StringBuilder header = new StringBuilder();
        header.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
        header.append("Content-Type: ").append(contentType).append("\r\n");
        header.append("Content-Length: ").append(body.length).append("\r\n");
        header.append("Cache-Control: no-store\r\n");
        header.append("X-Content-Type-Options: nosniff\r\n");
        header.append("Connection: close\r\n\r\n");
        out.write(header.toString().getBytes("UTF-8"));
        if (!head && body.length > 0) out.write(body);
        out.flush();
    }

}
