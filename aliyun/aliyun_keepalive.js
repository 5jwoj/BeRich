/*
 * 阿里云社区 Cookie 保活与失效检测 (Loon)
 *
 * 功能：
 * 1. 每 3 小时使用本地 aliyunWeb_data 里的 Cookie 调用 getUser 保持会话活跃；
 * 2. 若响应返回 Set-Cookie（如更新后的 ticket/csrf/isg），自动合并写回本地并同步至青龙面板；
 * 3. 记录自上次抓取以来的存活时长，仅在 Cookie 真正失效时弹窗提醒（附带一键打开阿里云 App 链接），存活期间静默不打扰。
 */

const SCRIPT_NAME = "阿里云 Cookie 保活";
const CK_KEY = "aliyunWeb_data";
const META_KEY = "aliyunWeb_keepalive_meta";
const GET_USER_URL = "https://developer.aliyun.com/developer/api/my/user/getUser";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

function log(msg) {
  console.log("[" + SCRIPT_NAME + "] " + msg);
}

function getSetting(key) {
  try {
    const v = $persistentStore.read(key);
    return v && v.trim() !== "" ? v.trim() : null;
  } catch (_) {
    return null;
  }
}

function httpReq(method, opts) {
  return new Promise((resolve) => {
    const fn = method === "PUT" ? $httpClient.put : (method === "POST" ? $httpClient.post : $httpClient.get);
    fn(opts, (err, resp, body) => resolve({ err, resp, body }));
  });
}

function parseCookieString(str) {
  const map = new Map();
  for (const part of String(str || "").split(";")) {
    const t = part.trim();
    if (!t) continue;
    const idx = t.indexOf("=");
    if (idx === -1) continue;
    map.set(t.slice(0, idx).trim(), t.slice(idx + 1).trim());
  }
  return map;
}

function extractSetCookies(headers) {
  if (!headers) return [];
  const raw = headers["Set-Cookie"] || headers["set-cookie"];
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(/,(?=\s*[A-Za-z0-9_.-]+=)/);
  const out = [];
  for (const item of list) {
    const first = String(item).split(";")[0].trim();
    const idx = first.indexOf("=");
    if (idx > 0) {
      out.push([first.slice(0, idx).trim(), first.slice(idx + 1).trim()]);
    }
  }
  return out;
}

function formatDuration(ms) {
  if (!ms || ms < 0) return "0 小时";
  const hours = Math.floor(ms / 3600000);
  const mins = Math.floor((ms % 3600000) / 60000);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remH = hours % 24;
    return days + " 天 " + remH + " 小时";
  }
  return hours + " 小时 " + mins + " 分钟";
}

async function syncCookieToQinglong(qlCookieStr) {
  let qlUrl = getSetting("ql_url") || "";
  const qlClientId = getSetting("ql_client_id") || "";
  const qlClientSecret = getSetting("ql_client_secret") || "";
  const qlDataName = getSetting("ql_data_name") || "aliyunWeb_data";
  if (!qlUrl || !qlClientId || !qlClientSecret) return false;

  if (!/^https?:\/\//i.test(qlUrl)) qlUrl = "http://" + qlUrl;
  qlUrl = qlUrl.replace(/\/+$/, "");

  const tRes = await httpReq("GET", {
    url: qlUrl + "/open/auth/token?client_id=" + encodeURIComponent(qlClientId) + "&client_secret=" + encodeURIComponent(qlClientSecret)
  });
  if (tRes.err) return false;
  let token = "";
  try {
    const td = JSON.parse(tRes.body);
    if (td.code === 200 && td.data && td.data.token) token = td.data.token;
  } catch (_) {}
  if (!token) return false;

  const qRes = await httpReq("GET", {
    url: qlUrl + "/open/envs?searchValue=" + encodeURIComponent(qlDataName),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }
  });
  if (qRes.err) return false;

  let envId = null;
  try {
    const qd = JSON.parse(qRes.body);
    const list = Array.isArray(qd.data) ? qd.data : (qd.data && qd.data.list) || [];
    const matched = list.find((e) => e && e.name === qlDataName);
    if (matched) envId = matched.id;
  } catch (_) {}
  if (!envId) return false;

  const uRes = await httpReq("PUT", {
    url: qlUrl + "/open/envs",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json;charset=UTF-8" },
    body: JSON.stringify({
      id: envId,
      name: qlDataName,
      value: qlCookieStr,
      remarks: "阿里云社区Cookie - Loon保活续期 " + new Date().toLocaleString()
    })
  });
  return !uRes.err;
}

