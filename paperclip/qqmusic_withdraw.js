/*
 * QQ 音乐金币自动提现 (Loon)
 *
 * 复用 @MaYIHEI qqmusic.js 存储在 $persistentStore 中的 `qqmusic_data` 凭证（含自动续期），
 * 通过 music.adsEarning.PointWithdrawSvr 查询余额/档位并发起金币提现。
 *
 * 参数（通过 Loon 插件 [Argument] 传入）：
 * - mode:   "vip05" (默认，每天 0.5 元 VIP 专享档) | "highest" (最高可用档) | "big_only" (仅 10元/20元 大额档)
 * - notify: true | false (是否发送系统通知，默认 true)
 */

const APP_NAME = "QQ音乐提现";
const CK_KEY = "qqmusic_data";
const APP_API_URL = "https://u6.y.qq.com/cgi-bin/musics.fcg";
const REFRESH_API_URL = "https://u.y.qq.com/cgi-bin/musicu.fcg";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) QQMusic";

const ERR_MSG = {
  12453126: "服务不稳定，奖励将延迟到账",
  12453127: "当前金币余额不足",
  12453128: "今日提现次数已达上限",
  12453129: "今日提现金额已达上限",
  12453130: "今日该档位提现额度已抢光",
  12453131: "今日提现总额度已抢光",
  12453135: "请先在 App 内完成实名认证",
  12453136: "提现功能正在升级",
  12453137: "账号疑似违规无法提现",
  12453138: "提现功能正在升级",
  12453140: "连续签到天数未达标",
  12453141: "该档位仍在冷却间隔期内",
  12453142: "已超过该档位提现次数上限",
  12453147: "该档位仅限绿钻会员(VIP)",
  12453149: "该档位仅限超级会员(SVIP)",
  12453153: "触发安全校验，请打开 App 手动提现",
  12453154: "需要开通会员才可提现该档位",
  12453155: "该档位需要观看广告解锁",
  12453156: "今日定向提现额度已抢光",
  12453158: "已达会员年度提现次数上限",
  12453159: "重复提交，请勿重复操作",
  12453160: "今日提现额度已抢光"
};

function log(msg) {
  console.log("[" + APP_NAME + "] " + msg);
}

function parseBool(val, def) {
  if (val === undefined || val === null || val === "") return def;
  if (typeof val === "boolean") return val;
  const s = String(val).trim().toLowerCase();
  if (s === "false" || s === "0" || s === "no" || s === "off") return false;
  if (s === "true" || s === "1" || s === "yes" || s === "on") return true;
  return def;
}

function parseArguments() {
  const cfg = { mode: "vip05", notify: true };
  if (typeof $argument === "undefined" || $argument === null) return cfg;

  if (typeof $argument === "object") {
    if ("withdraw_mode" in $argument) cfg.mode = String($argument.withdraw_mode || "vip05").trim();
    if ("mode" in $argument) cfg.mode = String($argument.mode || "vip05").trim();
    if ("withdraw_notify" in $argument) cfg.notify = parseBool($argument.withdraw_notify, true);
    if ("notify" in $argument) cfg.notify = parseBool($argument.notify, true);
    return cfg;
  }

  const raw = String($argument).trim();
  if (!raw) return cfg;

  if (raw.includes("=")) {
    for (const pair of raw.split("&")) {
      const idx = pair.indexOf("=");
      if (idx === -1) continue;
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      if (k === "mode" || k === "withdraw_mode") cfg.mode = v || "vip05";
      if (k === "notify" || k === "withdraw_notify") cfg.notify = parseBool(v, true);
    }
  }
  return cfg;
}

const CONFIG = parseArguments();

function notify(subtitle, body) {
  log(subtitle + " | " + body);
  if (CONFIG.notify) {
    $notification.post(APP_NAME, subtitle, body);
  }
}

function formatYuan(fen) {
  return (Number(fen || 0) / 100).toFixed(2);
}

function todayDateStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + day;
}

function hash33(text) {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) {
    hash += (hash << 5) + text.charCodeAt(i);
  }
  return hash & 0x7fffffff;
}

function rotateLeft(value, bits) {
  return (value << bits) | (value >>> (32 - bits));
}

function bytesToBase64(bytes) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i];
    const b2 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b3 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (b1 << 16) | (b2 << 8) | b3;
    out += chars[(n >> 18) & 63];
    out += chars[(n >> 12) & 63];
    out += i + 1 < bytes.length ? chars[(n >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? chars[n & 63] : "=";
  }
  return out;
}

