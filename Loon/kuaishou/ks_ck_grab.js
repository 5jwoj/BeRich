/**
 * ks_ck_grab.js —— 快手极速版 Cookie 自动抓取（Loon http-request 脚本）
 *
 * 作用：在快手极速版 App 内 H5 容器（nebula.kuaishou.com 等）发请求时，
 *       从请求头里取出完整 Cookie，校验「App 包」必需字段后，写入 Loon 持久化变量：
 *
 *   ks_ck        ← 完整 Cookie（直接作为青龙环境变量 ks_ck 的值）
 *   ks_ck_meta   ← 抓取元信息（JSON：ud / egid / 字段清单 / 时间 / 来源域名，不含令牌）
 *   ks_ud        ← 账号 ud（userId），用于备注
 *   ks_ua        ← 请求头 User-Agent（备用）
 *   ks_referer   ← 请求头 Referer（备用）
 *   ks_ck_time   ← 抓取时间戳（毫秒）
 *
 * 设计约束：
 *   1) 只读请求头，不改请求、不注入、不伪造业务数据：结束时 $done({}) 原样放行。
 *   2) 只接受「App 包」：必须同时含 kuaishou.api_st + egid + did + ud/userId，
 *      网页版 Cookie（kuaishou.web.api_st、kpn=KUAISHOU_VISION、无 egid）一律拒收，
 *      不会覆盖已有 App Cookie。
 *   3) 防降级：同一 api_st 下，字段更少或 egid/did 未变化的重复请求静默忽略，不刷通知。
 *   4) 可选：Cookie 变化时自动写入青龙面板环境变量 ks_ck（多账号按行合并，同账号替换）。
 *
 * 兼容：Loon 3.5.1(983)+ 新 Script 语法（插件对象 $argument）；旧版字符串亦容错。
 */

'use strict';

var STORE_CK = 'ks_ck';
var STORE_META = 'ks_ck_meta';
var STORE_UD = 'ks_ud';
var STORE_UA = 'ks_ua';
var STORE_REF = 'ks_referer';
var STORE_TS = 'ks_ck_time';
var STORE_PUSH_TS = 'ks_ql_last_push';
var ENV_NAME = 'ks_ck';

/* 与 ks_nebula_daily.js 的签名白名单一致：字段越全，Cookie 越完整 */
var WANT_FIELDS = [
  'kpn', 'kpf', 'userId', 'ud', 'did', 'c', 'appver', 'language', 'mod',
  'did_tag', 'egid', 'oDid', 'androidApiLevel', 'newOc', 'browseType',
  'socName', 'ftt', 'abi', 'userRecoBit', 'device_abi', 'grant_browse_type',
  'iuid', 'rdid'
];

/* ------------------------------------------------------------------ */
/* 参数 / 工具                                                         */
/* ------------------------------------------------------------------ */

function argOf(name, def) {
  try {
    var a = (typeof $argument === 'undefined') ? null : $argument;
    if (!a) return def;
    if (typeof a === 'string') a = JSON.parse(a);
    if (a && typeof a === 'object' && a[name] !== undefined && a[name] !== null && a[name] !== '') {
      return a[name];
    }
  } catch (e) {}
  return def;
}

function argBool(name, def) {
  var v = argOf(name, def);
  if (typeof v === 'boolean') return v;
  var s = String(v).toLowerCase();
  if (s === 'true' || s === '1' || s === 'on' || s === 'yes') return true;
  if (s === 'false' || s === '0' || s === 'off' || s === 'no') return false;
  return def;
}

function headerOf(headers, name) {
  if (!headers) return '';
  var want = String(name).toLowerCase();
  for (var k in headers) {
    if (Object.prototype.hasOwnProperty.call(headers, k) && String(k).toLowerCase() === want) {
      var v = headers[k];
      if (v === null || v === undefined) continue;
      return Array.isArray(v) ? v.join('; ') : String(v);
    }
  }
  return '';
}