function parseArgs() {
  const cfg = { manual: false, wifiOnly: true, wifiSsid: "" };
  if (typeof $argument === "undefined" || $argument === null) return cfg;
  if (typeof $argument === "object") {
    if ("manual" in $argument) cfg.manual = Boolean($argument.manual);
    if ("wifiOnly" in $argument) cfg.wifiOnly = !/^(0|false|no|off)$/i.test(String($argument.wifiOnly));
    if ("wifiSsid" in $argument) cfg.wifiSsid = String($argument.wifiSsid || "").trim();
    return cfg;
  }
  const raw = String($argument).trim();
  for (const pair of raw.split("&")) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    if (k === "manual") cfg.manual = /^(1|true|yes|on)$/i.test(v);
    if (k === "wifiOnly") cfg.wifiOnly = !/^(0|false|no|off)$/i.test(v);
    if (k === "wifiSsid") cfg.wifiSsid = v;
  }
  return cfg;
}

function getNetworkState() {
  let ssid = "";
  let iface = "";
  let isWifi = null;

  try {
    if (typeof $config !== "undefined" && $config && typeof $config.getConfig === "function") {
      const c = JSON.parse($config.getConfig() || "{}");
      if (c && typeof c.ssid === "string" && c.ssid.trim()) {
        ssid = c.ssid.trim();
        isWifi = true;
      }
    }
  } catch (_) {}

  try {
    if (typeof $network !== "undefined" && $network) {
      if ($network.wifi && $network.wifi.ssid) {
        ssid = String($network.wifi.ssid).trim();
        isWifi = true;
      }
      if ($network.v4 && $network.v4.primaryInterface) {
        iface = String($network.v4.primaryInterface);
        if (/^en\d+$/i.test(iface)) isWifi = true;
        else if (/^pdp_ip/i.test(iface)) isWifi = false;
      }
    }
  } catch (_) {}

  // 若 $config.getConfig() 可用但 ssid 为空且未检测到 en* 接口，则判定为蜂窝网络
  if (isWifi === null && typeof $config !== "undefined" && $config && typeof $config.getConfig === "function") {
    isWifi = false;
  }

  return { isWifi: isWifi, ssid: ssid, iface: iface };
}

