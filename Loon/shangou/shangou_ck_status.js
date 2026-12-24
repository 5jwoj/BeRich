/**
 * shangou_ck_status.js —— 查看淘宝闪购 Cookie 抓取状态（Loon generic 脚本，手动运行）
 *
 * 运行方式：Loon → 插件详情 →「淘宝闪购 CK 状态」
 * 作用：查看最近一次是否命中抓取、已累积的域名与 Cookie 长度、缺失字段及同步模式。
 * 说明：只展示掩码与字段名，不打印或泄露 Cookie 原文。
 */

'use strict';

(function () {
  var debug = null;
  var meta = null;
  try { debug = JSON.parse($persistentStore.read('sgqx.debug') || 'null'); } catch (e) {}
  try { meta = JSON.parse($persistentStore.read('sgqx.acc.meta') || 'null'); } catch (e) {}

  if (!debug) {
    $done({
      title: '淘宝闪购 CK 状态',
      content: '尚未命中任何请求。\n\n请检查：\n1. Loon 已开启 MITM，且证书已在「设置 → 通用 → 关于本机 → 证书信任设置」中信任\n2. 本插件与「总开关」均已开启\n3. 重新打开淘宝 App → 淘宝闪购 → 幸运星页（或饿了么活动页）停留 2–3 秒'
    });
    return;
  }

  var hosts = (meta && meta.hosts) ? Object.keys(meta.hosts) : (debug.host ? [debug.host] : []);
  var missing = Array.isArray(debug.missing) && debug.missing.length ? debug.missing.join('、') : '无';
  var device = Array.isArray(debug.device) && debug.device.length ? debug.device.join('、') : '未抓到';
  var refreshed = Array.isArray(debug.refreshed) && debug.refreshed.length ? debug.refreshed.join('、') : '无';
  var atText = debug.at ? new Date(Number(debug.at) * 1000).toLocaleString() : '-';

  var lines = [
    '最近命中：' + (debug.host || '-'),
    '命中时间：' + atText,
    '账号掩码：' + (debug.unb || '未取到'),
    '同步模式：' + (debug.mode || '未配置'),
    '是否齐备：' + (debug.ready ? '✅ 已齐备（可同步）' : '⏳ 累积中（未齐备）'),
    'Cookie 长度：' + (debug.len || 0) + ' 字符（需 ≥400）',
    '缺少字段：' + missing,
    '真机令牌：' + device,
    '响应刷新：' + refreshed,
    '已收域名：' + (hosts.length ? hosts.join(', ') : '-')
  ];

  $done({
    title: '淘宝闪购 CK 状态',
    content: lines.join('\n')
  });
})();