function hostOf(url) {
  var m = String(url || '').match(/^https?:\/\/([^\/?#]+)/i);
  if (!m) return '';
  return m[1].toLowerCase().replace(/:\d+$/, '');
}

/* 只认 kuaishou.com / viviv.com 及其子域，防止把 Cookie 写进别的站 */
function isKuaishouHost(host) {
  return /^([a-z0-9-]+\.)*(kuaishou|viviv)\.com$/i.test(host);
}

function parseCookie(raw) {
  var s = String(raw || '').replace(/^\s*cookie\s*:\s*/i, '').replace(/[\r\n]+/g, ' ').trim();
  var pairs = [];
  var map = {};
  var seen = {};
  s.split(';').forEach(function (part) {
    part = part.trim();
    if (!part) return;
    var i = part.indexOf('=');
    if (i <= 0) return;
    var k = part.slice(0, i).trim();
    var v = part.slice(i + 1).trim();
    if (!k) return;
    if (!seen[k]) {
      seen[k] = true;
      pairs.push(k);
    }
    map[k] = v;
  });
  return { pairs: pairs, map: map };
}

function cookieString(jar) {
  return jar.pairs.map(function (k) { return k + '=' + jar.map[k]; }).join('; ');
}

function mask(v) {
  v = String(v == null ? '' : v);
  if (!v) return '-';
  if (v.length <= 8) return '***';
  return v.slice(0, 3) + '…' + v.slice(-3);
}

function brief(v) {
  var s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  return s.length > 140 ? s.slice(0, 140) + '…' : s;
}

function parseJson(s) {
  try { return JSON.parse(s); } catch (e) { return null; }
}

function fmtLocal(ts) {
  var d = new Date(ts);
  function p(n) { return n < 10 ? '0' + n : '' + n; }
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
         p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

/* ------------------------------------------------------------------ */
/* 校验：什么才算「有用的 App Cookie」                                   */
/* ------------------------------------------------------------------ */

function evaluate(jar) {
  var api = jar.map['kuaishou.api_st'] || '';
  var webApi = jar.map['kuaishou.web.api_st'] || '';
  var egid = jar.map['egid'] || '';
  var did = jar.map['did'] || '';
  var ud = jar.map['ud'] || jar.map['userId'] || '';
  var kpn = jar.map['kpn'] || '';

  var present = [];
  WANT_FIELDS.forEach(function (k) {
    if (jar.map[k] !== undefined && jar.map[k] !== '') present.push(k);
  });

  var isApp = !!(api && egid);
  var eligible = !!(isApp && did && ud);

  return {
    api: api,
    webApi: webApi,
    egid: egid,
    did: did,
    ud: ud,
    kpn: kpn,
    present: present,
    isApp: isApp,
    eligible: eligible
  };
}

/* ------------------------------------------------------------------ */
/* 青龙面板写入（可选）                                                 */
/* ------------------------------------------------------------------ */

function apiStOf(cookieText) {
  var m = String(cookieText || '').match(/(?:^|;\s*)kuaishou\.api_st=([^;]+)/);
  return m ? m[1] : '';
}

/** 账号身份：ud 或 userId（重新登录换了 api_st，但 ud 不变） */
function udOf(cookieText) {
  var m = String(cookieText || '').match(/(?:^|;\s*)(?:ud|userId)=(\d+)/);
  return m ? m[1] : '';
}

/**
 * 把新 Cookie 合并进已有的环境变量值：
 *   - 已有行按「备注#Cookie」或「Cookie」两种格式解析
 *   - 同一账号（ud/userId 相同）→ 原位替换（保留备注前缀），重新登录换了 api_st 也能覆盖旧行
 *   - 兜底：api_st 相同或整串相同也视为同一行
 *   - 不同账号 → 追加为新行
 */
function mergeEnvValue(existing, newCookie) {
  var lines = String(existing || '').split(/\r?\n/)
    .map(function (s) { return s.trim(); })
    .filter(function (s) { return !!s; });
  if (!lines.length) return newCookie;

  var newApi = apiStOf(newCookie);
  var newUd = udOf(newCookie);
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    var cut = line.lastIndexOf('#');
    var ckPart = cut >= 0 ? line.slice(cut + 1).trim() : line;
    var same = (newUd && udOf(ckPart) === newUd) ||
               (newApi && apiStOf(ckPart) === newApi) ||
               ckPart === newCookie;
    if (same) {
      var prefix = cut >= 0 ? line.slice(0, cut + 1) : '';
      lines[i] = prefix + newCookie;
      return lines.join('\n');
    }
  }
  lines.push(newCookie);
  return lines.join('\n');
}

function pushQingLong(base, user, pass, cookie, onDone) {
  var jsonHeaders = { 'Content-Type': 'application/json', 'Accept': 'application/json' };

  $httpClient.post({
    url: base + '/api/user/login',
    headers: jsonHeaders,
    body: JSON.stringify({ username: user, password: pass }),
    timeout: 8000
  }, function (err, resp, data) {
    if (err) return onDone('登录青龙失败：' + brief(err));
    var j = parseJson(data);
    var token = j && j.code === 200 && j.data && j.data.token;
    if (!token) return onDone('登录青龙被拒：' + brief((j && (j.message || j.msg)) || data));

    var auth = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'Authorization': 'Bearer ' + token
    };

    $httpClient.get({
      url: base + '/api/envs?searchValue=ks_ck&t=' + Date.now(),
      headers: auth,
      timeout: 8000
    }, function (e2, r2, d2) {
      if (e2) return onDone('读取青龙环境变量失败：' + brief(e2));
      var j2 = parseJson(d2);
      if (!j2 || j2.code !== 200) {
        return onDone('读取青龙环境变量失败：' + brief((j2 && (j2.message || j2.msg)) || d2));
      }
      var list = j2.data || [];
      var target = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].name === ENV_NAME) { target = list[i]; break; }
      }
      var existing = target ? String(target.value || '') : '';
      var merged = mergeEnvValue(existing, cookie);
      if (target && merged === existing) {
        return onDone(null, '青龙环境变量已是最新');
      }

      function afterWrite(e3, r3, d3) {
        if (e3) return onDone('写入青龙失败：' + brief(e3));
        var j3 = parseJson(d3);
        if (j3 && j3.code === 200) {
          return onDone(null, target ? '已更新青龙 ks_ck（同账号原位替换）' : '已在青龙新建 ks_ck');
        }
        onDone('写入青龙失败：' + brief((j3 && (j3.message || j3.msg)) || d3));
      }

      if (target) {
        $httpClient.put({
          url: base + '/api/envs',
          headers: auth,
          body: JSON.stringify({
            id: target.id,
            name: ENV_NAME,
            value: merged,
            remarks: target.remarks || ''
          }),
          timeout: 8000
        }, afterWrite);
      } else {
        $httpClient.post({
          url: base + '/api/envs',
          headers: auth,
          body: JSON.stringify([{ name: ENV_NAME, value: merged, remarks: 'Loon 自动抓取' }]),
          timeout: 8000
        }, afterWrite);
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/* 主流程                                                             */
/* ------------------------------------------------------------------ */

function finish() { $done({}); }

(function main() {
  try {
    if (!argBool('enable', true)) return finish();

    var url = ($request && $request.url) || '';
    var headers = ($request && $request.headers) || {};
    var host = hostOf(url);
    if (!isKuaishouHost(host)) return finish();

    var rawCookie = headerOf(headers, 'Cookie');
    if (!rawCookie) return finish();

    var jar = parseCookie(rawCookie);
    var ev = evaluate(jar);
    var cookie = cookieString(jar);

    if (!ev.eligible) {
      console.log('[ks_ck] 跳过 ' + host + '：非 App 包（' +
        (ev.api ? 'api_st✓ ' : (ev.webApi ? '仅web_api_st ' : '无api_st ')) +
        (ev.egid ? 'egid✓ ' : 'egid✗ ') +
        (ev.did ? 'did✓ ' : 'did✗ ') +
        (ev.ud ? 'ud✓' : 'ud✗') + '）');
      return finish();
    }

    var oldRaw = $persistentStore.read(STORE_CK) || '';
    var oldJar = oldRaw ? parseCookie(oldRaw) : null;
    var oldEv = oldJar ? evaluate(oldJar) : null;

    var status = '';
    if (!oldEv || !oldEv.eligible) {
      status = 'new';
    } else if (oldEv.api !== ev.api) {
      status = 'relogin';
    } else if (oldEv.egid !== ev.egid || oldEv.did !== ev.did) {
      status = 'refreshed';
    } else if (ev.present.length > oldEv.present.length) {
      status = 'enriched';
    } else {
      status = 'ignored';
    }

    if (status === 'ignored') {
      console.log('[ks_ck] ' + host + '：ud_' + mask(ev.ud) + ' Cookie 未变化，忽略');
      return finish();
    }

    var now = Date.now();
    var meta = {
      v: 1,
      ud: ev.ud,
      egid: ev.egid,
      did: ev.did,
      kpn: ev.kpn,
      isApp: ev.isApp,
      fieldCount: ev.present.length,
      fields: ev.present,
      apiLen: ev.api.length,
      len: cookie.length,
      host: host,
      capturedAt: fmtLocal(now),
      ts: now
    };

    $persistentStore.write(cookie, STORE_CK);
    $persistentStore.write(JSON.stringify(meta), STORE_META);
    $persistentStore.write(String(ev.ud), STORE_UD);
    $persistentStore.write(headerOf(headers, 'User-Agent'), STORE_UA);
    $persistentStore.write(headerOf(headers, 'Referer'), STORE_REF);
    $persistentStore.write(String(now), STORE_TS);

    console.log('[ks_ck] ' + status + ' 来自 ' + host +
      ' | ud_' + mask(ev.ud) + ' | egid=' + mask(ev.egid) +
      ' | 字段 ' + ev.present.length + '/' + WANT_FIELDS.length +
      ' | api_st=' + mask(ev.api) + ' | len=' + cookie.length);

    var notify = argBool('notify', true);
    var copyOnTap = argBool('copyOnTap', true);

    if (notify) {
      var title = status === 'relogin' ? '快手 Cookie 已更新（重新登录）'
                : status === 'refreshed' ? '快手 Cookie 已刷新'
                : status === 'enriched' ? '快手 Cookie 字段更全了'
                : '快手极速版 Cookie 已抓取';
      var sub = 'ud_' + mask(ev.ud) + ' · 含 egid · ' + ev.present.length + ' 字段';
      var content = '已保存 ks_ck（' + cookie.length + ' 字符）· ' + fmtLocal(now) +
        (copyOnTap ? ' · 点此通知复制' : '');
      if (copyOnTap) {
        $notification.post(title, sub, content, { clipboard: cookie });
      } else {
        $notification.post(title, sub, content);
      }
    }

    var qlUrl = String(argOf('qlUrl', '')).replace(/\/+$/, '');
    var qlUser = String(argOf('qlUser', ''));
    var qlPass = String(argOf('qlPass', ''));

    if (!(qlUrl && qlUser && qlPass)) {
      console.log('[ks_ck] 青龙推送未配置，跳过（ks_ck 已保存在 Loon 持久化变量）');
      return finish();
    }

    var lastPush = Number($persistentStore.read(STORE_PUSH_TS) || 0);
    if (now - lastPush < 15000) {
      console.log('[ks_ck] 15 秒内已有推送，跳过重复写入');
      return finish();
    }
    $persistentStore.write(String(now), STORE_PUSH_TS);

    pushQingLong(qlUrl, qlUser, qlPass, cookie, function (err, okMsg) {
      if (err) {
        $persistentStore.write(undefined, STORE_PUSH_TS); // 允许下次重试
        console.log('[ks_ck] 青龙推送失败：' + brief(err));
        $notification.post('快手 Cookie → 青龙 失败', 'ks_ck 已保存在本机 Loon', brief(err));
      } else {
        console.log('[ks_ck] 青龙推送成功：' + okMsg);
        if (notify) $notification.post('快手 Cookie → 青龙', okMsg, 'ud_' + mask(ev.ud) + ' · ' + cookie.length + ' 字符');
      }
      finish();
    });
  } catch (e) {
    console.log('[ks_ck] 异常：' + (e && e.message ? e.message : String(e)));
    finish();
  }
})();