(async () => {
  const args = parseArgs();
  const manual = args.manual;

  if (args.wifiOnly) {
    const net = getNetworkState();
    log("网络状态: isWifi=" + net.isWifi + ", ssid=" + (net.ssid || "(空)") + ", iface=" + (net.iface || "(未知)"));
    if (net.isWifi === false) {
      log("当前为蜂窝网络，跳过阿里云保活（避免异地/切网 IP 导致 CK 失效）");
      if (manual) {
        $notification.post(SCRIPT_NAME, "已跳过检测（当前非 Wi-Fi）", "为防止切换蜂窝 IP 导致阿里云 CK 失效，请连接 Wi-Fi 后再检测");
      }
      $done();
      return;
    }
    if (args.wifiSsid) {
      const allowed = args.wifiSsid.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      if (allowed.length > 0 && (!net.ssid || !allowed.includes(net.ssid))) {
        log("当前 Wi-Fi (" + (net.ssid || "未知") + ") 不在白名单 [" + allowed.join(", ") + "] 中，跳过保活");
        if (manual) {
          $notification.post(SCRIPT_NAME, "已跳过检测（非指定 Wi-Fi）", "当前 Wi-Fi：" + (net.ssid || "未知") + "\n允许列表：" + allowed.join("、"));
        }
        $done();
        return;
      }
    }
  }

  const raw = getSetting(CK_KEY);
  if (!raw) {
    if (manual) {
      $notification.post(SCRIPT_NAME, "未检测到本地 Cookie", "请先打开阿里云 App → 首页 → 积分商城抓取 Cookie");
    }
    log("本地无 aliyunWeb_data，跳过");
    $done();
    return;
  }

  let list = [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) list = parsed;
    else if (parsed && parsed.token) list = [parsed];
  } catch (_) {
    list = [{ userId: "default", userName: "默认账号", token: raw }];
  }

  let meta = {};
  try {
    meta = JSON.parse(getSetting(META_KEY) || "{}");
  } catch (_) {
    meta = {};
  }

  let anyUpdated = false;
  const expiredAccounts = [];
  const aliveSummaries = [];

  for (const item of list) {
    if (!item || !item.token) continue;
    const key = item.userId || item.userName || "default";
    const ticketMatch = item.token.match(/(?:^|;\s*)login_aliyunid_ticket=([^;]+)/);
    const ticketSig = ticketMatch ? ticketMatch[1].slice(0, 24) : item.token.slice(0, 24);

    if (!meta[key] || meta[key].ticketSig !== ticketSig) {
      meta[key] = { ticketSig: ticketSig, firstSeen: Date.now(), lastAlive: Date.now(), alerted: false };
    }

    const res = await httpReq("GET", {
      url: GET_USER_URL,
      headers: {
        Cookie: item.token,
        "User-Agent": UA,
        Referer: "https://developer.aliyun.com/"
      }
    });

    if (res.err) {
      log("网络异常 (" + (item.userName || key) + "): " + res.err);
      continue;
    }

    let ok = false;
    let nick = item.userName || key;
    try {
      const data = JSON.parse(res.body || "{}");
      if (data && data.success === true && data.data && data.data.uccId) {
        ok = true;
        if (data.data.nickname) nick = data.data.nickname;
      }
    } catch (_) {}

    if (ok) {
      meta[key].lastAlive = Date.now();
      meta[key].alerted = false;
      const aliveFor = formatDuration(Date.now() - meta[key].firstSeen);

      // 合并响应头中的 Set-Cookie（如有续期）
      const scPairs = extractSetCookies(res.resp && res.resp.headers);
      if (scPairs.length > 0) {
        const ckMap = parseCookieString(item.token);
        let changed = false;
        for (const [k, v] of scPairs) {
          if (v && ckMap.get(k) !== v) {
            ckMap.set(k, v);
            changed = true;
          }
        }
        if (changed) {
          item.token = Array.from(ckMap.entries()).map(([k, v]) => k + "=" + v).join("; ");
          anyUpdated = true;
          log("捕获到 Set-Cookie 更新: " + scPairs.map((p) => p[0]).join(", "));
        }
      }

      log("保活成功: " + nick + " | 已连续存活 " + aliveFor);
      aliveSummaries.push(nick + "：有效（已存活 " + aliveFor + "）");
    } else {
      const survived = formatDuration((meta[key].lastAlive || meta[key].firstSeen) - meta[key].firstSeen);
      log("Cookie 已失效: " + nick + " | 存活总时长 " + survived + " | HTTP " + (res.resp && res.resp.status));
      if (!meta[key].alerted || manual) {
        meta[key].alerted = true;
        expiredAccounts.push(nick + "（存活 " + survived + "）");
      }
    }
  }

  $persistentStore.write(JSON.stringify(meta), META_KEY);

  if (anyUpdated) {
    $persistentStore.write(JSON.stringify(list), CK_KEY);
    const qlCookieStr = list.map((x) => x.token).filter(Boolean).join("@");
    const synced = await syncCookieToQinglong(qlCookieStr);
    log("已将更新后的 Cookie 写回本地" + (synced ? "并同步至青龙" : ""));
  }

  if (expiredAccounts.length > 0) {
    $notification.post(
      SCRIPT_NAME,
      "⚠️ Cookie 已失效，请点此打开阿里云 App",
      expiredAccounts.join("\n") + "\n进入「首页 → 积分商城」即可自动重新同步青龙",
      { openUrl: "aliyun://" }
    );
  } else if (manual) {
    $notification.post(
      SCRIPT_NAME,
      "✅ 当前 Cookie 全部有效",
      aliveSummaries.join("\n") || "暂无有效账号记录"
    );
  }

  $done();
})().catch((e) => {
  log("执行异常: " + e);
  $done();
});