function sha1Hex(text) {
  const input = unescape(encodeURIComponent(text));
  const words = [];
  for (let i = 0; i < input.length; i++) {
    words[i >> 2] = (words[i >> 2] || 0) | (input.charCodeAt(i) << (24 - (i % 4) * 8));
  }
  words[input.length >> 2] = (words[input.length >> 2] || 0) | (0x80 << (24 - (input.length % 4) * 8));
  words[(((input.length + 8) >> 6) + 1) * 16 - 1] = input.length * 8;

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Array(80);

  for (let offset = 0; offset < words.length; offset += 16) {
    for (let i = 0; i < 80; i++) {
      w[i] = i < 16 ? (words[offset + i] || 0) : rotateLeft(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotateLeft(a, 5) + f + e + k + w[i]) | 0;
      e = d;
      d = c;
      c = rotateLeft(b, 30);
      b = a;
      a = temp;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }

  return [h0, h1, h2, h3, h4]
    .map((v) => ("00000000" + (v >>> 0).toString(16)).slice(-8))
    .join("");
}

function zzcSign(payload) {
  const hash = sha1Hex(payload).toUpperCase();
  const part1Indexes = [23, 14, 6, 36, 16, 7, 19];
  const part2Indexes = [16, 1, 32, 12, 19, 27, 8, 5];
  const scramble = [89, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143, 161, 121, 179];
  const part1 = part1Indexes.map((i) => hash[i]).join("");
  const part2 = part2Indexes.map((i) => hash[i]).join("");
  const bytes = scramble.map((v, i) => v ^ parseInt(hash.slice(i * 2, i * 2 + 2), 16));
  const middle = bytesToBase64(bytes).replace(/[\\/+=]/g, "");
  return ("zzc" + part1 + middle + part2).toLowerCase();
}

function genToken() {
  return Date.now().toString(36) + Math.random().toString(36).substring(2);
}

function httpPost(url, bodyStr, headers) {
  return new Promise((resolve, reject) => {
    $httpClient.post(
      {
        url: url,
        headers: Object.assign(
          {
            "content-type": "application/json",
            accept: "application/json",
            "User-Agent": UA
          },
          headers || {}
        ),
        body: bodyStr
      },
      (err, resp, data) => {
        if (err) {
          reject(new Error(String(err)));
          return;
        }
        try {
          resolve(typeof data === "string" ? JSON.parse(data) : data);
        } catch (e) {
          reject(new Error("响应解析失败: " + String(data || "").slice(0, 200)));
        }
      }
    );
  });
}

async function refreshKeyIfNeeded(snap, uin, force) {
  if (!snap.refresh_key) return snap;
  const ageMs = Date.now() - Number(snap.ts || 0);
  if (!force && ageMs < 12 * 3600 * 1000) return snap;

  log("尝试自动续期 musickey...");
  const body = {
    comm: {
      ct: 24,
      cv: 0,
      format: "json",
      tmeAppID: "qqmusic",
      tmeLoginType: String(snap.login_type || "1"),
      uin: Number(uin),
      authst: snap.authst
    },
    req1: {
      module: "music.login.LoginServer",
      method: "Login",
      param: {
        str_musicid: uin,
        musicid: Number(uin),
        musickey: snap.authst,
        refresh_key: snap.refresh_key,
        loginMode: 2
      }
    }
  };
  try {
    const res = await httpPost(REFRESH_API_URL, JSON.stringify(body));
    const data = res && res.req1 && res.req1.data;
    if (res && res.code === 0 && res.req1 && res.req1.code === 0 && data && data.musickey) {
      snap.authst = data.musickey;
      if (data.refresh_key) snap.refresh_key = data.refresh_key;
      snap.ts = Date.now();
      $persistentStore.write(JSON.stringify(snap), CK_KEY);
      log("musickey 续期成功");
    } else {
      log("musickey 续期未更新，继续使用库存凭证");
    }
  } catch (e) {
    log("musickey 续期异常: " + e);
  }
  return snap;
}

async function rpcCall(snap, uin, cgiKey, reqMap) {
  const payload = Object.assign(
    {
      comm: {
        g_tk: hash33(snap.authst || ""),
        uin: Number(uin),
        format: "json",
        inCharset: "utf-8",
        outCharset: "utf-8",
        notice: 0,
        platform: "h5",
        needNewCode: 1,
        ct: 23,
        cv: 0,
        tmeAppID: "qqmusic",
        tmeLoginType: String(snap.login_type || "1"),
        authst: snap.authst,
        mesh_devops: "DevopsBase"
      }
    },
    reqMap
  );
  const bodyStr = JSON.stringify(payload);
  const sign = zzcSign(bodyStr);
  const url = APP_API_URL + "?_webcgikey=" + encodeURIComponent(cgiKey) + "&_=" + Date.now() + "&sign=" + sign;
  return httpPost(url, bodyStr, {
    "content-type": "application/x-www-form-urlencoded",
    Cookie: "uin=o" + uin + "; qm_keyst=" + snap.authst
  });
}

function selectTargetTier(tiers, pointBalance, mode) {
  const list = Array.isArray(tiers) ? tiers : [];
  const normalTiers = list.filter((t) => t && Number(t.flag) !== 5); // 排除需做广告任务的提现卡

  if (mode === "vip05") {
    const exact = normalTiers.find((t) => Number(t.cashAmount) === 50 && Number(t.flag) === 1)
      || normalTiers.find((t) => Number(t.tierSeq) === 13)
      || normalTiers.find((t) => Number(t.cashAmount) === 50);
    return { tier: exact || null, label: "0.50元 VIP每日档" };
  }

  if (mode === "big_only") {
    const candidates = normalTiers
      .filter((t) => Number(t.cashAmount) >= 1000 && Number(t.ret) === 0 && pointBalance >= Number(t.pointAmount || 0))
      .sort((a, b) => Number(b.cashAmount) - Number(a.cashAmount));
    return { tier: candidates[0] || null, label: "大额档位(≥10元)" };
  }

  // highest: 优先最高可用档位
  const candidates = normalTiers
    .filter((t) => Number(t.ret) === 0 && pointBalance >= Number(t.pointAmount || 0))
    .sort((a, b) => Number(b.cashAmount) - Number(a.cashAmount));
  return { tier: candidates[0] || null, label: "最高可用档位" };
}

function describeCode(code) {
  return ERR_MSG[code] || ("错误码 " + code);
}

async function run() {
  const raw = $persistentStore.read(CK_KEY);
  if (!raw) {
    notify("尚未获取凭证", "请先打开 QQ 音乐「我的 → 会员中心」或「金币中心」抓取 Cookie");
    $done();
    return;
  }

  let snap;
  try {
    snap = JSON.parse(raw);
  } catch (e) {
    notify("凭证解析失败", "请重新抓取 QQ 音乐 Cookie");
    $done();
    return;
  }

  const uin = String(snap.uin || "").replace(/^o/i, "");
  if (!uin || !snap.authst) {
    notify("凭证不完整", "缺少 uin 或 authst，请重新抓取 QQ 音乐 Cookie");
    $done();
    return;
  }

  try {
    snap = await refreshKeyIfNeeded(snap, uin, false);

    // 1. 一次查询余额档位、收款账户、最近提现记录
    let infoRes = await rpcCall(snap, uin, "QueryWithdrawTierInfo", {
      req_0: { module: "music.adsEarning.PointWithdrawSvr", method: "QueryWithdrawTierInfo", param: { placeholder: "" } },
      req_1: { module: "music.adsEarning.PointWithdrawSvr", method: "GetRecipientAccount", param: {} },
      req_2: { module: "music.adsEarning.PointWithdrawSvr", method: "QueryPointWithdrawRecords", param: { page: 1, pageSize: 5 } }
    });

    // 若登录失效，强制续期一次后重试
    if (!infoRes || infoRes.code !== 0 || !infoRes.req_0 || infoRes.req_0.code === 1000) {
      snap = await refreshKeyIfNeeded(snap, uin, true);
      infoRes = await rpcCall(snap, uin, "QueryWithdrawTierInfo", {
        req_0: { module: "music.adsEarning.PointWithdrawSvr", method: "QueryWithdrawTierInfo", param: { placeholder: "" } },
        req_1: { module: "music.adsEarning.PointWithdrawSvr", method: "GetRecipientAccount", param: {} },
        req_2: { module: "music.adsEarning.PointWithdrawSvr", method: "QueryPointWithdrawRecords", param: { page: 1, pageSize: 5 } }
      });
    }

    if (!infoRes || infoRes.code !== 0 || !infoRes.req_0 || infoRes.req_0.code !== 0 || !infoRes.req_0.data) {
      const errCode = infoRes && infoRes.req_0 ? infoRes.req_0.code : (infoRes ? infoRes.code : "network");
      notify("查询提现信息失败", "返回码：" + errCode + "（如凭证失效请重新打开 QQ 音乐抓取）");
      $done();
      return;
    }

    const withdrawData = infoRes.req_0.data;
    const pointBalance = Number(withdrawData.pointBalance || 0);
    const balanceYuan = formatYuan(withdrawData.canWithdrawAmount || Math.floor(pointBalance / 100));
    const checkInDays = Number(withdrawData.userCheckInDays || 0);

    // 确定收款渠道：优先使用已绑定的收款渠道，否则微信登录=2，QQ登录=1
    const rec = infoRes.req_1;
    let channel = String(snap.login_type || "1") === "2" ? 2 : 1;
    if (rec && rec.code === 0 && rec.data && rec.data.channel) {
      channel = Number(rec.data.channel);
    }
    const channelName = channel === 2 ? "微信支付" : "QQ钱包";

    log("余额: " + pointBalance + " 金币 (¥" + balanceYuan + "), 连签: " + checkInDays + "天, 渠道: " + channelName + ", 模式: " + CONFIG.mode);

    // 2. 防重复：检查今天是否已经有成功或处理中的提现记录
    const today = todayDateStr();
    const records = (infoRes.req_2 && infoRes.req_2.code === 0 && infoRes.req_2.data && Array.isArray(infoRes.req_2.data.records))
      ? infoRes.req_2.data.records
      : [];
    const todayRecord = records.find(
      (r) => r && String(r.createTime || "").startsWith(today) && (Number(r.status) === 1 || Number(r.status) === 3)
    );
    if (todayRecord) {
      const amt = formatYuan(todayRecord.amount);
      notify(
        "今日已提现",
        "今日已提现 ¥" + amt + "（" + (Number(todayRecord.channel) === 2 ? "微信支付" : "QQ钱包") + "）\n当前余额：" + pointBalance + " 金币（约 ¥" + balanceYuan + "）"
      );
      $done();
      return;
    }

    // 3. 选择目标档位
    const picked = selectTargetTier(withdrawData.tiers, pointBalance, CONFIG.mode);
    const tier = picked.tier;
    if (!tier) {
      notify(
        "暂无可提现档位",
        "策略：" + picked.label + "\n当前余额：" + pointBalance + " 金币（约 ¥" + balanceYuan + "），连签 " + checkInDays + " 天"
      );
      $done();
      return;
    }

    const tierYuan = formatYuan(tier.cashAmount);
    const tierPoints = Number(tier.pointAmount || 0);

    if (pointBalance < tierPoints) {
      notify(
        "金币暂不足",
        "目标档位：¥" + tierYuan + "（需 " + tierPoints + " 金币）\n当前余额：" + pointBalance + " 金币，还差 " + (tierPoints - pointBalance) + " 金币"
      );
      $done();
      return;
    }

    if (Number(tier.ret || 0) !== 0) {
      notify(
        "暂不可提现 ¥" + tierYuan,
        "原因：" + describeCode(Number(tier.ret)) + "\n当前余额：" + pointBalance + " 金币（约 ¥" + balanceYuan + "）"
      );
      $done();
      return;
    }

    // 4. 发起提现
    const withdrawParam = Object.assign({}, tier, {
      channel: channel,
      token: genToken()
    });
    log("发起提现: ¥" + tierYuan + " (tierSeq=" + tier.tierSeq + ", channel=" + channel + ")");

    const wdRes = await rpcCall(snap, uin, "PointWithdraw", {
      req_0: {
        module: "music.adsEarning.PointWithdrawSvr",
        method: "PointWithdraw",
        param: withdrawParam
      }
    });
    log("提现返回: " + JSON.stringify(wdRes));

    const req0 = wdRes && wdRes.req_0;
    const wdCode = req0 ? Number(req0.code) : -1;

    if (wdRes && wdRes.code === 0 && wdCode === 0) {
      const remainPoints = Math.max(0, pointBalance - tierPoints);
      const remainYuan = formatYuan(Math.floor(remainPoints / 100));
      notify(
        "提现成功 ¥" + tierYuan,
        "渠道：" + channelName + "\n剩余余额：" + remainPoints + " 金币（约 ¥" + remainYuan + "）"
      );
    } else {
      notify(
        "提现未成功 (¥" + tierYuan + ")",
        "原因：" + describeCode(wdCode) + "\n当前余额：" + pointBalance + " 金币（约 ¥" + balanceYuan + "）"
      );
    }
  } catch (e) {
    notify("执行异常", String(e.message || e));
  }

  $done();
}

run();
