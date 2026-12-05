/*
 * 弈境·中国象棋 · APK 原生桥垫片（页面 onPageFinished 后由 MainActivity 注入，不属于 Web 资源）
 *
 * 作用：游戏里的「导出对局数据」用 <a download> + Blob URL 触发浏览器下载；
 * WebView 不会自己处理 blob: 下载，所以这里拦截带 download 属性的 <a> 点击，
 * 把 Blob 内容读成文本后交给 XiangqiNative.saveFile，落到手机
 * Download/DSH-Go/弈境/（API<29 无权限时为应用私有 exports/ 目录）。
 *
 * 幂等：重复注入无副作用；XiangqiNative 不存在（普通浏览器）时完全不动页面。
 * src/ 集成 v1.8 存档导入导出时可继续直接调用 window.XiangqiNative，本垫片不冲突。
 */
(function () {
  'use strict';
  if (typeof window === 'undefined') return;
  if (window.__xiangqiNativeShimInstalled) return;
  window.__xiangqiNativeShimInstalled = true;

  var native = window.XiangqiNative;
  if (!native || typeof native.saveFile !== 'function') return;

  function toast(message) {
    try { native.toast(String(message)); } catch (e) { /* 静默 */ }
  }

  function saveBlob(url, fileName) {
    try {
      fetch(url)
        .then(function (res) { return res.text(); })
        .then(function (text) {
          var result = native.saveFile(fileName, text);
          if (typeof result === 'string' && result.indexOf('err:') === 0) {
            toast('保存失败：' + result.slice(4));
          } else if (typeof result === 'string' && result.indexOf('ok:') === 0) {
            toast('已保存：' + result.slice(3));
          }
        })
        .catch(function (err) {
          toast('导出失败：' + (err && err.message ? err.message : err));
        });
    } catch (e) {
      toast('导出失败：' + e);
    }
  }

  var originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    try {
      var href = this.href || '';
      var download = this.getAttribute('download');
      if (download && (href.indexOf('blob:') === 0 || href.indexOf('data:') === 0)) {
        saveBlob(href, download || 'xiangqi-数据.json');
        return;
      }
    } catch (e) { /* 回落浏览器默认行为 */ }
    return originalClick.apply(this, arguments);
  };
})();
