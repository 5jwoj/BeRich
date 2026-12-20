/**
 * ks_ck_status.js —— 查看 Loon 里已抓到的快手极速版 Cookie 状态（generic 脚本，手动运行）
 *
 * 运行方式：Loon → 配置 → 脚本（或插件详情里的 Generic 动作）→「快手 Cookie 状态」
 * 效果：弹一条通知（点击通知把完整 ks_ck 复制到剪贴板）+ 在 Loon 内显示摘要。
 * 说明：只显示元信息，不在日志里打印 Cookie 明文。
 */

'use strict';

(function () {
  var ck = $persistentStore.read('ks_ck') || '';
  var meta = null;
  try { meta = JSON.parse($persistentStore.read('ks_ck_meta') || 'null'); } catch (e) {}

  if (!ck || !meta) {
    $done({
      title: '快手 Cookie 状态',
      content: '还没有抓到 ks_ck。\n\n请确认：\n1. Loon 已开启 MITM 且已安装证书\n2. 本插件已启用\n3. 打开快手极速版 → 进入「去赚钱 / 任务中心」等 H5 页面'
    });
    return;
  }

  var now = Date.now();
  var ts = Number(meta.ts || 0);
  var hours = ts ? Math.round((now - ts) / 360000) / 10 : -1;
  var fields = Array.isArray(meta.fields) ? meta.fields.join(', ') : '';
  var lines = [
    '账号：ud_' + meta.ud,
    'egid：' + (meta.egid ? '有（App 包，写接口可用）' : '无（仅网页包）'),
    '字段：' + meta.fieldCount + ' 项' + (fields ? '（' + fields + '）' : ''),
    'Cookie：' + meta.len + ' 字符 · api_st ' + meta.apiLen + ' 字符',
    '抓取：' + (meta.capturedAt || '-') + (hours >= 0 ? '（' + hours + ' 小时前）' : ''),
    '来源：' + (meta.host || '-')
  ];

  $notification.post(
    '快手极速版 Cookie（点击复制 ks_ck）',
    'ud_' + meta.ud + ' · ' + meta.fieldCount + ' 字段 · ' + meta.len + ' 字符',
    '抓取于 ' + (meta.capturedAt || '-') + '，点击本条通知把完整 Cookie 复制到剪贴板',
    { clipboard: ck }
  );

  $done({
    title: '快手 Cookie 状态',
    content: lines.join('\n') + '\n\n已发一条通知：点击通知即可复制完整 ks_ck。'
  });
})();
