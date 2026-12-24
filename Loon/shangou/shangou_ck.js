/*
 * 淘宝闪购（饿了么）· 幸运星 / 免单 登录态抓取 → 青龙 / Webhook
 * Loon 插件脚本（response 头阶段，requires_body=false）
 *
 * 原作者：yang7758258（Mist）· https://github.com/yang7758258/ohhh_QL-Script
 *   QX 原脚本：shangou_qx_ck.js（设计参考 Ferry — https://github.com/lonelyman0108/ferry）
 * Loon 改写：5jwoj · https://github.com/5jwoj/BeRich/tree/main/Loon/shangou
 *
 * 抓取点：waimai-guide.ele.me 的 /h5/ 请求（淘宝闪购 / 饿了么 App 内活动页必经的 H5 mtop 网关）
 *   - 请求头 Cookie                      → SID / cookie2 / unb（账号身份）
 *   - 请求头 x-umt / x-utdid / x-ele-ua  → 真机令牌（青龙脚本领奖的硬门槛）
 *   - 响应头 Set-Cookie                  → _m_h5_tk / tfstk 等（会话续期与附属字段）
 *
 * 行为与 QX 原脚本一致：
 *   1) 只读请求/响应头，永远 $done({}) 原样放行，不改包、不发业务请求
 *   2) Cookie 常分散在多个请求里：按「同名取最新」本地累积（30 分钟有效），字段齐了才推
 *   3) 校验：缺 SID / cookie2 / unb（小程序通道）硬拦；Cookie < 400 字符硬拦；缺 x-umt 只告警
 *   4) 去重：身份指纹（SID+cookie2+unb+真机令牌）变化立刻推；仅附属字段轮转受 interval
 *      （默认 180s）与 refreshHours（默认 6h）约束；完全一致静默
 *   5) 青龙 OpenAPI：token 缓存、按 unb 合并（保留其他账号）、禁用时自动启用
 *   6) 通知只写账号掩码与字段名，不写登录态原文
 *
 * 配置（优先级从高到低）：
 *   A. Loon 插件「淘宝闪购 · 自动取CK」参数（$argument）：enable / mode / qlUrl / qlId / qlSecret / hook / hookToken
 *      非空项优先；只填了 qlUrl+qlId+qlSecret 而 mode 留空时，自动按 ql 处理
 *   B. BoxJS 面板「淘宝闪购取CK (Loon)」（订阅 BeRich_Loon.boxjs.json）：sg_loon_* 全套设置
 *   C. 默认值：SHANGOU_CK / merge / 180s / 6h / alert=1
 *
 * 安全：登录态只存在本机 Loon 持久化存储（sgqx.acc.* 累积碎片 / sgqx.last.* 摘要）与你的青龙/Webhook；
 *      通知、日志、调试摘要里都不含 Cookie 原文。
 */

'use strict';

/* ==================================================================
 * 0. 常量
 * ================================================================== */

var VERSION = '1.0.2-loon';

// 抓取域名（与同步侧解耦）
var CAPTURE_HOST = 'waimai-guide.ele.me';

// 必要 Cookie 名（缺 unb 说明抓的是小程序通道，推上去也必然失效）
var REQUIRED_COOKIES = ['SID', 'cookie2', 'unb'];
// 真机令牌（有则更强，缺 x-umt 时青龙脚本领奖会被判 RISK_USER）
var DEVICE_HEADERS = ['x-umt', 'x-utdid', 'x-ele-ua'];

// 本地存储键（保持与 QX 原脚本相同前缀，便于对照）
var K_LAST = 'sgqx.last.';        // 每账号上次回传的指纹
var K_WARN = 'sgqx.warn.';        // 提示节流
var K_TOKEN = 'sgqx.ql.token';    // 青龙 token 缓存
var K_DEBUG = 'sgqx.debug';       // 最近一次抓取摘要（排错用，不含原文）
var K_ACC = 'sgqx.acc.cookie';    // 累积的 Cookie 碎片（含敏感值，仅本机）
var K_ACC_META = 'sgqx.acc.meta'; // 累积的元信息：unb / 设备令牌 / 时间
var ACC_TTL_MS = 30 * 60 * 1000;  // 超过 30 分钟的碎片作废，避免串号

// BoxJS 设置项 id（与 boxjs/BeRich_Loon.boxjs.json 里「淘宝闪购取CK (Loon)」的 settings[].id 一致）
var BOX_KEY = {
  enable: 'sg_loon_enable',
  mode: 'sg_loon_mode',
  qlUrl: 'sg_loon_qlurl',
  qlId: 'sg_loon_qlid',
  qlSecret: 'sg_loon_qlsecret',
  qlName: 'sg_loon_qlname',
  qlMode: 'sg_loon_qlmode',
  hook: 'sg_loon_hook',
  hookToken: 'sg_loon_hooktoken',
  interval: 'sg_loon_interval',
  refreshHours: 'sg_loon_refreshhours',
  alert: 'sg_loon_alert'
};

var HTTP_TIMEOUT_MS = 5000;        // 单个 HTTP 请求超时
var SAFETY_TIMEOUT_MS = 20000;     // 整脚本兜底超时（到点强制 $done；覆盖青龙 token→查→写→启用 的最坏耗时）
var WARN_INTERVAL_MS = 60 * 60 * 1000;
var QL_TOKEN_KEEP_MS = 24 * 60 * 60 * 1000;

