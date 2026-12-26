/*
 * 福田e家 每日签到与积分查询 (Loon)
 *
 * 功能：
 * 1. [http-request] 拦截 findMemberInfo2 自动保存完整登录凭证（含加密 memberId、deviceCode、businessId 及 safeEnc 偏移）
 * 2. [cron] 每日定时查询签到状态并执行 signActivity2nd 签到领积分
 */

const APP_NAME = "福田e家";
const STORE_KEY = "foton_ehome_auth_v1";
const LAST_NOTIFY_KEY = "foton_ehome_capture_notify_ts";
const SIGN_URL = "https://czyl.foton.com.cn/ehomes-new/homeManager/api/bonus/signActivity2nd";
const POINTS_URL = "https://czyl.foton.com.cn/ehomes-new/homeManager/api/Member/findMemberPointsInfo";

function log(msg) {
  console.log("[" + APP_NAME + "] " + msg);
}

function shouldNotify() {
  if (typeof $argument === "undefined" || $argument === null) return true;
  if (typeof $argument === "object") {
    if ("notify" in $argument) return Boolean($argument.notify);
    return true;
  }
  const s = String($argument).trim().toLowerCase();
  if (s === "false" || s === "0" || s === "notify=false") return false;
  return true;
}

function notify(subtitle, body) {
  log(subtitle + " | " + body);
  if (shouldNotify()) {
    $notification.post(APP_NAME, subtitle, body);
  }
}

function getHeader(headers, name) {
  if (!headers) return "";
  const target = name.toLowerCase();
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === target) return headers[k];
  }
  return "";
}

function base64UrlDecode(str) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let s = str.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  let bytes = [];
  for (let i = 0; i < s.length; i += 4) {
    const c1 = chars.indexOf(s[i]);
    const c2 = chars.indexOf(s[i + 1]);
    const c3 = s[i + 2] === "=" ? -1 : chars.indexOf(s[i + 2]);
    const c4 = s[i + 3] === "=" ? -1 : chars.indexOf(s[i + 3]);
    bytes.push((c1 << 2) | (c2 >> 4));
    if (c3 !== -1) bytes.push(((c2 & 15) << 4) | (c3 >> 2));
    if (c4 !== -1) bytes.push(((c3 & 3) << 6) | c4);
  }
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  try {
    return decodeURIComponent(escape(out));
  } catch (e) {
    return out;
  }
}

function parseJwtPayload(jwt) {
  try {
    const parts = String(jwt || "").split(".");
    if (parts.length < 2) return null;
    return JSON.parse(base64UrlDecode(parts[1]));
  } catch (e) {
    return null;
  }
}

function maskMobile(mobile) {
  const m = String(mobile || "");
  if (m.length >= 7) return m.slice(0, 3) + "****" + m.slice(-4);
  return m || "未知账号";
}

function captureAuth() {
  try {
    const reqHeaders = $request.headers || {};
    const rawBody = $request.body || "";
    if (!rawBody) {
      log("请求体为空，跳过抓取");
      $done();
      return;
    }

    const body = JSON.parse(rawBody);
    const token = getHeader(reqHeaders, "token");
    const appToken = getHeader(reqHeaders, "app-token");

    if (!token || !body.memberId || !body.userId) {
      log("缺少必要字段 (token/memberId/userId)，跳过抓取");
      $done();
      return;
    }

    const jwtPayload = parseJwtPayload(token);
    const plainMemberId = (jwtPayload && jwtPayload.memberId) ? String(jwtPayload.memberId) : "";
    const expireTime = (jwtPayload && jwtPayload.expireTime) ? String(jwtPayload.expireTime) : "";
    const safeOffset = (typeof body.safeEnc === "number") ? (Date.now() - body.safeEnc) : 0;

    // 完整保留请求体中所有字段（含 deviceCode、businessId 等动态/风控字段）
    const savedBody = Object.assign({}, body);
    delete savedBody.safeEnc;

    const auth = {
      headers: {
        "vc": getHeader(reqHeaders, "vc") || "778",
        "user-agent": getHeader(reqHeaders, "user-agent") || "web",
        "dt": getHeader(reqHeaders, "dt") || "2",
        "signkey": getHeader(reqHeaders, "signkey") || "com.foton.almightyAppStore",
        "app-key": getHeader(reqHeaders, "app-key") || "7918d2d1a92a02cbc577adb8d570601e72d3b640",
        "content-type": getHeader(reqHeaders, "content-type") || "application/json; charset=utf-8",
        "token": token,
        "app-token": appToken
      },
      body: savedBody,
      plainMemberId: plainMemberId,
      safeOffset: safeOffset,
      expireTime: expireTime,
      updatedAt: Date.now()
    };

    $persistentStore.write(JSON.stringify(auth), STORE_KEY);

    // 15 秒防抖：同一次打开 App 多次触发只弹一次通知，重新打开 App 时每次都会明确提示
    const now = Date.now();
    const lastTs = Number($persistentStore.read(LAST_NOTIFY_KEY) || "0");
    if (now - lastTs > 15000) {
      $persistentStore.write(String(now), LAST_NOTIFY_KEY);
      const expText = expireTime ? ("，有效期至 " + expireTime) : "";
      const devText = savedBody.deviceCode ? "（含设备码）" : "";
      notify("凭证获取成功", "账号 " + maskMobile(savedBody.mobile) + devText + expText + "，可关闭「获取凭证」开关");
    } else {
      log("凭证已刷新 (防抖跳过重复通知): " + maskMobile(savedBody.mobile));
    }
  } catch (e) {
    log("抓取凭证异常: " + e);
  }
  // 使用无参 $done() 原样放行请求，避免丢失 Content-Type 导致 415
  $done();
}

