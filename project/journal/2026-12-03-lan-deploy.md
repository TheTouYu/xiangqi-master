# 2026-12-03 · 局域网部署（v1.0.1）

## 做了什么
- 新增 tools/lan-server.mjs：零依赖静态服务器，把 dist/ 以生产模式提供给局域网（0.0.0.0:8080）。
  安全路径拼接、MIME、目录 index、HTML no-store / 静态资源 10min 缓存、CSP、/__health、启动打印所有 IPv4 局域网地址。
- npm run serve:lan；README 增加「局域网部署」章节。
- 本机地址：wlan0 192.168.5.6（手机 WiFi）、rmnet 10.19.160.74（移动数据）、tun 172.19.0.1（VPN）。
- 真浏览器 E2E 直接打 http://192.168.5.6:8080/：启动/菜单/帮助/重置确认/选关/对局/Worker 回着/悔棋/胜利解锁/挑战下一阶/认输 全通过，CSP 下零 console 错误。
- 生成局域网二维码：shots/lan-qr.png（同时复制到 /sdcard/Download/DSH-Go/棋圣象棋/局域网二维码.png）。

## 注意
- 其他设备需与手机同一 Wi-Fi；若路由器开 AP 隔离则无法互访，可改用手机热点。
- 8080 被占用时 PORT=8090 起新端口；dev server 仍为 5175（开发热更新，不用于对外）。