// 当前生效配置（每次脚本运行由 resolveConfig 生成）
var CONFIG = {
  enable: true, mode: '', qlUrl: '', qlId: '', qlSecret: '', qlName: 'SHANGOU_CK',
  qlMode: 'merge', hook: '', hookToken: '', interval: 180, refreshHours: 6, alert: 1
};

/* ==================================================================
 * 1. Loon 运行时适配
 * ================================================================== */

function readStore(key) {
  try {
    var v = $persistentStore.read(key);
    return v === undefined || v === null ? '' : String(v);
  } catch (e) { return ''; }
}

// Loon 写入顺序：$persistentStore.write(value, key)
function writeStore(value, key) {
  try { return $persistentStore.write(value === undefined || value === null ? '' : String(value), key); } catch (e) { return false; }
}

function logLine(msg) {
  try { console.log('[闪购取CK] ' + msg); } catch (e) { /* 忽略 */ }
}

// 通知只写字段名与状态，绝不写登录态原文
function notify(title, subtitle, body) {
  try { $notification.post(title, subtitle, body); } catch (e) { /* 通知失败不影响主流程 */ }
}

function warnOnce(kind, subtitle, body) {
  warnOnceRate(kind, WARN_INTERVAL_MS, subtitle, body);
}

function warnOnceRate(kind, intervalMs, subtitle, body) {
  var key = K_WARN + kind;
  var now = Date.now();
  var last = Number(readStore(key) || 0);
  if (now - last < intervalMs) return;
  writeStore(String(now), key);
  notify('闪购取CK', subtitle, body);
}

// Loon $httpClient 适配：回调 (err, {status, headers, body})
function httpRequest(opts, cb) {
  var called = false;
  var timer = null;
  function clear() {
    try { if (timer) clearTimeout(timer); } catch (e) { /* 忽略 */ }
  }
  function once(err, res) {
    if (called) return;
    called = true;
    clear();
    cb(err, res);
  }
  try {
    timer = setTimeout(function () { once(new Error('请求超时')); }, HTTP_TIMEOUT_MS);
  } catch (e) { timer = null; }

  var method = String(opts.method || 'GET').toLowerCase();
  var fn = (typeof $httpClient !== 'undefined' && $httpClient && typeof $httpClient[method] === 'function')
    ? $httpClient[method] : null;
  if (!fn) {
    once(new Error('当前环境不支持 HTTP ' + method));
    return;
  }
  var o = { url: opts.url, headers: opts.headers || {}, timeout: HTTP_TIMEOUT_MS };
  if (opts.body !== undefined && opts.body !== null) o.body = opts.body;
  try {
    fn.call($httpClient, o, function (err, resp, data) {
      if (err) return once(new Error(String(err)));
      var status = 0;
      if (resp) status = Number(resp.status !== undefined ? resp.status : resp.statusCode) || 0;
      var body = data === undefined || data === null ? '' : data;
      if (typeof body !== 'string') body = String(body);
      once(null, { status: status, headers: (resp && resp.headers) || {}, body: body });
    });
  } catch (e) {
    once(e);
  }
}

/* ==================================================================
 * 2. 配置解析（Loon [Argument] 参数 → BoxJS → 默认值）
 * ================================================================== */

function isBlank(v) {
  return v === undefined || v === null || String(v).trim() === '';
}

// 归一化 $argument：Loon 插件对象为 Object；兼容 String（JSON 或 k=v&k2=v2）形式
function parseArgument(raw) {
  if (raw === undefined || raw === null) return {};
  if (typeof raw === 'object') {
    var out = {};
    for (var k in raw) {
      if (!Object.prototype.hasOwnProperty.call(raw, k)) continue;
      var v = raw[k];
      if (v === undefined || v === null) continue;
      if (typeof v === 'object') continue;
      out[k] = v;
    }
    return out;
  }
  var s = String(raw).trim();
  if (!s) return {};
  if (s.charAt(0) === '{') {
    try {
      var j = JSON.parse(s);
      return (j && typeof j === 'object') ? j : {};
    } catch (e) { return {}; }
  }
  return parseQuery(s);
}

function decodeComponent(s) {
  try { return decodeURIComponent(String(s).replace(/\+/g, ' ')); } catch (e) { return null; }
}

function parseQuery(s) {
  var out = {};
  if (!s) return out;
  var parts = String(s).split('&');
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i];
    if (!part) continue;
    var eq = part.indexOf('=');
    var k = decodeComponent(eq >= 0 ? part.slice(0, eq) : part);
    var v = decodeComponent(eq >= 0 ? part.slice(eq + 1) : '');
    if (k === null || v === null) continue;
    if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = v;
  }
  return out;
}

function argStr(arg, key) {
  if (!arg || !Object.prototype.hasOwnProperty.call(arg, key)) return '';
  var v = arg[key];
  if (v === undefined || v === null || typeof v === 'object') return '';
  return String(v).trim();
}

function argBool(arg, key, dflt) {
  if (!arg || !Object.prototype.hasOwnProperty.call(arg, key)) return dflt;
  var v = arg[key];
  if (v === undefined || v === null || v === '') return dflt;
  if (typeof v === 'boolean') return v;
  return !/^(0|false|off|no)$/i.test(String(v).trim());
}

function boxStr(key) {
  return String(readStore(key) || '').trim();
}

