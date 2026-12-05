package com.xiangqi.master;

import android.content.res.AssetManager;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * 本地 HTTP 服务桌面对拍（不需要 Android 设备）：
 * 用最小 AssetManager/Log 替身把 LocalAssetServer 跑在桌面 JVM 上，发真实 socket 请求验证。
 *
 * 用法: java com.xiangqi.master.HttpServerDesktopCheck <mode> <assetsDir>
 *   basic      固定端口 18765 + HTTP 行为（/→index.html、去 query、MIME、404、穿越 403、HEAD）
 *   fallback   （外部已占用 18765）应回退 18766 并标记 usedFallbackPort
 *   exhausted  （外部已占用 18765-18770）应抛 IOException，不静默失败
 */
public final class HttpServerDesktopCheck {
    private static int failures = 0;

    private HttpServerDesktopCheck() {
    }

    public static void main(String[] args) throws Exception {
        String mode = args.length > 0 ? args[0] : "basic";
        File assetRoot = new File(args.length > 1 ? args[1] : ".apk/build/assets");
        if (!assetRoot.isDirectory()) throw new IllegalArgumentException("assets 目录不存在: " + assetRoot);
        AssetManager.root = assetRoot;

        if ("fallback".equals(mode)) {
            runFallback();
        } else if ("exhausted".equals(mode)) {
            runExhausted();
        } else {
            runBasic();
        }
        System.out.println(failures == 0 ? ("[" + mode + "] 本地 HTTP 服务自检全部通过") : ("[" + mode + "] 失败 " + failures + " 项"));
        System.exit(failures == 0 ? 0 : 1);
    }

    private static void runBasic() throws Exception {
        LocalAssetServer server = new LocalAssetServer(new AssetManager());
        int port = server.start();
        check("首选端口固定 18765", port == 18765 && !server.usedFallbackPort(), "port=" + port + " fallback=" + server.usedFallbackPort());
        try {
            Http http = new Http(port);

            Response root = http.get("/");
            check("GET / → 200", root.status == 200, "status=" + root.status);
            check("GET / → text/html; charset=utf-8", root.header("content-type").equals("text/html; charset=utf-8"), root.header("content-type"));
            check("GET / 是 index.html 正文", root.text().contains("弈境"), "len=" + root.body.length);
            check("Content-Length 与 body 一致", root.header("content-length").equals(String.valueOf(root.body.length)), root.header("content-length") + " vs " + root.body.length);

            Response js = http.get("/src/main.js?v=1");
            check("GET /src/main.js?v=1 → 200（去 query）", js.status == 200, "status=" + js.status);
            check("js MIME = text/javascript", js.header("content-type").equals("text/javascript; charset=utf-8"), js.header("content-type"));

            Response worker = http.get("/src/ai/worker.js");
            check("GET /src/ai/worker.js → 200", worker.status == 200, "status=" + worker.status);

            Response encoded = http.get("/%73rc/main.js");
            check("百分号编码 /%73rc/main.js → 200", encoded.status == 200, "status=" + encoded.status);

            Response manifest = http.get("/public/manifest.webmanifest");
            check("webmanifest MIME", manifest.header("content-type").startsWith("application/manifest+json"), manifest.header("content-type"));
            Response png = http.get("/public/icon-192.png");
            check("png MIME = image/png", png.header("content-type").equals("image/png"), png.header("content-type"));
            Response svg = http.get("/public/icon.svg");
            check("svg MIME = image/svg+xml", svg.header("content-type").startsWith("image/svg+xml"), svg.header("content-type"));
            Response json = http.get("/build.json");
            check("json MIME", json.header("content-type").startsWith("application/json"), json.header("content-type"));

            Response missing = http.get("/no-such-file.js");
            check("缺失资源 → 404", missing.status == 404, "status=" + missing.status);

            Response t1 = http.get("/../secret");
            check("目录穿越 /../secret → 403", t1.status == 403, "status=" + t1.status);
            Response t2 = http.get("/..%2f..%2fetc%2fpasswd");
            check("目录穿越 /..%2f..%2fetc%2fpasswd → 403", t2.status == 403, "status=" + t2.status);
            Response t3 = http.get("/%2e%2e/%2e%2e/secret");
            check("目录穿越 /%2e%2e/.. → 403", t3.status == 403, "status=" + t3.status);

            Response head = http.head("/index.html");
            check("HEAD /index.html → 200 且无 body", head.status == 200 && head.body.length == 0, "status=" + head.status + " len=" + head.body.length);
        } finally {
            server.stop();
        }
    }

