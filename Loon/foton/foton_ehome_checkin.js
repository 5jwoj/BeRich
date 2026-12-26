/*
 * 福田e家 每日签到与任务 (Loon)
 *
 * 功能：
 * 1. [http-request] 拦截 findMemberInfo2 自动保存完整登录凭证（含加密 memberId、deviceCode、businessId 及 safeEnc 偏移）
 * 2. [cron/generic] 每日定时执行：
 *    - 每日签到 (+5 积分)
 *    - 每日发帖 (+10 积分 | 福气值+5，可通过插件开关控制，仅在当日未完成时执行)
 *    - 汇总最新总积分与福气值并推送通知
 */

const APP_NAME = "福田e家";
const STORE_KEY = "foton_ehome_auth_v1";
const LAST_NOTIFY_KEY = "foton_ehome_capture_notify_ts";

const API_BASE = "https://czyl.foton.com.cn";
const SIGN_URL = API_BASE + "/ehomes-new/homeManager/api/bonus/signActivity2nd";
const POINTS_URL = API_BASE + "/ehomes-new/homeManager/api/Member/findMemberPointsInfo";
const TASK_LIST_URL = API_BASE + "/ehomes-new/homeManager/api/Member/getTaskList";
const TOPIC_LIST_URL = API_BASE + "/ehomes-new/ehomesCommunity/api/post/topicList";
const ADD_POST_URL = API_BASE + "/ehomes-new/ehomesCommunity/api/post/addJson2nd";
const DEFAULT_TEXT_URL = "https://api.btstu.cn/yan/api.php";

const FALLBACK_POSTS = [
  "新的一天继续出发，祝各位卡友一路平安、顺顺利利！",
  "每天保持好心情，认真工作与生活，愿所有奔波都有收获。",
  "出门在外注意行车安全，劳逸结合，祝大家今天顺心如意。",
  "坚持每日打卡记录生活点滴，愿前路平坦、平安喜乐。",
  "风里雨里奔波不易，愿每一位努力前行的朋友都能满载而归。"
];

function log(msg) {
  console.log("[" + APP_NAME + "] " + msg);
}

function parseBool(val, defaultVal) {
  if (val === undefined || val === null || val === "") return defaultVal;
  if (typeof val === "boolean") return val;
  const s = String(val).trim().toLowerCase();
  if (s === "false" || s === "0" || s === "no" || s === "off") return false;
  if (s === "true" || s === "1" || s === "yes" || s === "on") return true;
  return defaultVal;
}

function parseArguments() {
  const cfg = { notify: true, auto_post: true };
  if (typeof $argument === "undefined" || $argument === null) return cfg;

  if (typeof $argument === "object") {
    if ("notify" in $argument) cfg.notify = parseBool($argument.notify, true);
    if ("auto_post" in $argument) cfg.auto_post = parseBool($argument.auto_post, true);
    return cfg;
  }

  const raw = String($argument).trim();
  if (!raw) return cfg;

  if (raw.includes("=")) {
    const pairs = raw.split("&");
    for (const p of pairs) {
      const idx = p.indexOf("=");
      if (idx === -1) continue;
      const k = p.slice(0, idx).trim();
      const v = p.slice(idx + 1).trim();
      if (k === "notify") cfg.notify = parseBool(v, true);
      if (k === "auto_post") cfg.auto_post = parseBool(v, true);
    }
    return cfg;
  }

  cfg.notify = parseBool(raw, true);
  return cfg;
}

const CONFIG = parseArguments();