function boxNum(key, dflt) {
  var raw = boxStr(key);
  if (raw === '') return dflt;
  var n = Number(raw);
  return isFinite(n) ? n : dflt;
}

function normMode(s) {
  s = String(s || '').trim().toLowerCase();
  return (s === 'ql' || s === 'http' || s === 'both') ? s : '';
}

function noSpace(s) {
  return String(s || '').replace(/\s+/g, '');
}

// resolveConfig：Loon 插件参数（非空项）> BoxJS > 默认值
function resolveConfig(rawArg) {
  var arg = parseArgument(rawArg);
  var cfg = {};

  // 总开关：默认开；插件开关关 或 BoxJS 填了 0/false/off 都算关
  var boxEnableOff = /^(0|false|off|no)$/i.test(boxStr(BOX_KEY.enable));
  cfg.enable = argBool(arg, 'enable', true) && !boxEnableOff;

  // 青龙 / Webhook 字段：参数优先，其次 BoxJS
  cfg.qlUrl = noSpace(argStr(arg, 'qlUrl') || boxStr(BOX_KEY.qlUrl)).replace(/\/+$/, '');
  cfg.qlId = noSpace(argStr(arg, 'qlId') || boxStr(BOX_KEY.qlId));
  cfg.qlSecret = noSpace(argStr(arg, 'qlSecret') || boxStr(BOX_KEY.qlSecret));
  cfg.hook = noSpace(argStr(arg, 'hook') || boxStr(BOX_KEY.hook));
  cfg.hookToken = noSpace(argStr(arg, 'hookToken') || boxStr(BOX_KEY.hookToken));

  // 同步方式：参数 > BoxJS > 自动（填了青龙三项就按 ql）
  var mode = normMode(argStr(arg, 'mode')) || normMode(boxStr(BOX_KEY.mode));
  if (!mode && cfg.qlUrl && cfg.qlId && cfg.qlSecret) mode = 'ql';
  cfg.mode = mode;

  cfg.qlName = noSpace(boxStr(BOX_KEY.qlName) || 'SHANGOU_CK') || 'SHANGOU_CK';
  cfg.qlMode = /^replace$/i.test(boxStr(BOX_KEY.qlMode)) ? 'replace' : 'merge';
  cfg.interval = Math.max(0, boxNum(BOX_KEY.interval, 180));
  cfg.refreshHours = Math.max(0, boxNum(BOX_KEY.refreshHours, 6));
  cfg.alert = /^(0|false|off|no)$/i.test(boxStr(BOX_KEY.alert)) ? 0 : 1;

  return cfg;
}

/* ==================================================================
 * 3. 取值语义层
 * ================================================================== */

function headerValues(headers, name) {
  var out = [];
  if (!headers) return out;
  var lower = String(name).toLowerCase();
  for (var k in headers) {
    if (!Object.prototype.hasOwnProperty.call(headers, k)) continue;
    if (String(k).toLowerCase() !== lower) continue;
    var v = headers[k];
    if (Array.isArray(v)) {
      for (var i = 0; i < v.length; i++) out.push(String(v[i]));
    } else if (v !== undefined && v !== null) {
      var s = String(v);
      // 部分运行时把多条 Set-Cookie 用换行拼在一起
      if (lower === 'set-cookie' && s.indexOf('\n') >= 0) {
        var lines = s.split('\n');
        for (var j = 0; j < lines.length; j++) if (lines[j].trim()) out.push(lines[j]);
      } else {
        out.push(s);
      }
    }
  }
  return out;
}

function headerValue(headers, name) {
  var vs = headerValues(headers, name);
  return vs.length ? vs[0] : undefined;
}

// 解析一条 Cookie 头为 [{name, value}]，保留顺序
function parseCookieHeader(line) {
  var out = [];
  var parts = String(line || '').split(';');
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i].trim();
    if (!p) continue;
    var eq = p.indexOf('=');
    if (eq <= 0) continue;
    var name = p.slice(0, eq).trim();
    var value = p.slice(eq + 1);
    if (value.length >= 2 && value.charAt(0) === '"' && value.charAt(value.length - 1) === '"') {
      value = value.slice(1, -1);
    }
    out.push({ name: name, value: value });
  }
  return out;
}

// 解析一条 Set-Cookie 的「名=值」部分（属性全丢弃）
function parseSetCookie(line) {
  var first = String(line || '').split(';')[0];
  var eq = first.indexOf('=');
  if (eq <= 0) return null;
  return { name: first.slice(0, eq).trim(), value: first.slice(eq + 1).trim() };
}

function cookieGet(list, name) {
  for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i].value;
  return undefined;
}

function cookieSet(list, name, value) {
  for (var i = 0; i < list.length; i++) {
    if (list[i].name === name) { list[i].value = value; return; }
  }
  list.push({ name: name, value: value });
}

function cookieSerialize(list) {
  var out = [];
  for (var i = 0; i < list.length; i++) {
    if (!list[i].name) continue;
    out.push(list[i].name + '=' + list[i].value);
  }
  return out.join('; ');
}

/* ==================================================================
 * 4. 抓取 + 校验
 * ================================================================== */

