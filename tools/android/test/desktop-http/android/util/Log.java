package android.util;

/** 桌面对拍用的最小 Log 替身。 */
public final class Log {
    private Log() {
    }

    public static int w(String tag, String message) {
        System.err.println("W/" + tag + ": " + message);
        return 0;
    }

    public static int i(String tag, String message) {
        System.out.println("I/" + tag + ": " + message);
        return 0;
    }

    public static int e(String tag, String message) {
        System.err.println("E/" + tag + ": " + message);
        return 0;
    }
}