    private static void runFallback() throws Exception {
        LocalAssetServer server = new LocalAssetServer(new AssetManager());
        int port = server.start();
        try {
            check("18765 被占用 → 回退 18766", port == 18766, "port=" + port);
            check("usedFallbackPort() = true", server.usedFallbackPort(), "false");
            Response root = new Http(port).get("/");
            check("回退端口也能正常服务（GET / → 200）", root.status == 200, "status=" + root.status);
        } finally {
            server.stop();
        }
    }

    private static void runExhausted() {
        boolean threw = false;
        String message = "";
        try {
            LocalAssetServer server = new LocalAssetServer(new AssetManager());
            server.start();
            server.stop();
        } catch (IOException expected) {
            threw = true;
            message = String.valueOf(expected.getMessage());
        }
        check("18765-18770 全被占用 → 抛 IOException（不静默白屏）", threw, "没有抛异常");
        check("错误信息包含端口范围", message.contains("18765") && message.contains("18770"), message);
    }

    private static void check(String label, boolean pass, String detail) {
        if (pass) {
            System.out.println("  PASS " + label);
        } else {
            failures += 1;
            System.out.println("  FAIL " + label + "（" + detail + "）");
        }
    }

    private static final class Response {
        int status;
        byte[] body = new byte[0];
        final Map<String, String> headers = new HashMap<String, String>();

        String header(String name) {
            String value = headers.get(name.toLowerCase());
            return value == null ? "" : value;
        }

        String text() {
            return new String(body, StandardCharsets.UTF_8);
        }
    }

    private static final class Http {
        private final int port;

        Http(int port) {
            this.port = port;
        }

        Response get(String path) throws IOException {
            return request("GET", path);
        }

        Response head(String path) throws IOException {
            return request("HEAD", path);
        }

        private Response request(String method, String path) throws IOException {
            Socket socket = new Socket("127.0.0.1", port);
            try {
                OutputStream out = socket.getOutputStream();
                String request = method + " " + path + " HTTP/1.1\r\n"
                        + "Host: 127.0.0.1:" + port + "\r\n"
                        + "Connection: close\r\n\r\n";
                out.write(request.getBytes(StandardCharsets.US_ASCII));
                out.flush();

                InputStream in = socket.getInputStream();
                ByteArrayOutputStream headerBuffer = new ByteArrayOutputStream();
                int previous3 = -1;
                int previous2 = -1;
                int previous1 = -1;
                int current = -1;
                while (true) {
                    current = in.read();
                    if (current == -1) break;
                    headerBuffer.write(current);
                    if (previous3 == '\r' && previous2 == '\n' && previous1 == '\r' && current == '\n') break;
                    previous3 = previous2;
                    previous2 = previous1;
                    previous1 = current;
                }
                Response response = new Response();
                String headerText = new String(headerBuffer.toByteArray(), StandardCharsets.ISO_8859_1);
                String[] lines = headerText.split("\r\n");
                String statusLine = lines.length > 0 ? lines[0] : "";
                String[] statusParts = statusLine.split(" ");
                response.status = statusParts.length > 1 ? Integer.parseInt(statusParts[1]) : -1;
                for (int i = 1; i < lines.length; i += 1) {
                    int colon = lines[i].indexOf(':');
                    if (colon > 0) {
                        response.headers.put(lines[i].substring(0, colon).trim().toLowerCase(),
                                lines[i].substring(colon + 1).trim());
                    }
                }
                ByteArrayOutputStream body = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int read;
                while ((read = in.read(buffer)) != -1) body.write(buffer, 0, read);
                response.body = body.toByteArray();
                return response;
            } finally {
                socket.close();
            }
        }
    }
}