function hostOf(url) {
  var m = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^\/?#]*)/.exec(String(url || ''));
  if (!m) return '';
  var authority = m[1];
  var at = authority.lastIndexOf('@');
  if (at >= 0) authority = authority.slice(at + 1);
  var host = authority.charAt(0) === '[' ? authority.slice(1, authority.indexOf(']')) : authority.split(':')[0];
  return host.toLowerCase().replace(/\.$/, '');
}

function pathOf(url) {
  var m = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/?#]*([^?#]*)/.exec(String(url || ''));
  return (m && m[1]) || '/';
}

// 可收的域名：waimai-guide.ele.me 为主；饿了么 / 淘宝系域名抓到也累积
function isCaptureHost(host) {
  var h = String(host || '').toLowerCase();
  if (!h) return false;
  if (h === CAPTURE_HOST) return true;
  if (/(^|\.)ele\.me$/.test(h)) return true;
  if (/(^|\.)taobao\.com$/.test(h)) return true;
  return false;
}

function collect(req, res) {
  var url = (req && req.url) || '';
  var host = hostOf(url);
  if (!isCaptureHost(host)) return null;
  // 主抓取点只认 /h5/；与插件规则一致，也防止规则放宽时误抓其他路径
  if (host === CAPTURE_HOST && pathOf(url).indexOf('/h5/') !== 0) return null;

  var list = [];
  // ① 请求头 Cookie：账号身份的主来源
  var reqCookies = headerValues(req && req.headers, 'cookie');
  for (var i = 0; i < reqCookies.length; i++) {
    var parsed = parseCookieHeader(reqCookies[i]);
    for (var j = 0; j < parsed.length; j++) cookieSet(list, parsed[j].name, parsed[j].value);
  }
  // ② 响应头 Set-Cookie：会话续期与附属字段（_m_h5_tk / tfstk …）
  var setCookies = headerValues(res && res.headers, 'set-cookie');
  var refreshed = [];
  for (var k = 0; k < setCookies.length; k++) {
    var sc = parseSetCookie(setCookies[k]);
    if (!sc || !sc.name) continue;
    cookieSet(list, sc.name, sc.value);
    refreshed.push(sc.name);
  }
  // ③ 真机令牌：只在请求头里出现
  var device = {};
  for (var d = 0; d < DEVICE_HEADERS.length; d++) {
    var v = headerValue(req && req.headers, DEVICE_HEADERS[d]);
    if (v) device[DEVICE_HEADERS[d]] = v;
  }

  // ④ 合并历史累积碎片：同名以本次为准，旧碎片补缺
  var merged = loadAccum();
  for (var m = 0; m < list.length; m++) cookieSet(merged, list[m].name, list[m].value);

  var meta = loadAccMeta();
  var devMerged = {};
  var dk;
  for (dk in (meta.device || {})) if (Object.prototype.hasOwnProperty.call(meta.device, dk)) devMerged[dk] = meta.device[dk];
  for (dk in device) if (Object.prototype.hasOwnProperty.call(device, dk)) devMerged[dk] = device[dk];
  if (!devMerged['x-umt'] && meta.umt) devMerged['x-umt'] = meta.umt;

  var cookieStr = cookieSerialize(merged);
  // 立刻落盘，供后续请求补齐（仅本机持久化存储，含敏感值）
  if (list.length) {
    try {
      writeStore(cookieStr, K_ACC);
      var prevMeta = loadAccMeta();
      var hosts = prevMeta.hosts || {};
      var names = [];
      for (var q = 0; q < list.length; q++) if (list[q].name) names.push(list[q].name);
      hosts[host] = { names: names.slice(0, 12), at: Math.floor(Date.now() / 1000), len: cookieStr.length };
      writeStore(JSON.stringify({
        device: devMerged, at: Date.now(), unb: cookieValue(merged, 'unb') || '', hosts: hosts
      }), K_ACC_META);
    } catch (e) { /* 存储失败不影响本次 */ }
  }

  return {
    host: host,
    path: pathOf(url),
    list: merged,
    cookie: cookieStr,
    refreshed: refreshed,
    device: devMerged,
    ua: headerValue(req && req.headers, 'user-agent') || '',
    partial: cookieStr.length < 200,
    at: Date.now()
  };
}

// ---- 累积层 ----

function loadAccMeta() {
  try {
    var raw = readStore(K_ACC_META);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch (e) { return {}; }
}

function accFresh() {
  var meta = loadAccMeta();
  if (!meta.at) return false;
  return (Date.now() - Number(meta.at)) < ACC_TTL_MS;
}

function loadAccum() {
  var list = [];
  if (!accFresh()) return list;
  try {
    var raw = readStore(K_ACC);
    if (raw) list = parseCookieHeader(raw);
  } catch (e) { list = []; }
  return list;
}

function cookieValue(list, name) {
  for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i].value;
  return '';
}

function clearAccum() {
  try { writeStore('', K_ACC); writeStore('', K_ACC_META); } catch (e) { /* 忽略 */ }
}

// 校验：返回 problems（含 ready / missing 附加属性）
function validate(hit) {
  var problems = [];
  var missing = [];
  var cookie = hit.cookie || '';
  // 真实长度 1080–1265 字符，门槛 400 避免收进只有会话票据的半截 Cookie
  if (cookie.length < 400) problems.push('Cookie 过短（' + cookie.length + ' 字符，需 ≥400）');
  for (var i = 0; i < REQUIRED_COOKIES.length; i++) {
    var name = REQUIRED_COOKIES[i];
    if (cookieGet(hit.list, name) === undefined) { problems.push('缺少 ' + name); missing.push(name); }
  }
  if (!hit.device['x-umt']) problems.push('未抓到 x-umt');
  problems.ready = missing.length === 0 && cookie.length >= 400;
  problems.missing = missing;
  return problems;
}

