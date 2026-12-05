package com.xiangqi.master;

/** 桌面 JVM 自检：路径映射 / 去 query / 防穿越 / MIME（不依赖 Android 设备）。 */
public final class AssetPathsSelfTest {
    private static int failures = 0;

    private AssetPathsSelfTest() {
    }

    public static void main(String[] args) {
        int failuresFound = run();
        System.exit(failuresFound == 0 ? 0 : 1);
    }

    static int run() {
        expectPath("/", "/index.html");
        expectPath("/index.html", "/index.html");
        expectPath("/src/main.js", "/src/main.js");
        expectPath("/src/main.js?v=2", "/src/main.js");
        expectPath("/src/main.js#hash", "/src/main.js");
        expectPath("/src/main.js?x=1#y", "/src/main.js");
        expectPath("http://127.0.0.1:9999/src/ai/worker.js", "/src/ai/worker.js");
        expectPath("//src///main.js", "/src/main.js");
        expectPath("/./index.html", "/index.html");
        expectPath("/src/", "/src/index.html");
        expectPath("/%73rc/main.js", "/src/main.js");
        expectPath("", "/index.html");
        expectPath(null, "/index.html");
        expectReject("/../secret");
        expectReject("/src/../../etc/passwd");
        expectReject("/..%2fsecret");
        expectReject("/%2e%2e/secret");
        expectReject("/src/..%5csecret");
        expectReject("/a/%00");
        expectMime("index.html", "text/html; charset=utf-8");
        expectMime("src/main.js", "text/javascript; charset=utf-8");
        expectMime("src/ai/worker.mjs", "text/javascript; charset=utf-8");
        expectMime("styles.css", "text/css; charset=utf-8");
        expectMime("build.json", "application/json; charset=utf-8");
        expectMime("public/manifest.webmanifest", "application/manifest+json; charset=utf-8");
        expectMime("public/icon.svg", "image/svg+xml");
        expectMime("public/icon-512.png", "image/png");
        expectMime("bin/data.bin", "application/octet-stream");
        System.out.println(failures == 0 ? "AssetPaths 自检全部通过" : ("AssetPaths 自检失败 " + failures + " 项"));
        return failures;
    }

    private static void expectPath(String target, String expected) {
        String actual = AssetPaths.normalizePath(target);
        check("normalizePath(" + String.valueOf(target) + ") = " + expected, expected.equals(actual), actual);
    }

    private static void expectReject(String target) {
        String actual = AssetPaths.normalizePath(target);
        check("normalizePath(" + target + ") 应拒绝", actual == null, actual);
    }

    private static void expectMime(String path, String expected) {
        String actual = AssetPaths.mimeType(path);
        check("mimeType(" + path + ") = " + expected, expected.equals(actual), actual);
    }

    private static void check(String label, boolean pass, String actual) {
        if (pass) {
            System.out.println("  PASS " + label);
        } else {
            failures += 1;
            System.out.println("  FAIL " + label + "（实际: " + actual + "）");
        }
    }
}
