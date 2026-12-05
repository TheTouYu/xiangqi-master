package com.xiangqi.master;

import android.app.Application;

/**
 * Application 入口：最早安装诊断日志 / 崩溃处理器（真机闪退排查用）。
 */
public class XiangqiApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        Diag.install(this);
        Diag.mark("app.onCreate");
    }
}