/* ==================================================================
 * 5. 去重层
 * ================================================================== */

function fnv1a(s) {
  var h = 0x811c9dc5;
  s = String(s);
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return ('0000000' + h.toString(16)).slice(-8);
}

function unbOf(hit) {
  var v = cookieGet(hit.list, 'unb');
  return v ? String(v) : '';
}

// 身份指纹只覆盖 SID / cookie2 / unb + 真机令牌；_m_h5_tk / tfstk 轮转不参与
function identityHash(hit) {
  var parts = [];
  for (var i = 0; i < REQUIRED_COOKIES.length; i++) {
    var n = REQUIRED_COOKIES[i];
    parts.push(n + '=' + (cookieGet(hit.list, n) || ''));
  }
  for (var d = 0; d < DEVICE_HEADERS.length; d++) {
    var dn = DEVICE_HEADERS[d];
    parts.push(dn + '=' + (hit.device[dn] || ''));
  }
  return fnv1a(parts.join('|'));
}

function shouldPush(hit) {
  var id = unbOf(hit) || fnv1a(hit.cookie);
  var last = null;
  try { last = JSON.parse(readStore(K_LAST + id) || 'null'); } catch (e) { last = null; }
  var now = Date.now();
  var hash = identityHash(hit);
  var full = fnv1a(hit.cookie);
  if (!last) return { push: true, why: '首次抓取', id: id, hash: hash, full: full };
  if (last.hash !== hash) return { push: true, why: '身份变化（SID/设备令牌）', id: id, hash: hash, full: full };
  if (last.full === full) return { push: false, why: 'Cookie 与上次一致', id: id };
  if (CONFIG.interval > 0 && now - (last.at || 0) < CONFIG.interval * 1000) {
    return { push: false, why: '附属字段刷新，未到最小间隔', id: id };
  }
  if (CONFIG.refreshHours > 0 && now - (last.at || 0) < CONFIG.refreshHours * 3600 * 1000) {
    return { push: false, why: '附属字段刷新，未到定期刷新周期', id: id };
  }
  return { push: true, why: '定期刷新全量 Cookie', id: id, hash: hash, full: full };
}

function markPushed(id, hash, full) {
  writeStore(JSON.stringify({ hash: hash, full: full, at: Date.now() }), K_LAST + id);
}

/* ==================================================================
 * 6. 青龙 OpenAPI（写环境变量）
 * ================================================================== */