function postJson(url, headers, bodyObj) {
  return new Promise((resolve, reject) => {
    $httpClient.post(
      {
        url: url,
        headers: headers,
        body: JSON.stringify(bodyObj)
      },
      (err, resp, data) => {
        if (err) {
          reject(new Error(String(err)));
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error("响应解析失败: " + String(data).slice(0, 200)));
        }
      }
    );
  });
}

async function runCheckin() {
  const raw = $persistentStore.read(STORE_KEY);
  if (!raw) {
    notify("尚未获取凭证", "请在插件设置中开启「获取凭证」，然后打开一次福田e家 App");
    $done();
    return;
  }

  let auth;
  try {
    auth = JSON.parse(raw);
  } catch (e) {
    notify("凭证损坏", "请重新开启「获取凭证」并打开福田e家 App");
    $done();
    return;
  }

  const headers = auth.headers;
  const safeOffset = typeof auth.safeOffset === "number" ? auth.safeOffset : 0;
  const buildBody = (memberId) =>
    Object.assign({}, auth.body, {
      memberId: memberId,
      safeEnc: Date.now() - safeOffset
    });

  const pointsMemberId = auth.plainMemberId || auth.body.memberId;

  try {
    // 1. 先查询当前签到状态与积分
    const prePoints = await postJson(POINTS_URL, headers, buildBody(pointsMemberId));
    if (prePoints && prePoints.code === 200 && prePoints.data) {
      const signFlag = prePoints.data.signFlag;
      const pointValue = prePoints.data.pointValue;
      log("签到前状态: " + signFlag + ", 当前积分: " + pointValue);
      if (signFlag === "已签到") {
        notify("今日已签到", "当前总积分：" + pointValue);
        $done();
        return;
      }
    } else {
      log("查询积分状态返回: " + JSON.stringify(prePoints));
    }

    // 2. 执行每日签到（必须使用加密 memberId，并完整携带 deviceCode 等字段）
    const signRes = await postJson(SIGN_URL, headers, buildBody(auth.body.memberId));
    log("签到接口返回: " + JSON.stringify(signRes));

    if (signRes && signRes.code === 200) {
      const gained =
        (signRes.data && (signRes.data.integral || (signRes.data.data && signRes.data.data.integral))) || "?";

      // 3. 再次查询总积分
      let totalText = "";
      try {
        const postPoints = await postJson(POINTS_URL, headers, buildBody(pointsMemberId));
        if (postPoints && postPoints.code === 200 && postPoints.data) {
          totalText = "，当前总积分：" + postPoints.data.pointValue;
        }
      } catch (e) {
        log("刷新总积分失败: " + e);
      }

      notify("签到成功", "获得 +" + gained + " 积分" + totalText);
    } else {
      const msg = (signRes && signRes.msg) ? signRes.msg : JSON.stringify(signRes);
      notify("签到失败", msg + "（如凭证过期请重新抓取）");
    }
  } catch (e) {
    notify("执行异常", String(e.message || e));
  }

  $done();
}

if (typeof $request !== "undefined") {
  captureAuth();
} else {
  runCheckin();
}