function notify(subtitle, body) {
  log(subtitle + " | " + body);
  if (CONFIG.notify) {
    $notification.post(APP_NAME, subtitle, body);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
  const bytes = [];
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

function getText(url) {
  return new Promise((resolve) => {
    $httpClient.get({ url: url }, (err, resp, data) => {
      if (err || !data) {
        resolve("");
        return;
      }
      resolve(String(data).trim());
    });
  });
}

async function fetchPostContent() {
  try {
    const text = await getText(DEFAULT_TEXT_URL);
    if (text && text.length >= 10 && text.length <= 200 && !text.startsWith("<")) {
      return text;
    }
  } catch (e) {
    log("获取随机文案失败，使用兜底文案: " + e);
  }
  return FALLBACK_POSTS[Math.floor(Math.random() * FALLBACK_POSTS.length)];
}

async function doDailyPost(headers, buildBody, plainMemberId, encMemberId) {
  // 查询任务列表，确认发帖任务 (ruleId = "125") 是否已完成
  const tasksRes = await postJson(TASK_LIST_URL, headers, buildBody(plainMemberId));
  if (!tasksRes || tasksRes.code !== 200 || !Array.isArray(tasksRes.data)) {
    log("查询任务列表失败: " + JSON.stringify(tasksRes));
    return { status: "skip", summary: "发帖：任务列表查询失败" };
  }

  const postTask = tasksRes.data.find((t) => String(t.ruleId) === "125");
  if (!postTask) {
    log("任务列表中未找到发帖任务 (ruleId=125)");
    return { status: "skip", summary: "发帖：暂无该任务" };
  }

  if (String(postTask.isComplete) === "1") {
    log("每日发帖已完成");
    return { status: "done", summary: "发帖：今日已完成" };
  }

  // 获取置顶话题列表，随机选一个话题
  let topicIdList = [];
  try {
    const topicRes = await postJson(TOPIC_LIST_URL, headers, buildBody(plainMemberId));
    const topList = topicRes && topicRes.data && Array.isArray(topicRes.data.top) ? topicRes.data.top : [];
    if (topList.length > 0) {
      const picked = topList[Math.floor(Math.random() * topList.length)];
      if (picked && picked.topicId) {
        topicIdList = [picked.topicId];
        log("选中话题: #" + picked.topicName + " (" + picked.topicId + ")");
      }
    }
  } catch (e) {
    log("获取话题列表异常: " + e);
  }

  const content = await fetchPostContent();
  log("准备发帖内容: " + content);

  const addRes = await postJson(
    ADD_POST_URL,
    headers,
    buildBody(encMemberId, {
      content: content,
      postType: 1,
      topicIdList: topicIdList,
      uploadFlag: 3,
      title: "",
      urlList: []
    })
  );
  log("发帖接口返回: " + JSON.stringify(addRes));

  if (addRes && addRes.code === 200) {
    return { status: "success", summary: "发帖：成功 (+10积分/福气值+5)" };
  }
  const msg = (addRes && addRes.msg) ? addRes.msg : JSON.stringify(addRes);
  return { status: "fail", summary: "发帖失败：" + msg };
}

async function runDailyTasks() {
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
  const buildBody = (memberId, extra) =>
    Object.assign(
      {},
      auth.body,
      {
        memberId: memberId,
        safeEnc: Date.now() - safeOffset
      },
      extra || {}
    );

  const plainMemberId = auth.plainMemberId || auth.body.memberId;
  const encMemberId = auth.body.memberId;

  const lines = [];
  let hasAction = false;
  let hasError = false;
  let prePointValue = null;
  let preQualPoint = null;

  try {
    // 1. 查询当前签到状态与积分
    let alreadySigned = false;
    const prePoints = await postJson(POINTS_URL, headers, buildBody(plainMemberId));
    if (prePoints && prePoints.code === 200 && prePoints.data) {
      prePointValue = prePoints.data.pointValue;
      preQualPoint = prePoints.data.qualPoint;
      log("执行前状态: " + prePoints.data.signFlag + ", 积分: " + prePointValue + ", 福气值: " + preQualPoint);
      alreadySigned = prePoints.data.signFlag === "已签到";
    } else {
      log("查询积分状态返回: " + JSON.stringify(prePoints));
    }

    // 2. 执行每日签到
    if (alreadySigned) {
      lines.push("签到：今日已完成");
    } else {
      const signRes = await postJson(SIGN_URL, headers, buildBody(encMemberId));
      log("签到接口返回: " + JSON.stringify(signRes));
      if (signRes && signRes.code === 200) {
        const gained =
          (signRes.data && (signRes.data.integral || (signRes.data.data && signRes.data.data.integral))) || "5";
        lines.push("签到：成功 (+" + gained + "积分)");
        hasAction = true;
      } else {
        const msg = (signRes && signRes.msg) ? signRes.msg : JSON.stringify(signRes);
        lines.push("签到失败：" + msg);
        hasError = true;
      }
    }

    // 3. 执行每日发帖任务 (+10 积分 | 福气值+5)
    if (CONFIG.auto_post) {
      try {
        const postResult = await doDailyPost(headers, buildBody, plainMemberId, encMemberId);
        lines.push(postResult.summary);
        if (postResult.status === "success") hasAction = true;
        if (postResult.status === "fail") hasError = true;
      } catch (e) {
        log("发帖任务异常: " + e);
        lines.push("发帖异常：" + String(e.message || e));
        hasError = true;
      }
    }

    // 4. 刷新最新总积分与福气值（发帖后服务端积分异步入账，等待 2.5 秒再查）
    let finalPointValue = prePointValue;
    let finalQualPoint = preQualPoint;
    if (hasAction) {
      await sleep(2500);
      try {
        const postPoints = await postJson(POINTS_URL, headers, buildBody(plainMemberId));
        if (postPoints && postPoints.code === 200 && postPoints.data) {
          finalPointValue = postPoints.data.pointValue;
          finalQualPoint = postPoints.data.qualPoint;
        }
      } catch (e) {
        log("刷新总积分失败: " + e);
      }
    }

    if (finalPointValue !== null && finalPointValue !== undefined) {
      const qualText = (finalQualPoint !== null && finalQualPoint !== undefined) ? (" | 福气值：" + finalQualPoint) : "";
      lines.push("当前总积分：" + finalPointValue + qualText);
    }

    const title = hasError ? "任务部分失败" : (hasAction ? "今日任务完成" : "今日任务已完成");
    notify(title, lines.join("\n"));
  } catch (e) {
    notify("执行异常", String(e.message || e));
  }

  $done();
}

if (typeof $request !== "undefined") {
  captureAuth();
} else {
  runDailyTasks();
}