// 把可能混进错误信息里的凭据抹掉
function scrub(s) {
  var out = String(s === undefined || s === null ? '' : s);
  out = out.replace(/client_secret=[^&\s"']*/gi, 'client_secret=***');
  out = out.replace(/client_id=[^&\s"']*/gi, 'client_id=***');
  out = out.replace(/hooks?\/[A-Za-z0-9_\-]+/gi, 'hook/***');
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer ***');
  out = out.replace(/(SID|cookie2|_m_h5_tk|tfstk)=[^;&\s"']*/g, '$1=***');
  return out.length > 200 ? out.slice(0, 200) + '…' : out;
}

function qlBase() {
  return String(CONFIG.qlUrl || '').replace(/\/+$/, '');
}

function qlCacheKey() {
  return qlBase() + '|' + CONFIG.qlId;
}

function qlCall(method, path, token, body, cb) {
  var headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  httpRequest({
    url: qlBase() + path,
    method: method,
    headers: headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  }, function (err, res) {
    if (err) return cb(new Error('连接青龙失败：' + scrub(err.message)));
    var parsed = null;
    try { parsed = JSON.parse(res.body); } catch (e) { parsed = null; }
    if (!parsed) return cb(new Error('青龙返回 HTTP ' + res.status + '，响应不是 JSON'));
    if (res.status === 401) {
      var e401 = new Error('青龙返回 401：应用凭据无效或缺少环境变量权限');
      e401.auth = true;
      return cb(e401);
    }
    if (Number(parsed.code) !== 200) {
      var e2 = new Error('青龙返回 code ' + parsed.code + '：' + scrub(parsed.message || ''));
      e2.auth = Number(parsed.code) === 401;
      return cb(e2);
    }
    cb(null, parsed.data);
  });
}

function qlToken(cb) {
  var cached = null;
  try { cached = JSON.parse(readStore(K_TOKEN) || 'null'); } catch (e) { cached = null; }
  if (cached && cached.key === qlCacheKey()) {
    var exp = Number(cached.exp || 0);
    if (!exp || exp - Date.now() > QL_TOKEN_KEEP_MS) return cb(null, cached.token);
  }
  var qs = '?client_id=' + encodeURIComponent(CONFIG.qlId) + '&client_secret=' + encodeURIComponent(CONFIG.qlSecret);
  qlCall('GET', '/open/auth/token' + qs, '', undefined, function (err, data) {
    if (err) return cb(err);
    if (!data || !data.token) return cb(new Error('青龙未返回 token'));
    var expMs = Number(data.expiration || 0);
    writeStore(JSON.stringify({ key: qlCacheKey(), token: data.token, exp: expMs }), K_TOKEN);
    cb(null, data.token);
  });
}

function qlForgetToken() {
  writeStore('', K_TOKEN);
}

// 按 unb 合并：保留别人的账号，只替换/追加当前这条（分隔符 &）
function mergeAccountLine(existing, line, unb) {
  var cur = String(existing || '').trim();
  if (!cur) return line;
  var parts = cur.split(/[\n&]+/);
  var out = [];
  var replaced = false;
  for (var i = 0; i < parts.length; i++) {
    var t = parts[i].trim();
    if (!t) continue;
    var m = /unb=(\d+)/.exec(t);
    var tUnb = m ? m[1] : '';
    if (unb && tUnb === unb) {
      if (!replaced) { out.push(line); replaced = true; }
      continue;
    }
    out.push(t);
  }
  if (!replaced) out.push(line);
  return out.join('&');
}

function qlUpsert(line, unb, cb) {
  qlToken(function (err, token) {
    if (err) return cb(err);
    var search = '/open/envs?searchValue=' + encodeURIComponent(CONFIG.qlName);
    qlCall('GET', search, token, undefined, function (e1, list) {
      if (e1) {
        if (e1.auth) qlForgetToken();
        return cb(e1);
      }
      var rows = Array.isArray(list) ? list : [];
      var target = null;
      for (var i = 0; i < rows.length; i++) {
        if (rows[i] && rows[i].name === CONFIG.qlName) { target = rows[i]; break; }
      }
      var value = CONFIG.qlMode === 'replace' ? line : mergeAccountLine(target ? target.value : '', line, unb);
      var remarks = target && target.remarks ? target.remarks : 'sgqx:' + unb;

      if (!target) {
        qlCall('POST', '/open/envs', token, [{ name: CONFIG.qlName, value: value, remarks: remarks }], function (e2, created) {
          if (e2) {
            if (e2.auth) qlForgetToken();
            return cb(e2);
          }
          var id = created && created[0] ? created[0].id : 0;
          if (!id) return cb(null, { action: 'created' });
          qlCall('PUT', '/open/envs/enable', token, [id], function () { cb(null, { action: 'created' }); });
        });
        return;
      }
      // 青龙 env status：0 = 启用，1 = 停用（原 QX 脚本此处判断写反了，Loon 版已修正）
      if (target.value === value) {
        if (Number(target.status) !== 0) {
          qlCall('PUT', '/open/envs/enable', token, [target.id], function () { cb(null, { action: 'enabled' }); });
          return;
        }
        return cb(null, { action: 'unchanged' });
      }
      qlCall('PUT', '/open/envs', token, { id: target.id, name: CONFIG.qlName, value: value, remarks: remarks }, function (e3) {
        if (e3) {
          if (e3.auth) qlForgetToken();
          return cb(e3);
        }
        if (Number(target.status) !== 0) {
          qlCall('PUT', '/open/envs/enable', token, [target.id], function () { cb(null, { action: 'updated' }); });
          return;
        }
        cb(null, { action: 'updated' });
      });
    });
  });
}

/* ==================================================================
 * 7. Webhook（可选，带共享令牌）
 * ================================================================== */

function hookPush(hit, line, cb) {
  var payload = {
    source: 'taobao-shangou-lucky-star',
    host: hit.host,
    unb: unbOf(hit),
    line: line,
    cookie: hit.cookie,
    umt: hit.device['x-umt'] || '',
    utdid: hit.device['x-utdid'] || '',
    eleUa: hit.device['x-ele-ua'] || '',
    ua: hit.ua,
    capturedAt: Math.floor(hit.at / 1000),
    refreshed: hit.refreshed
  };
  var headers = { 'Content-Type': 'application/json' };
  if (CONFIG.hookToken) headers['X-SGQX-Token'] = CONFIG.hookToken;
  httpRequest({ url: CONFIG.hook, method: 'POST', headers: headers, body: JSON.stringify(payload) }, function (err, res) {
    if (err) return cb(err);
    if (res.status < 200 || res.status >= 300) return cb(new Error('Webhook 返回 HTTP ' + res.status));
    cb(null, { action: 'posted' });
  });
}

/* ==================================================================
 * 8. 组装一行「备注#Cookie#umt#utdid#eleUa」
 * ================================================================== */

function maskUnb(unb) {
  var s = String(unb || '');
  if (s.length <= 4) return s ? s.slice(0, 1) + '***' : '未取到';
  return s.slice(0, 2) + '***' + s.slice(-2);
}

function buildLine(hit) {
  var unb = unbOf(hit);
  var alias = '闪购' + (unb ? maskUnb(unb) : '');
  var cookie = String(hit.cookie || '').replace(/[\r\n]+/g, ' ').replace(/#/g, '%23');
  var umt = String(hit.device['x-umt'] || '').replace(/#/g, '%23');
  var utdid = String(hit.device['x-utdid'] || '').replace(/#/g, '%23');
  var eleUa = String(hit.device['x-ele-ua'] || '').replace(/#/g, '%23');
  return alias + '#' + cookie + '#' + umt + '#' + utdid + '#' + eleUa;
}

// 手动状态动作（generic）：输出最近一次命中摘要与排查提示，不含任何登录态原文
function agoText(ms) {
  var s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return s + ' 秒前';
  if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
  if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
  return Math.floor(s / 86400) + ' 天前';
}

function showStatus() {
  var lines = [];
  var dbg = null;
  try { dbg = JSON.parse(readStore(K_DEBUG) || 'null'); } catch (e) { dbg = null; }

  var ch = [];
  if (CONFIG.qlUrl && CONFIG.qlId && CONFIG.qlSecret) ch.push('青龙已配齐');
  else ch.push('青龙未配齐');
  if (CONFIG.hook) ch.push('Webhook 已配置');
  var cfgLine = '配置：方式 ' + (CONFIG.mode || '未启用') + ' · ' + ch.join(' / ') + ' · 异常通知' + (CONFIG.alert ? '开' : '关');

  if (!dbg || !dbg.at) {
    lines.push('还没有任何命中记录，按顺序检查：');
    lines.push('1) Loon 已开启 MITM（HTTPS 解密），证书已安装并信任；');
    lines.push('2) 插件已启用，且详情里 MITM 主机名含 waimai-guide.ele.me；');
    lines.push('3) 淘宝 App → 淘宝闪购 → 幸运星/免单活动页停 2–3 秒；');
    lines.push('4) 快速验证：Safari 打开 https://waimai-guide.ele.me/h5/ ，应立刻弹「累积中」通知；若 Safari 有、淘宝没有，说明 App 内该页未走这个域名。');
    lines.push(cfgLine);
    logLine('状态：尚无命中记录 · ' + cfgLine);
    notify('闪购取CK · 状态', '尚无命中记录', lines.join('\n'));
    return;
  }

  var ago = agoText(Date.now() - Number(dbg.at || 0) * 1000);
  lines.push('最近命中：' + ago + ' · ' + (dbg.host || '-') + (dbg.path || ''));
  lines.push('Cookie 长度 ' + (dbg.len || 0) + ' · ' + (dbg.ready ? '已齐备' : ('未齐备，缺：' + ((dbg.missing && dbg.missing.length) ? dbg.missing.join('、') : '字段/长度'))) + ' · 账号 ' + (dbg.unb || '未取到'));
  if (dbg.device && dbg.device.length) lines.push('设备头：' + dbg.device.join('、'));
  if (dbg.refreshed && dbg.refreshed.length) lines.push('响应刷新：' + dbg.refreshed.join('、'));

  var meta = loadAccMeta();
  if (meta.at) {
    lines.push('累积碎片：' + agoText(Date.now() - Number(meta.at)) + ' · 账号 ' + maskUnb(meta.unb || '') +
      ' · 域名 ' + (meta.hosts ? Object.keys(meta.hosts).length : 0) + ' 个 · x-umt ' + ((meta.device && meta.device['x-umt']) ? '有' : '无'));
  } else {
    lines.push('累积碎片：无（已推送清空或尚未写入）');
  }
  lines.push(cfgLine);
  logLine('状态：' + lines.join(' / '));
  notify('闪购取CK · 状态', '最近命中 ' + ago, lines.join('\n'));
}

/* ==================================================================
 * 9. 主流程
 * ================================================================== */

function main() {
  var finished = false;

  // 只放行、不改写：始终 $done({}) —— Loon 用原始响应继续
  function done() {
    if (finished) return;
    finished = true;
    try { $done({}); } catch (e) { /* 已结束 */ }
  }

  var safety = null;
  try { safety = setTimeout(done, SAFETY_TIMEOUT_MS); } catch (e) { safety = null; }

  function finish() {
    try { if (safety) clearTimeout(safety); } catch (e) { /* 忽略 */ }
    done();
  }

  try {
    var req = (typeof $request !== 'undefined') ? $request : null;
    var res = (typeof $response !== 'undefined') ? $response : null;
    // 启动痕迹：即使通知被系统关闭，也能在 Loon「日志 → 脚本日志」确认脚本是否真的被执行
    try {
      logLine('启动 ' + VERSION + (req && req.url ? (' · ' + hostOf(req.url) + pathOf(req.url)) : ' · 手动状态动作'));
    } catch (eLog) { /* 忽略 */ }

    // 手动「检查抓取状态」动作（generic）：无请求上下文时输出最近一次命中摘要
    if (!req) {
      CONFIG = resolveConfig(typeof $argument !== 'undefined' ? $argument : null);
      showStatus();
      return finish();
    }
    if (!res) return finish();

    CONFIG = resolveConfig(typeof $argument !== 'undefined' ? $argument : null);
    if (!CONFIG.enable) return finish();

    var hit = collect(req, res);
    if (!hit) return finish();

    var problems = validate(hit);
    var ready = !!problems.ready;

    // 本地留档：排错用，不含 Cookie 原文
    writeStore(JSON.stringify({
      v: VERSION, at: Math.floor(hit.at / 1000), host: hit.host, path: hit.path, unb: maskUnb(unbOf(hit)),
      len: hit.cookie.length, refreshed: hit.refreshed, device: Object.keys(hit.device),
      problems: problems, missing: problems.missing, ready: ready, mode: CONFIG.mode || 'local'
    }), K_DEBUG);

    // 还没攒齐：继续累积，节流提醒（10 分钟一次），让人看得见进度
    if (!ready) {
      var kinds = (problems.missing || []).join('、');
      if (CONFIG.alert) {
        var acc = loadAccMeta();
        warnOnceRate('accum', 10 * 60 * 1000, '累积中（' + hit.cookie.length + ' 字符）',
          '还缺 ' + (kinds || '字段') + '；已收取 ' + (acc.hosts ? Object.keys(acc.hosts).length : 1) + ' 个域名的 Cookie。继续逛 App 各页面即可。');
      }
      return finish();
    }

    // 缺真机令牌：按文档「只告警」——推还是会推，但提示领奖可能被判 RISK_USER
    if (problems.indexOf('未抓到 x-umt') >= 0 && CONFIG.alert) {
      warnOnce('noumt', '已抓到（' + maskUnb(unbOf(hit)) + '）但缺 x-umt',
        '缺 x-umt 真机令牌：青龙脚本领奖时可能被判 RISK_USER；在淘宝 App 内打开活动页一般会带上。');
    }

    var decision = shouldPush(hit);
    if (!decision.push) return finish();      // 静默：值没变或未到窗口

    var line = buildLine(hit);
    var unb = unbOf(hit);

    // 通道可用性：mode 必填项没填等同于未配置，避免发注定失败的请求
    var wantQl = CONFIG.mode === 'ql' || CONFIG.mode === 'both';
    var wantHttp = CONFIG.mode === 'http' || CONFIG.mode === 'both';
    var qlReady = wantQl && !!(CONFIG.qlUrl && CONFIG.qlId && CONFIG.qlSecret);
    var httpReady = wantHttp && !!CONFIG.hook;
    if (!CONFIG.mode || (!qlReady && !httpReady)) {
      // 未配置同步通道：不写去重标记，配好后下一次页面请求就会立即同步；通知按小时节流
      if (CONFIG.alert) {
        warnOnce('nochan', '已抓到（' + maskUnb(unb) + '）',
          '还没配置同步通道：请在 Loon 插件「淘宝闪购 · 自动取CK」参数里填青龙地址 / Client ID / Client Secret（或同步方式 + Webhook），也可在 BoxJS「淘宝闪购取CK (Loon)」里填写。');
      }
      return finish();
    }

    var tasks = [];
    if (qlReady) tasks.push('ql');
    if (httpReady) tasks.push('http');

    var pending = tasks.length;
    var results = [];
    if (!pending) return finish();

    function settle() {
      if (--pending > 0) return;
      var okAll = true;
      var detail = [];
      for (var t = 0; t < results.length; t++) {
        if (results[t].err) { okAll = false; detail.push(results[t].name + ' 失败：' + scrub(results[t].err.message)); }
        else detail.push(results[t].name + ' ' + results[t].action);
      }
      if (okAll) {
        // 通知只写「账号掩码 + 字段名」，不写登录态原文
        notify('闪购取CK', '已同步 ' + maskUnb(unb) + '（' + decision.why + '）',
          detail.join('；') + '；字段：SID、cookie2、unb、x-umt');
        markPushed(decision.id, decision.hash, decision.full);
        clearAccum();   // 推送成功后清空碎片，避免下次抓到别的号时串号
        logLine('同步成功 ' + maskUnb(unb) + ' · ' + detail.join('；'));
      } else {
        warnOnce('pushfail', '同步失败（' + maskUnb(unb) + '）', detail.join('；'));
        logLine('同步失败 ' + maskUnb(unb) + ' · ' + detail.join('；'));
      }
      finish();
    }

    for (var n = 0; n < tasks.length; n++) {
      (function (kind) {
        if (kind === 'ql') {
          qlUpsert(line, unb, function (err, r) {
            results.push({ name: '青龙', err: err, action: r ? r.action : '' });
            settle();
          });
        } else {
          hookPush(hit, line, function (err, r) {
            results.push({ name: 'Webhook', err: err, action: r ? r.action : '' });
            settle();
          });
        }
      })(tasks[n]);
    }
  } catch (e) {
    try {
      var emsg = scrub(String(e && e.message ? e.message : e));
      logLine('运行异常 ' + emsg);
      warnOnce('crash', '运行异常：' + emsg,
        '脚本捕获到未预期错误，已原样放行请求。可在 Loon 插件里运行「检查抓取状态」查看最近命中摘要，并反馈这条通知。');
    } catch (e2) { /* 忽略 */ }
    finish();
  }
}

/* ==================================================================
 * 10. 出口：测试时只导出函数，不自动执行
 * ================================================================== */

if (typeof __SGQX_TEST__ !== 'undefined') {
  __SGQX_TEST__.exports = {
    VERSION: VERSION,
    CAPTURE_HOST: CAPTURE_HOST,
    BOX_KEY: BOX_KEY,
    parseArgument: parseArgument,
    parseQuery: parseQuery,
    resolveConfig: resolveConfig,
    scrub: scrub,
    isCaptureHost: isCaptureHost,
    hostOf: hostOf,
    pathOf: pathOf,
    parseCookieHeader: parseCookieHeader,
    parseSetCookie: parseSetCookie,
    cookieSerialize: cookieSerialize,
    collect: collect,
    validate: validate,
    fnv1a: fnv1a,
    identityHash: identityHash,
    shouldPush: shouldPush,
    markPushed: markPushed,
    buildLine: buildLine,
    maskUnb: maskUnb,
    mergeAccountLine: mergeAccountLine,
    clearAccum: clearAccum,
    loadAccum: loadAccum,
    loadAccMeta: loadAccMeta,
    showStatus: showStatus,
    main: main,
    run: main
  };
} else {
  main();
}
