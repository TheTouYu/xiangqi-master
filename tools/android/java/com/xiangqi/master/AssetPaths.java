package com.xiangqi.master;

import java.net.URLDecoder;
import java.util.Locale;

/**
 * 纯 Java 的 asset 路径 / MIME 工具（不 import android.*，可在桌面上单独跑自检）。
 *
 * <p>WebView 请求的 request-target → APK 内 assets/www 的相对路径：
 * 去掉 query/fragment、只保留 path、折叠 // 与 .、拒绝 ..（防目录穿越）、
 * 目录路径补 index.html（/ → /index.html）。非法路径返回 null（由调用方回 403）。</p>
 */
final class AssetPaths {
    static final String INDEX_FILE = "/index.html";

    private AssetPaths() {
    }

    /** request-target（可能带 query/fragment、可能为绝对 URI）→ 规范路径；穿越/非法返回 null。 */
    static String normalizePath(String target) {
        if (target == null || target.isEmpty()) return INDEX_FILE;
        String path = target;
        int cut = path.length();
        int query = path.indexOf('?');
        if (query >= 0 && query < cut) cut = query;
        int fragment = path.indexOf('#');
        if (fragment >= 0 && fragment < cut) cut = fragment;
        path = path.substring(0, cut);
        // 绝对形式 http://host/path：只保留 path
        if (path.startsWith("http://") || path.startsWith("https://")) {
            int slash = path.indexOf('/', path.indexOf("//") + 2);
            path = slash >= 0 ? path.substring(slash) : "/";
        }
        if (path.isEmpty()) path = "/";
        if (!path.startsWith("/")) path = "/" + path;
        if (path.indexOf('\0') >= 0) return null;

        StringBuilder normalized = new StringBuilder();
        boolean trailingSlash = path.endsWith("/");
        String[] segments = path.split("/", -1);
        for (int i = 0; i < segments.length; i += 1) {
            String decoded = decodeSegment(segments[i]);
            if (decoded == null) return null;
            if (decoded.isEmpty() || ".".equals(decoded)) continue;
            if ("..".equals(decoded)) return null;
            // 百分号解码后不允许出现新的路径分隔符/空字节（否则 /..%2fsecret 可穿越）
            if (decoded.indexOf('/') >= 0 || decoded.indexOf('\\') >= 0 || decoded.indexOf('\0') >= 0) return null;
            normalized.append('/').append(decoded);
        }
        String base = normalized.toString();
        if (trailingSlash) return base + "/index.html";
        return base.isEmpty() ? "/" : base;
    }

    /** 只解码百分号转义；'+' 在路径里保持字面量（query 才有 +→空格语义）。 */
    private static String decodeSegment(String raw) {
        if (raw.indexOf('%') < 0) return raw;
        try {
            return URLDecoder.decode(raw.replace("+", "%2B"), "UTF-8");
        } catch (Exception error) {
            return null;
        }
    }

    /** 按扩展名给 MIME；WebView 加载 ES Module / Worker 依赖 text/javascript。 */
    static String mimeType(String path) {
        int dot = path.lastIndexOf('.');
        String ext = dot < 0 ? "" : path.substring(dot + 1).toLowerCase(Locale.US);
        if ("html".equals(ext) || "htm".equals(ext)) return "text/html; charset=utf-8";
        if ("js".equals(ext) || "mjs".equals(ext)) return "text/javascript; charset=utf-8";
        if ("css".equals(ext)) return "text/css; charset=utf-8";
        if ("json".equals(ext)) return "application/json; charset=utf-8";
        if ("webmanifest".equals(ext) || "manifest".equals(ext)) return "application/manifest+json; charset=utf-8";
        if ("svg".equals(ext)) return "image/svg+xml";
        if ("png".equals(ext)) return "image/png";
        if ("jpg".equals(ext) || "jpeg".equals(ext)) return "image/jpeg";
        if ("webp".equals(ext)) return "image/webp";
        if ("gif".equals(ext)) return "image/gif";
        if ("ico".equals(ext)) return "image/x-icon";
        if ("wasm".equals(ext)) return "application/wasm";
        if ("woff2".equals(ext)) return "font/woff2";
        if ("woff".equals(ext)) return "font/woff";
        if ("ttf".equals(ext)) return "font/ttf";
        if ("otf".equals(ext)) return "font/otf";
        if ("mp3".equals(ext)) return "audio/mpeg";
        if ("ogg".equals(ext) || "oga".equals(ext)) return "audio/ogg";
        if ("wav".equals(ext)) return "audio/wav";
        if ("map".equals(ext)) return "application/json; charset=utf-8";
        return "application/octet-stream";
    }
}
