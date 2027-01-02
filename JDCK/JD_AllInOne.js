/*
 * 📦 京东多功能四合一脚本 (Loon / Surge / Quantumult X / Stash / 青龙 Node.js)
 * Version: v1.0.0
 * Author: z.W.
 *
 * 集成功能：
 *   1) Cookie 自动抓取与同步 (http-request): 拦截京东请求提取 pt_key/pt_pin，5秒防抖静默同步至青龙 JD_COOKIE
 *   2) 账号过期检测 (cron: mode=check): 扫描青龙日志中的失效/过期关键词并推送预警
 *   3) 京豆资产查询 (cron: mode=bean): 读取青龙资产日志并推送今日收入、当前余额、即将过期汇总
 *   4) 充值金/日志阈值监控 (cron: mode=monitor): 提取青龙日志中指定 PIN 的最新数值，达到阈值提醒兑换
 *
 * 路由规则：
 *   - 抓包请求 (存在 $request)：自动执行【1. Cookie 同步】并快速返回
 *   - 定时/手动执行 (无 $request)：
 *       * Loon / Surge / Stash：通过插件/模块 argument 传入 mode=check | mode=bean | mode=monitor | mode=all
 *       * Node.js：支持 CLI 参数 (node JD_AllInOne.js check|bean|monitor|all) 或环境变量 JD_AIO_MODE
 *       * Quantumult X / 无参数执行：按 BoxJS 功能开关组合执行，其中京豆查询可按 jd_aio_bean_hour (默认 23 点) 自动分流
 *
 * 配置方式：
 *   优先读取脚本内 MANUAL_CONFIG，其次读取 BoxJS 持久化存储（完全兼容旧版全部 BoxJS key，无需重复填写）。
 */

// ↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓
// 可选：如果不使用 BoxJS，可直接填写下方配置（留空则自动读取 BoxJS / 环境变量）
const MANUAL_CONFIG = {
    // 青龙面板基础配置（4 个功能共享）
    url: "",                    // 例如 "http://192.168.1.1:5700"
    id: "",                     // 青龙 Open API Client ID
    secret: "",                 // 青龙 Open API Client Secret

    // 共享京东账号 Pin（过期检测 / 京豆查询 / 日志监控共用，多个用逗号分隔，留空匹配全部）
    pin: "",

    // 各功能目标脚本名称与监控参数
    check_script_name: "",      // ② 过期检测脚本名，默认 "jd_task_checkCookie"
    asset_script_name: "",      // ③ 京豆资产脚本名，默认 "jd_task_assets"
    monitor_script_name: "",    // ④ 日志监控脚本名，默认 "jd_task_dwapp"
    monitor_threshold: "",      // ④ 触发通知阈值，默认 "11"
    monitor_keyword: ""         // ④ 提取数值正则，默认 "现有:\\s*([0-9]+(?:\\.[0-9]+)?)"
};
// ↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑

const $ = new Env("JD All-In-One");

let nodeNotify = null;
if ($.isNode()) {
    try {
        nodeNotify = require("./sendNotify");
    } catch (_) {
        nodeNotify = null;
    }
}

(async () => {
    // ─── 分支 A：抓包模式 (http-request) → 仅执行 Cookie 自动抓取与同步 ───
    if (typeof $request !== "undefined") {
        await runCookieSync();
        return;
    }

    // ─── 分支 B：定时 / 手动模式 → 按参数或开关路由执行 ───
    const config = await loadAllConfig();
    const mode = resolveRunMode();

    $.log(`\n================== [JD All-In-One v1.0.0 | mode=${mode}] ==================`);

    const tasks = resolveScheduledTasks(mode, config);
    if (tasks.length === 0) {
        $.log(`[JD All-In-One] 当前模式下没有需要执行的任务（请检查 BoxJS 功能开关或时段设置）。`);
        return;
    }

    $.log(`[JD All-In-One] 本次执行任务队列: ${tasks.join(", ")}`);

    // 本次运行共享的青龙客户端（复用 Token 与同脚本日志，减少 API 请求）
    const qlClient = createQlClient(config);

    for (const task of tasks) {
        try {
            if (task === "check") {
                await runCookieCheck(config, qlClient);
            } else if (task === "bean") {
                await runBeanQuery(config, qlClient);
            } else if (task === "monitor") {
                await runLogMonitor(config, qlClient);
            }
        } catch (err) {
            $.logErr(`[${task}] 执行异常: ${err && err.message ? err.message : err}`);
            $.msg(`⚪ 京东 · ${task} 异常`, "脚本执行发生错误", String(err && err.message ? err.message : err));
        }
    }
})()
    .catch((e) => {
        $.logErr(e && e.message ? e.message : e);
        $.msg("⚪ 京东 · 运行异常", "发生未预期错误", String(e && e.message ? e.message : e));
    })
    .finally(() => {
        $.done({});
    });

// ============================================================================
//  模式解析与配置加载
// ============================================================================

function resolveRunMode() {
    // 1. 优先读取 Loon / Surge / Stash 传入的 $argument
    const arg = $.getArgument();
    if (arg) {
        const parsed = parseArgument(arg);
        if (parsed.mode) return String(parsed.mode).toLowerCase();
    }

    // 2. Node.js CLI 参数或环境变量
    if ($.isNode()) {
        const cliArg = process.argv[2];
        if (cliArg && /^(check|bean|monitor|all)$/i.test(cliArg.trim())) {
            return cliArg.trim().toLowerCase();
        }
        if (process.env.JD_AIO_MODE && process.env.JD_AIO_MODE.trim()) {
            return process.env.JD_AIO_MODE.trim().toLowerCase();
        }
    }

    // 3. 无参数兜底（如 Quantumult X 或手动直接点击运行）
    return "auto";
}

function parseArgument(arg) {
    if (!arg) return {};
    if (typeof arg === "object") return arg;
    const str = String(arg).trim();
    if (!str) return {};

    // JSON 格式
    if (str.startsWith("{")) {
        try {
            return JSON.parse(str);
        } catch (_) {}
    }

    // 简写纯模式名：check / bean / monitor / all
    if (/^(check|bean|monitor|all)$/i.test(str)) {
        return { mode: str.toLowerCase() };
    }

    // key=value&key2=value2 格式
    const result = {};
    str.split("&").forEach((pair) => {
        const idx = pair.indexOf("=");
        if (idx > 0) {
            const k = pair.slice(0, idx).trim();
            const v = safeDecodeURIComponent(pair.slice(idx + 1).trim());
            result[k] = v;
        }
    });
    return result;
}

function resolveScheduledTasks(mode, config) {
    if (mode === "check") return ["check"];
    if (mode === "bean") return ["bean"];
    if (mode === "monitor") return ["monitor"];

    const tasks = [];
    if (config.enable_check) tasks.push("check");

    if (config.enable_bean) {
        if (mode === "all") {
            tasks.push("bean");
        } else {
            // auto 模式（如 QX 单 cron）：按 jd_aio_bean_hour 判断是否在推送小时
            const beanHour = config.bean_hour;
            if (!beanHour || beanHour === "*" || beanHour.toLowerCase() === "all") {
                tasks.push("bean");
            } else {
                const currentHour = new Date().getHours();
                const allowedHours = beanHour
                    .split(/[,，\s]+/)
                    .map((h) => parseInt(h, 10))
                    .filter((h) => !isNaN(h));
                if (allowedHours.length === 0 || allowedHours.includes(currentHour)) {
                    tasks.push("bean");
                } else {
                    $.log(`[京豆查询] 当前为 ${currentHour} 点，未到设定推送时段 (${beanHour}点)，本次跳过。`);
                }
            }
        }
    }

    if (config.enable_monitor) tasks.push("monitor");
    return tasks;
}

function readSetting(manualVal, keys, defaultVal = "") {
    if (manualVal !== undefined && manualVal !== null && String(manualVal).trim() !== "") {
        return String(manualVal).trim();
    }
    for (const key of keys) {
        const val = $.getdata(key);
        if (val !== null && val !== undefined && String(val).trim() !== "") {
            return String(val).trim();
        }
    }
    return defaultVal;
}

function readBoolSetting(keys, defaultVal = true) {
    for (const key of keys) {
        const val = $.getdata(key);
        if (val !== null && val !== undefined && String(val).trim() !== "") {
            const s = String(val).trim().toLowerCase();
            if (s === "false" || s === "0" || s === "no" || s === "off") return false;
            if (s === "true" || s === "1" || s === "yes" || s === "on") return true;
        }
    }
    return defaultVal;
}

function normalizeUrl(url) {
    if (!url) return "";
    let u = url.trim();
    if (!u.startsWith("http://") && !u.startsWith("https://")) {
        u = "http://" + u;
    }
    return u.replace(/\/+$/, "");
}

async function loadAllConfig() {
    let ql_url = readSetting(MANUAL_CONFIG.url, ["jd_ql_url", "ql_url", "LOG_MONITOR_QL_URL"]);
    let ql_client_id = readSetting(MANUAL_CONFIG.id, ["jd_ql_client_id", "ql_client_id", "LOG_MONITOR_QL_ID"]);
    let ql_client_secret = readSetting(MANUAL_CONFIG.secret, ["jd_ql_client_secret", "ql_client_secret", "LOG_MONITOR_QL_SECRET"]);

    let check_script_name = readSetting(MANUAL_CONFIG.check_script_name, ["jd_cookie_check_script"], "jd_task_checkCookie");
    let asset_script_name = readSetting(MANUAL_CONFIG.asset_script_name, ["jd_asset_script_name"], "jd_task_assets");
    let monitor_script_name = readSetting(
        MANUAL_CONFIG.monitor_script_name,
        ["log_monitor_script_name", "@log_monitor.log_monitor_script_name", "jd.log.monitor.log_monitor_script_name", "LOG_MONITOR_SCRIPT_NAME"],
        "jd_task_dwapp"
    );

    // 共用 Pin（优先读取统一配置 jd_local_pin，留空时兼容回退旧版独立 Pin）
    let shared_pin = readSetting(MANUAL_CONFIG.pin, ["jd_local_pin"], "");
    let check_pin = shared_pin || readSetting("", ["jd_check_pin"], "");
    let asset_pin = shared_pin;
    let monitor_pins = shared_pin || readSetting(
        "",
        ["log_monitor_pins", "@log_monitor.log_monitor_pins", "jd.log.monitor.log_monitor_pins", "LOG_MONITOR_PINS"],
        ""
    );
    let monitor_threshold_raw = readSetting(
        MANUAL_CONFIG.monitor_threshold,
        ["log_monitor_threshold", "@log_monitor.log_monitor_threshold", "jd.log.monitor.log_monitor_threshold", "LOG_MONITOR_THRESHOLD"],
        "11"
    );
    let monitor_keyword = readSetting(
        MANUAL_CONFIG.monitor_keyword,
        ["log_monitor_keyword", "@log_monitor.log_monitor_keyword", "jd.log.monitor.log_monitor_keyword", "LOG_MONITOR_KEYWORD"],
        "现有:\\s*([0-9]+(?:\\.[0-9]+)?)"
    );

    // Node.js 环境下尝试从本地 BoxJS HTTP 补全配置
    if ($.isNode()) {
        try {
            const boxData = await fetchBoxJsHttp();
            if (boxData) {
                if (!ql_url && boxData.jd_ql_url) ql_url = String(boxData.jd_ql_url).trim();
                if (!ql_client_id && boxData.jd_ql_client_id) ql_client_id = String(boxData.jd_ql_client_id).trim();
                if (!ql_client_secret && boxData.jd_ql_client_secret) ql_client_secret = String(boxData.jd_ql_client_secret).trim();
                if (boxData.jd_cookie_check_script) check_script_name = String(boxData.jd_cookie_check_script).trim();
                if (boxData.jd_asset_script_name) asset_script_name = String(boxData.jd_asset_script_name).trim();
                if (boxData.log_monitor_script_name) monitor_script_name = String(boxData.log_monitor_script_name).trim();
                if (boxData.jd_local_pin) {
                    const p = String(boxData.jd_local_pin).trim();
                    check_pin = p;
                    asset_pin = p;
                    monitor_pins = p;
                } else {
                    if (boxData.jd_check_pin) check_pin = String(boxData.jd_check_pin).trim();
                    if (boxData.log_monitor_pins) monitor_pins = String(boxData.log_monitor_pins).trim();
                }
                if (boxData.log_monitor_threshold) monitor_threshold_raw = String(boxData.log_monitor_threshold).trim();
                if (boxData.log_monitor_keyword) monitor_keyword = String(boxData.log_monitor_keyword).trim();
            }
        } catch (_) {}
    }

    let monitor_threshold = parseFloat(monitor_threshold_raw);
    if (isNaN(monitor_threshold)) monitor_threshold = 11.0;

    return {
        ql_url: normalizeUrl(ql_url),
        ql_client_id,
        ql_client_secret,
        check_script_name,
        check_pin,
        asset_script_name,
        asset_pin,
        monitor_script_name,
        monitor_pins,
        monitor_threshold,
        monitor_keyword,
        enable_check: readBoolSetting(["jd_aio_enable_check"], true),
        enable_bean: readBoolSetting(["jd_aio_enable_bean"], true),
        enable_monitor: readBoolSetting(["jd_aio_enable_monitor"], true),
        bean_hour: readSetting("", ["jd_aio_bean_hour"], "23")
    };
}

// ============================================================================
//  模块 ①：Cookie 自动抓取与同步 (http-request)
// ============================================================================

async function runCookieSync() {
    const ql_url = normalizeUrl(readSetting(MANUAL_CONFIG.url, ["jd_ql_url", "ql_url"]));
    const ql_client_id = readSetting(MANUAL_CONFIG.id, ["jd_ql_client_id", "ql_client_id"]);
    const ql_client_secret = readSetting(MANUAL_CONFIG.secret, ["jd_ql_client_secret", "ql_client_secret"]);

    if (!ql_url || !ql_client_id || !ql_client_secret || ql_url.includes("{ql_url}")) {
        $.msg("⚪ 京东 · 配置未完成", "青龙面板信息缺失", "请在 BoxJS「京东四合一助手」填写地址与密钥");
        return;
    }

    const headers = ($request && $request.headers) || {};
    const cookie = headers["Cookie"] || headers["cookie"];
    if (!cookie) return;

    const pt_key = getCookieValue(cookie, "pt_key");
    const pt_pin_raw = getCookieValue(cookie, "pt_pin");
    if (!pt_key || !pt_pin_raw) return;

    const pt_pin = safeDecodeURIComponent(pt_pin_raw);
    const jd_cookie = `pt_key=${pt_key};pt_pin=${pt_pin};`;

    $.log(`[JD Cookie Sync] 捕获 Cookie: pt_pin=${maskPin(pt_pin)}`);

    // 保存当前捕获的 Pin 与本地设备 Pin 列表
    $.setdata(pt_pin, "JD_CURRENT_PIN");
    $.setdata(jd_cookie, `JD_COOKIE_CACHE_${pt_pin}`);
    try {
        const listKey = $.isQX() ? "QX_LOCAL_JD_PINS" : "LOON_LOCAL_JD_PINS";
        const pinsArr = JSON.parse($.getdata(listKey) || "[]");
        if (Array.isArray(pinsArr) && !pinsArr.includes(pt_pin)) {
            pinsArr.push(pt_pin);
            $.setdata(JSON.stringify(pinsArr), listKey);
        }
    } catch (_) {}

    // 抓包自动覆盖 BoxJS「指定京东账号 Pin（共用）」为当前号
    if (readBoolSetting(["jd_aio_auto_pin"], true)) {
        const prevPin = String($.getdata("jd_local_pin") || "").trim();
        if (prevPin !== pt_pin) {
            $.setdata(pt_pin, "jd_local_pin");
            $.log(`[JD Cookie Sync] 已自动覆盖 jd_local_pin 为当前号: ${maskPin(pt_pin)}`);
        }
    }

    // 防抖机制：同一 Pin 5 秒内不重复同步
    const DEBOUNCE_MS = 5000;
    const lastSyncKey = `JD_LAST_SYNC_TS_${pt_pin}`;
    const lastSyncTs = parseInt($.getdata(lastSyncKey) || "0", 10);
    const nowTs = Date.now();
    if (nowTs - lastSyncTs < DEBOUNCE_MS) {
        $.log(`[JD Cookie Sync] ${maskPin(pt_pin)} 距上次同步仅 ${nowTs - lastSyncTs}ms，防抖跳过。`);
        return;
    }
    $.setdata(String(nowTs), lastSyncKey);

    // 获取青龙 Token（失败自动重试 1 次）
    const qlClient = createQlClient({ ql_url, ql_client_id, ql_client_secret });
    const token = await qlClient.getToken();
    if (!token) {
        const lastOkTs = parseInt($.getdata("JD_SYNC_LAST_OK") || "0", 10);
        if (nowTs - lastOkTs < 60000) {
            $.log(`[JD Cookie Sync] Token 获取失败但近 60 秒内有成功记录，静默跳过（并发限流）。`);
        } else {
            $.msg("⚪ 京东 · Cookie 同步 异常", "获取青龙 Token 失败", "请检查 BoxJS 中的青龙地址与 Client ID / Secret");
        }
        return;
    }

    const result = await qlClient.syncCookie(pt_pin, jd_cookie);
    if (!result.ok) {
        $.log(`[JD Cookie Sync] 同步失败: ${result.message || "Unknown error"}`);
        return;
    }

    $.setdata(String(Date.now()), "JD_SYNC_LAST_OK");

    if (result.changed) {
        $.setdata(jd_cookie, `JD_COOKIE_CACHE_${pt_pin}`);
        $.msg(result.title, result.subtitle, result.body);
        $.log(`[JD Cookie Sync] ${result.title}: ${result.subtitle}`);
    } else {
        $.log(`[JD Cookie Sync] ${maskPin(pt_pin)} 青龙端 Cookie 一致且已启用，静默跳过通知。`);
    }
}

// ============================================================================
//  模块 ②：账号过期检测 (cron: mode=check)
// ============================================================================

async function runCookieCheck(config, qlClient) {
    const scriptName = config.check_script_name;
    const userPinStr = config.check_pin;

    $.log(`\n--- [② 账号过期检测] 目标脚本: ${scriptName} | 指定Pin: ${userPinStr || "未指定(全量)"} ---`);

    if (!qlClient.hasCredentials()) {
        $.msg("⚪ 京东 · 配置未完成", "青龙面板信息缺失", "请在 BoxJS「京东四合一助手」填写地址与密钥");
        return;
    }

    const token = await qlClient.getToken();
    if (!token) {
        $.msg("⚪ 京东 · 过期检测 异常", "获取青龙 Token 失败", "请检查 BoxJS 中的青龙地址与 Client ID / Secret");
        return;
    }

    const logContent = await qlClient.getCronLog(scriptName);
    if (!logContent) {
        $.msg("⚪ 京东 · 过期检测 异常", "读取青龙日志失败", `未找到匹配 ${scriptName} 的最近运行日志`);
        return;
    }

    const logTimestamp = extractLogTimestamp(logContent);
    const allRuns = parseQlLogBlocks(logContent);
    const expiredRuns = analyzeExpiredAccounts(allRuns, logContent);

    if (allRuns.length === 0 && expiredRuns.length === 0) {
        $.msg("⚪ 京东 · 过期检测 异常", "日志中未解析到账号数据", `脚本：${scriptName}｜时间：${formatShortTimestamp(logTimestamp)}`);
        return;
    }

    let targetExpired = expiredRuns;
    let isFiltered = false;

    if (userPinStr.trim()) {
        isFiltered = true;
        const userPins = splitPins(userPinStr);
        targetExpired = expiredRuns.filter((item) => matchTargetPins(item.pin, userPins));
        $.log(`[账号过期检测] 指定Pin: [${userPins.map(maskPin).join(", ")}] | 匹配过期账号数: ${targetExpired.length}`);
    } else {
        $.log(`[账号过期检测] 全量检测 | 发现过期账号数: ${targetExpired.length}`);
    }

    if (targetExpired.length > 0) {
        const shortTime = formatShortTimestamp(logTimestamp);
        let title;
        let subtitle;
        let body;

        if (targetExpired.length === 1) {
            const item = targetExpired[0];
            title = `🔴 京东 · Cookie 失效  ${shortTime}`;
            subtitle = `${maskPin(item.pin)} 已过期 · 请打开京东刷新`;
            body = item.reason ? `原因：${item.reason}` : "打开京东 App 即可自动抓取并同步";
        } else {
            const pinPreview =
                targetExpired.length <= 3
                    ? targetExpired.map((item) => maskPin(item.pin)).join("、")
                    : `共 ${targetExpired.length} 个账号`;
            title = `🔴 京东 · Cookie 失效 (${targetExpired.length})  ${shortTime}`;
            subtitle = `${pinPreview} 已过期`;
            body =
                targetExpired
                    .map((item, idx) => `${idx + 1}. ${maskPin(item.pin)}｜${item.reason || "Cookie 已失效"}`)
                    .join("\n") + "\n打开京东 App 即可自动抓取并同步";
        }

        $.msg(title, subtitle, body);
    } else {
        $.log(`[账号过期检测] ✅ 校验通过：目标账号状态正常，未发现 Cookie 失效。`);
    }
}

function analyzeExpiredAccounts(allRuns, fullLog) {
    const expiredKeywords = [
        "cookie失效", "cookie已失效", "账号过期", "账号已过期",
        "cookie过期", "登录失效", "未登录", "请重新登录",
        "cookie无效", "验证失败", "token过期", "失效或已过期", "重新登录"
    ];

    const expiredList = [];

    // 方法 A：基于分块精准检索
    if (allRuns && allRuns.length > 0) {
        for (const run of allRuns) {
            const { logPin, block } = run;
            const blockLower = block.toLowerCase();
            const hitKw = expiredKeywords.find((kw) => blockLower.includes(kw));
            if (hitKw) {
                const lines = block.split("\n");
                const reasonLine =
                    lines.find((l) => expiredKeywords.some((kw) => l.toLowerCase().includes(kw))) ||
                    `检测到关键词: ${hitKw}`;
                expiredList.push({ pin: logPin, reason: reasonLine.trim() });
            }
        }
    }

    // 方法 B：全日志正则扫描兜底
    if (expiredList.length === 0) {
        const lineRegex =
            /(?:账号|pin|用户)?\s*[:：\[【]?\s*([a-zA-Z0-9_\-\u4e00-\u9fa5]+)[\]】]?\s*.*?(?:cookie|登录|授权).*?(?:失效|过期|无效|失败|重新登录)/gi;
        let lm;
        while ((lm = lineRegex.exec(fullLog)) !== null) {
            const foundPin = lm[1].trim();
            if (!expiredList.some((e) => e.pin.toLowerCase() === foundPin.toLowerCase())) {
                expiredList.push({ pin: foundPin, reason: lm[0].trim() });
            }
        }
    }

    return expiredList;
}

// ============================================================================
//  模块 ③：京豆资产查询 (cron: mode=bean)
// ============================================================================

async function runBeanQuery(config, qlClient) {
    const scriptName = config.asset_script_name;
    const userPinStr = config.asset_pin;

    $.log(`\n--- [③ 京豆资产查询] 目标脚本: ${scriptName} | 过滤Pin: ${userPinStr || "未指定(全量)"} ---`);

    if (!qlClient.hasCredentials()) {
        $.msg("⚪ 京东 · 配置未完成", "青龙面板信息缺失", "请在 BoxJS「京东四合一助手」填写地址与密钥");
        return;
    }

    const token = await qlClient.getToken();
    if (!token) {
        $.msg("⚪ 京东 · 资产日报 异常", "获取青龙 Token 失败", "请检查 BoxJS 中的青龙地址与 Client ID / Secret");
        return;
    }

    const logContent = await qlClient.getCronLog(scriptName);
    if (!logContent) {
        $.msg("⚪ 京东 · 资产日报 异常", "读取青龙日志失败", `未找到匹配 ${scriptName} 的最近运行日志`);
        return;
    }

    const allRuns = parseQlLogBlocks(logContent);
    const logTimestamp = extractLogTimestamp(logContent);

    if (allRuns.length === 0) {
        $.msg("⚪ 京东 · 资产日报 异常", "日志中未找到账户数据", `脚本：${scriptName}｜时间：${formatShortTimestamp(logTimestamp)}`);
        return;
    }

    let targetRuns = allRuns;
    let isFiltered = false;

    if (userPinStr.trim()) {
        const userPins = splitPins(userPinStr);
        const matched = allRuns.filter((run) => matchTargetPins(run.logPin, userPins));
        if (matched.length > 0) {
            targetRuns = matched;
            isFiltered = true;
        } else {
            $.msg("⚪ 京东 · 资产日报 异常", "未匹配到指定 Pin", `配置 Pin：${userPinStr}｜时间：${formatShortTimestamp(logTimestamp)}`);
            return;
        }
    }

    $.log(`[京豆查询] 匹配成功，输出账号数: ${targetRuns.length} (${logTimestamp})`);

    const results = targetRuns.map((run) => {
        const todayRaw = extractAssetField(run.block, ["今日收入", "今日增加", "今日获得", "今天收入"]);
        const balanceRaw = extractAssetField(run.block, ["当前京豆", "京豆余额", "当前余额", "总京豆", "余额"]);
        const expiringRaw = extractAssetField(run.block, ["即将过期", "即将到期", "即将失效", "过期京豆"]);
        return {
            pin: run.logPin,
            todayRaw,
            todayNum: parseBeanNumber(todayRaw),
            balanceRaw,
            balanceNum: parseBeanNumber(balanceRaw),
            expiringRaw,
            expiringNum: parseBeanNumber(expiringRaw)
        };
    });

    const shortTime = formatShortTimestamp(logTimestamp);
    let title;
    let subtitle;
    let body;

    if (results.length === 1) {
        const item = results[0];
        const expiringText =
            item.expiringNum !== null
                ? item.expiringNum > 0
                    ? `${formatBeanInt(item.expiringNum)} 京豆`
                    : "无"
                : item.expiringRaw && item.expiringRaw !== "暂无数据"
                    ? item.expiringRaw
                    : "无";
        title = `🟡 京东 · 资产日报  ${shortTime}`;
        subtitle = `今日 ${formatSignedBeans(item.todayNum, item.todayRaw)}｜余额 ${formatBalanceWithYuan(item.balanceNum, item.balanceRaw)}`;
        body = `账号：${maskPin(item.pin)}｜临期：${expiringText}`;
    } else {
        const totalToday = sumBeanNumbers(results.map((r) => r.todayNum));
        const totalBalance = sumBeanNumbers(results.map((r) => r.balanceNum));

        title = `🟡 京东 · 资产日报 (${results.length})  ${shortTime}`;
        subtitle = `合计 ${formatSignedBeans(totalToday, "-")}｜余额 ${formatBalanceWithYuan(totalBalance, "-")}`;
        body = results
            .map(
                (item, idx) =>
                    `${idx + 1}. ${maskPin(item.pin)}｜` +
                    `${formatSignedBeans(item.todayNum, item.todayRaw)}` +
                    `｜余 ${item.balanceNum !== null ? formatBeanInt(item.balanceNum) : (item.balanceRaw === "暂无数据" ? "-" : item.balanceRaw)}` +
                    `｜临期 ${formatExpiringBeans(item.expiringNum, item.expiringRaw)}`
            )
            .join("\n");
    }

    $.msg(title, subtitle, body);
}

function parseBeanNumber(raw) {
    if (!raw || raw === "暂无数据") return null;
    const m = String(raw).replace(/[,，]/g, "").match(/[+\-]?\d+(?:\.\d+)?/);
    if (!m) return null;
    const n = Number(m[0]);
    return Number.isFinite(n) ? n : null;
}

function sumBeanNumbers(nums) {
    let hasAny = false;
    let total = 0;
    for (const n of nums) {
        if (n !== null) {
            hasAny = true;
            total += n;
        }
    }
    return hasAny ? total : null;
}

function formatBeanInt(n) {
    return Number(n).toLocaleString("en-US");
}

function formatSignedBeans(n, fallbackRaw) {
    if (n !== null) return (n > 0 ? "+" : "") + formatBeanInt(n);
    return fallbackRaw && fallbackRaw !== "暂无数据" ? fallbackRaw : "-";
}

function formatBalanceWithYuan(n, fallbackRaw) {
    if (n !== null) return `${formatBeanInt(n)} (¥${(n / 100).toFixed(2)})`;
    return fallbackRaw && fallbackRaw !== "暂无数据" ? fallbackRaw : "-";
}

function formatExpiringBeans(n, fallbackRaw) {
    if (n !== null) return n > 0 ? formatBeanInt(n) : "无";
    return fallbackRaw && fallbackRaw !== "暂无数据" ? fallbackRaw : "-";
}

function formatShortTimestamp(ts) {
    const m = String(ts || "").match(/\d{4}[-\/](\d{2})[-\/](\d{2})\s+(\d{2}:\d{2})/);
    return m ? `${m[1]}-${m[2]} ${m[3]}` : String(ts || "最近更新");
}

function extractAssetField(block, keywords) {
    for (const kw of keywords) {
        const re = new RegExp(
            kw + "[：:\\s]*([\\+\\-]?[\\d,，]+(?:[.．]\\d+)?\\s*(?:京豆|JB|jb)?(?:[^\\n]{0,30})?)",
            "i"
        );
        const m = block.match(re);
        if (m) return m[1].trim();
    }
    return "暂无数据";
}

// ============================================================================
//  模块 ④：充值金 / 日志阈值监控 (cron: mode=monitor)
// ============================================================================

async function runLogMonitor(config, qlClient) {
    const scriptName = config.monitor_script_name;
    const targetPins = config.monitor_pins ? splitPins(config.monitor_pins) : null;
    const threshold = config.monitor_threshold;
    const keywordRegex = config.monitor_keyword;

    $.log(
        `\n--- [④ 充值金/日志监控] 目标脚本: ${scriptName} | 判定阈值: > ${threshold} | 目标Pin: ${
            targetPins ? targetPins.map(maskPin).join(", ") : "全部账号"
        } ---`
    );

    if (!scriptName) {
        $.msg("⚪ 京东 · 日志监控 异常", "未配置目标脚本", "请在 BoxJS「京东四合一助手」填写日志监控脚本名称");
        return;
    }

    let logContent = "";

    if (qlClient.hasCredentials()) {
        const token = await qlClient.getToken();
        if (token) {
            logContent = (await qlClient.getCronLog(scriptName)) || "";
        } else {
            $.log(`[日志监控] ❌ 青龙 Token 获取失败，请检查 Client ID / Secret`);
        }
    }

    // Node.js 环境下支持本地日志文件兜底
    if (!logContent && $.isNode()) {
        const localFile = findLatestLocalLogFile(scriptName);
        if (localFile) {
            const fs = require("fs");
            logContent = fs.readFileSync(localFile, "utf8");
        }
    }

    if (!logContent) {
        $.log(`[日志监控] ⚠️ 未能获取到脚本 [${scriptName}] 的最新运行日志`);
        if (!$.isNode() && !qlClient.hasCredentials()) {
            $.msg("⚪ 京东 · 配置未完成", "青龙面板信息缺失", "请在 BoxJS「京东四合一助手」填写地址与密钥");
        }
        return;
    }

    const { allMatchedRecords, alertList } = analyzeMonitorLog(logContent, {
        target_pins: targetPins,
        threshold,
        keyword_regex: keywordRegex
    });

    if (allMatchedRecords.length > 0) {
        $.log(`📊 [目标 PIN 数值明细]`);
        allMatchedRecords.forEach((item) => {
            const statusStr =
                item.value > threshold
                    ? `🔥 高于 ${threshold} (满足可兑换条件!)`
                    : `未达到阈值 ${threshold}`;
            $.log(`👤 账号: ${maskPin(item.pin)} | 当前数值: ${item.value} [${statusStr}]`);
        });
    } else {
        $.log(`[日志监控] ⚠️ 日志中未匹配到指定 PIN 的有效数值记录`);
    }

    if (alertList.length > 0) {
        const shortTime = formatShortTimestamp(extractLogTimestamp(logContent));
        let msgTitle;
        let subTitle;
        let msgContent;

        if (alertList.length === 1) {
            const item = alertList[0];
            msgTitle = `🟣 京东 · 充值金达标  ${shortTime}`;
            subTitle = `${maskPin(item.pin)} · 现有 ${item.value} (> ${threshold})`;
            msgContent = `已满足话费兑换条件 · 来源 ${scriptName}`;
        } else {
            msgTitle = `🟣 京东 · 充值金达标 (${alertList.length})  ${shortTime}`;
            subTitle = `${alertList.length} 个账号超过阈值 (> ${threshold}) · 可兑换话费`;
            msgContent =
                alertList.map((item, idx) => `${idx + 1}. ${maskPin(item.pin)}｜现有 ${item.value}`).join("\n") +
                `\n来源：${scriptName}`;
        }

        $.log(`🎉 [日志监控] 发现 ${alertList.length} 个账号达到阈值 (> ${threshold})，推送通知！`);
        $.msg(msgTitle, subTitle, msgContent);

        if (nodeNotify && nodeNotify.sendNotify) {
            await nodeNotify.sendNotify(msgTitle, `${subTitle}\n${msgContent}`);
        }
    }
}

function analyzeMonitorLog(content, opts) {
    const lines = content.split("\n");
    const allMatchedRecords = [];
    const alertList = [];
    let currentPin = "未匹配到PIN";

    let regex;
    try {
        regex = new RegExp(opts.keyword_regex, "i");
    } catch (_) {
        regex = /现有:\s*([0-9]+(?:\.[0-9]+)?)/i;
    }

    const pinRegexPatterns = [
        /运行账户[：:\s]*([^\s;,\n\r]+)/i,
        /\[(?:Msg|Log|Temp|Run)\s+([^\]\s]+)\]/i,
        /\[(?:Msg|Log|Temp|Run)\]\s*([^\s\]]+)/i,
        /pt_pin=([^; \n\r\t]+)/i,
        /pin[：:\s]*([^\s;,\n\r]+)/i,
        /【(?:京东)?账号\s*\d*】\s*([^\s\n\r;]+)/i,
        /账号\s*\d*[：:\s]*([^\s\n\r;]+)/i
    ];

    for (const line of lines) {
        for (const pRegex of pinRegexPatterns) {
            const pinMatch = line.match(pRegex);
            if (pinMatch && pinMatch[1]) {
                currentPin = pinMatch[1].trim();
                break;
            }
        }

        const match = line.match(regex);
        if (!match) continue;

        const valStr = match[1] || match[0];
        const numVal = parseFloat(valStr);
        if (isNaN(numVal)) continue;

        const isTarget = !opts.target_pins || opts.target_pins.length === 0 || matchTargetPins(currentPin, opts.target_pins);
        if (!isTarget) continue;

        const record = { pin: currentPin, value: numVal, lineText: line };

        // 同一 PIN 保留最新一条记录
        const existingIdx = allMatchedRecords.findIndex((r) => r.pin === currentPin);
        if (existingIdx !== -1) allMatchedRecords[existingIdx] = record;
        else allMatchedRecords.push(record);

        if (numVal > opts.threshold) {
            const alertIdx = alertList.findIndex((r) => r.pin === currentPin);
            if (alertIdx !== -1) alertList[alertIdx] = record;
            else alertList.push(record);
        }
    }

    return { allMatchedRecords, alertList };
}

function findLatestLocalLogFile(scriptName) {
    const fs = require("fs");
    const path = require("path");
    const cleanName = scriptName.replace(/\.js$/i, "").replace(/\./g, "_");

    const possibleLogRoots = [
        process.env.QL_DATA_DIR ? path.join(process.env.QL_DATA_DIR, "log") : null,
        "/ql/data/log",
        "/ql/log",
        path.join(__dirname, "logs")
    ].filter(Boolean);

    const candidateDirs = [];
    for (const root of possibleLogRoots) {
        if (fs.existsSync(root)) {
            try {
                const subDirs = fs.readdirSync(root);
                for (const sub of subDirs) {
                    if (sub === scriptName || sub === cleanName || sub === `${cleanName}_js`) {
                        candidateDirs.push(path.join(root, sub));
                    }
                }
            } catch (_) {}
        }
    }

    const allLogFiles = [];
    for (const dir of candidateDirs) {
        try {
            const files = fs.readdirSync(dir);
            for (const file of files) {
                if (file.endsWith(".log")) {
                    const filePath = path.join(dir, file);
                    const stat = fs.statSync(filePath);
                    allLogFiles.push({ path: filePath, mtime: stat.mtimeMs });
                }
            }
        } catch (_) {}
    }

    allLogFiles.sort((a, b) => b.mtime - a.mtime);
    return allLogFiles.length > 0 ? allLogFiles[0].path : null;
}

// ============================================================================
//  青龙面板 Open API 客户端（带单次运行 Token / 任务列表 / 日志缓存）
// ============================================================================

function createQlClient(config) {
    const baseUrl = normalizeUrl(config.ql_url || "");
    const clientId = config.ql_client_id || "";
    const clientSecret = config.ql_client_secret || "";

    let cachedToken = null;
    let cachedCrons = null;
    const logCache = new Map();

    async function requestTokenOnce() {
        const res = await $.fetch({
            url: `${baseUrl}/open/auth/token?client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}`,
            method: "GET",
            headers: { "Content-Type": "application/json" }
        });
        if (res.error) {
            $.log(`[QL Auth] Network Error: ${res.error}`);
            return null;
        }
        try {
            const body = typeof res.body === "string" ? JSON.parse(res.body) : res.body;
            if (body && body.code === 200 && body.data && body.data.token) {
                return body.data.token;
            }
            $.log(`[QL Auth] Failed: ${JSON.stringify(body)}`);
        } catch (e) {
            $.log(`[QL Auth] Parse Error: ${e.message || e}`);
        }
        return null;
    }

    async function getToken() {
        if (cachedToken) return cachedToken;
        if (!baseUrl || !clientId || !clientSecret) return null;

        let token = await requestTokenOnce();
        if (!token) {
            $.log(`[QL Auth] 首次获取 Token 失败，1 秒后重试...`);
            await delay(1000);
            token = await requestTokenOnce();
        }
        cachedToken = token;
        return token;
    }

    function extractList(data) {
        if (!data) return null;
        if (Array.isArray(data)) return data;
        if (Array.isArray(data.list)) return data.list;
        if (Array.isArray(data.data)) return data.data;
        return null;
    }

    async function getCronsList(token) {
        if (cachedCrons) return cachedCrons;
        const res = await $.fetch({
            url: `${baseUrl}/open/crons`,
            method: "GET",
            headers: { Authorization: `Bearer ${token}` }
        });
        if (res.error) return null;
        try {
            const d = typeof res.body === "string" ? JSON.parse(res.body) : res.body;
            const list = extractList(d && d.data);
            if (list) cachedCrons = list;
            return list;
        } catch (_) {
            return null;
        }
    }

    async function getCronLog(scriptName) {
        const cacheKey = String(scriptName || "").trim().toLowerCase();
        if (logCache.has(cacheKey)) {
            $.log(`[QL Log] 命中本次运行日志缓存: ${scriptName}`);
            return logCache.get(cacheKey);
        }

        const token = await getToken();
        if (!token) return null;

        const list = await getCronsList(token);
        if (!list || list.length === 0) return null;

        const baseName = scriptName.split("/").pop().replace(/\.js$/i, "").toLowerCase();
        const targets = list.filter((c) => {
            const cmd = (c.command || "").toLowerCase();
            const name = (c.name || "").toLowerCase();
            const val = (c.value || "").toLowerCase();
            return cmd.includes(baseName) || name.includes(baseName) || val.includes(baseName);
        });

        if (targets.length === 0) return null;

        targets.sort((a, b) => {
            const tA = new Date(a.last_execution_time || a.updatedAt || a.createdAt || 0).getTime();
            const tB = new Date(b.last_execution_time || b.updatedAt || b.createdAt || 0).getTime();
            return tB - tA;
        });

        const targetId = targets[0].id || targets[0]._id;
        let content = null;

        // 1. 优先读取最新日志
        const logRes = await $.fetch({
            url: `${baseUrl}/open/crons/${targetId}/log`,
            method: "GET",
            headers: { Authorization: `Bearer ${token}` }
        });
        if (!logRes.error && logRes.body) {
            try {
                const ld = typeof logRes.body === "string" ? JSON.parse(logRes.body) : logRes.body;
                if (ld && ld.data) {
                    content = typeof ld.data === "string" ? ld.data : ld.data.log || ld.data.content || null;
                }
            } catch (_) {}
        }

        // 2. 备用读取历史日志列表
        if (!content || content.trim().length === 0) {
            const logsRes = await $.fetch({
                url: `${baseUrl}/open/crons/${targetId}/logs`,
                method: "GET",
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!logsRes.error && logsRes.body) {
                try {
                    const hd = typeof logsRes.body === "string" ? JSON.parse(logsRes.body) : logsRes.body;
                    const logList = extractList(hd && hd.data);
                    if (logList && logList.length > 0) {
                        const lastLog = logList[logList.length - 1];
                        content = typeof lastLog === "string" ? lastLog : lastLog.content || lastLog.log || null;
                    }
                } catch (_) {}
            }
        }

        logCache.set(cacheKey, content || null);
        return content || null;
    }

    async function syncCookie(pt_pin, newValue) {
        const token = await getToken();
        if (!token) return { ok: false, message: "Missing token" };

        const headers = {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        };

        const getRes = await $.fetch({
            url: `${baseUrl}/open/envs?searchValue=${encodeURIComponent(pt_pin)}`,
            method: "GET",
            headers
        });

        if (getRes.error) {
            return { ok: false, message: String(getRes.error) };
        }

        try {
            const body = typeof getRes.body === "string" ? JSON.parse(getRes.body) : getRes.body;
            if (!body || body.code !== 200) {
                return { ok: false, message: `Qinglong response code=${body && body.code}` };
            }

            const envs = extractList(body.data);
            if (!envs) {
                return { ok: false, message: "Unknown Qinglong data structure" };
            }

            const targetEnv = envs.find(
                (e) => e && e.name === "JD_COOKIE" && typeof e.value === "string" && e.value.includes(`pt_pin=${pt_pin}`)
            );

            let changed = false;

            if (targetEnv) {
                const envId = targetEnv.id !== undefined ? targetEnv.id : targetEnv._id;

                // 被禁用则先启用
                if (targetEnv.status !== 0) {
                    await $.fetch({
                        url: `${baseUrl}/open/envs/enable`,
                        method: "PUT",
                        headers,
                        body: JSON.stringify([envId])
                    });
                    changed = true;
                }

                // 值不同则更新
                if (targetEnv.value !== newValue) {
                    await $.fetch({
                        url: `${baseUrl}/open/envs`,
                        method: "PUT",
                        headers,
                        body: JSON.stringify({
                            id: envId,
                            name: "JD_COOKIE",
                            value: newValue,
                            remarks: targetEnv.remarks
                        })
                    });
                    return {
                        ok: true,
                        changed: true,
                        title: "🟢 京东 · Cookie 已更新",
                        subtitle: `${maskPin(pt_pin)} · 已同步至青龙`,
                        body: "JD_COOKIE 已刷新并保持启用状态"
                    };
                }

                if (changed) {
                    return {
                        ok: true,
                        changed: true,
                        title: "🟢 京东 · Cookie 已启用",
                        subtitle: `${maskPin(pt_pin)} · 已恢复启用状态`,
                        body: "Cookie 值未变化，已从禁用状态自动重新启用"
                    };
                }

                return { ok: true, changed: false };
            }

            // 未找到则新增
            await $.fetch({
                url: `${baseUrl}/open/envs`,
                method: "POST",
                headers,
                body: JSON.stringify([
                    {
                        name: "JD_COOKIE",
                        value: newValue,
                        remarks: `Created by JD_AllInOne for ${pt_pin}`
                    }
                ])
            });

            return {
                ok: true,
                changed: true,
                title: "🟢 京东 · Cookie 已录入",
                subtitle: `${maskPin(pt_pin)} · 已新增至青龙`,
                body: "青龙已自动创建 JD_COOKIE 环境变量"
            };
        } catch (e) {
            return { ok: false, message: e.message || String(e) };
        }
    }

    return {
        hasCredentials: () => Boolean(baseUrl && clientId && clientSecret),
        getToken,
        getCronLog,
        syncCookie
    };
}

// ============================================================================
//  通用日志解析与工具函数
// ============================================================================

function parseQlLogBlocks(logContent) {
    const runPatterns = [
        /\[Run\]\s*运行账户:\s*(\S+)/g,
        /【(?:京东)?账号\s*\d*】\s*(\S+)/g,
        /账号\s*\d+[：:]\s*(\S+)/g
    ];

    const matches = [];
    for (const pattern of runPatterns) {
        let rm;
        pattern.lastIndex = 0;
        while ((rm = pattern.exec(logContent)) !== null) {
            matches.push({ logPin: rm[1].trim(), index: rm.index });
        }
        if (matches.length > 0) break;
    }

    matches.sort((a, b) => a.index - b.index);

    const uniqueRuns = [];
    matches.forEach((m) => {
        if (!uniqueRuns.some((u) => u.index === m.index || u.logPin === m.logPin)) {
            uniqueRuns.push(m);
        }
    });

    for (let i = 0; i < uniqueRuns.length; i++) {
        const nextIdx = i + 1 < uniqueRuns.length ? uniqueRuns[i + 1].index : logContent.length;
        uniqueRuns[i].block = logContent.slice(uniqueRuns[i].index, nextIdx);
    }
    return uniqueRuns;
}

function extractLogTimestamp(logContent) {
    const m = logContent.match(/(\d{4}[-\/]\d{2}[-\/]\d{2}\s+\d{2}:\d{2}:\d{2})/);
    return m ? m[1] : "最近一次运行";
}

function splitPins(pinStr) {
    return String(pinStr || "")
        .split(/[,，;\n\r\s]+/)
        .map((p) => p.trim())
        .filter(Boolean);
}

function matchTargetPins(actualPin, targetPins) {
    const a = safeDecodeURIComponent(String(actualPin || "")).toLowerCase();
    return targetPins.some((p) => {
        const t = safeDecodeURIComponent(String(p || "")).toLowerCase();
        return a.includes(t) || t.includes(a);
    });
}

function getCookieValue(cookieStr, key) {
    const match = cookieStr.match(new RegExp(`(?:^|;\\s*)${key}=([^;]*)`));
    return match ? match[1] : null;
}

function safeDecodeURIComponent(s) {
    try {
        return decodeURIComponent(s);
    } catch (_) {
        return s;
    }
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function maskPin(str) {
    if (!str) return "";
    let s = safeDecodeURIComponent(String(str));
    if (s.toLowerCase().indexOf("jd_") === 0) {
        const actual = s.substring(3);
        return actual.length <= 4
            ? "jd_" + actual[0] + "***" + actual[actual.length - 1]
            : "jd_" + actual.substring(0, 2) + "***" + actual.substring(actual.length - 2);
    }
    if (s.length <= 6) return s[0] + "***" + s[s.length - 1];
    return s.substring(0, 3) + "***" + s.substring(s.length - 3);
}

function fetchBoxJsHttp() {
    const http = require("http");
    return new Promise((resolve, reject) => {
        const req = http.get("http://127.0.0.1:5624/api/getdata", { timeout: 2000 }, (res) => {
            let data = "";
            res.on("data", (chunk) => (data += chunk));
            res.on("end", () => {
                try {
                    const json = JSON.parse(data);
                    resolve(json.datas || json.data || json);
                } catch (e) {
                    reject(e);
                }
            });
        });
        req.on("error", (err) => reject(err));
        req.on("timeout", () => {
            req.destroy();
            reject(new Error("Timeout"));
        });
    });
}

// ============================================================================
//  跨平台 Env 封装 (Loon / Surge / Quantumult X / Stash / Node.js)
// ============================================================================

function Env(name) {
    return new (class {
        constructor(name) {
            this.name = name;
            this._memStore = {};
            this.isQX = () => typeof $task !== "undefined";
            this.isLoon = () => typeof $loon !== "undefined";
            this.isStash = () => typeof $environment !== "undefined" && Boolean($environment["stash-version"]);
            this.isSurge = () => typeof $httpClient !== "undefined" && !this.isLoon() && !this.isStash();
            this.isNode = () => typeof module !== "undefined" && !!module.exports && !this.isQX() && !this.isLoon() && !this.isSurge() && !this.isStash();

            this.log = (...args) => console.log(...args);
            this.logErr = (...args) => console.log(`❌ [${this.name}]`, ...args);

            this.getArgument = () => {
                if (typeof $argument !== "undefined" && $argument !== null && String($argument).trim() !== "") {
                    return $argument;
                }
                return null;
            };

            this.getdata = (key) => {
                try {
                    if (this.isQX()) return $prefs.valueForKey(key);
                    if (this.isLoon() || this.isSurge() || this.isStash()) return $persistentStore.read(key);
                    if (this.isNode()) return this._memStore[key] !== undefined ? this._memStore[key] : process.env[key];
                } catch (_) {}
                return null;
            };

            this.setdata = (val, key) => {
                try {
                    const strVal = String(val);
                    if (this.isQX()) return $prefs.setValueForKey(strVal, key);
                    if (this.isLoon() || this.isSurge() || this.isStash()) return $persistentStore.write(strVal, key);
                    if (this.isNode()) {
                        this._memStore[key] = strVal;
                        return true;
                    }
                } catch (_) {}
                return false;
            };

            this.msg = (title = this.name, subtitle = "", body = "") => {
                if (this.isQX()) $notify(title, subtitle, body);
                else if (this.isLoon() || this.isSurge() || this.isStash()) $notification.post(title, subtitle, body);
                else this.log(`[通知] ${title}${subtitle ? " | " + subtitle : ""}\n${body}`);
            };

            this.fetch = (options) => {
                const method = (options.method || "GET").toUpperCase();
                if (this.isQX()) {
                    return $task
                        .fetch({ ...options, method })
                        .then((res) => ({
                            status: res.statusCode || res.status || 200,
                            headers: res.headers || {},
                            body: res.body,
                            error: null
                        }))
                        .catch((err) => ({ status: 0, headers: {}, body: "", error: err && err.error ? err.error : String(err) }));
                }
                if (this.isLoon() || this.isSurge() || this.isStash()) {
                    return new Promise((resolve) => {
                        const fn = $httpClient[method.toLowerCase()];
                        if (typeof fn !== "function") {
                            resolve({ status: 0, headers: {}, body: "", error: `Unsupported method: ${method}` });
                            return;
                        }
                        fn(options, (err, response, body) => {
                            resolve({
                                status: response ? response.status || response.statusCode : 0,
                                headers: response ? response.headers || {} : {},
                                body: body || "",
                                error: err || null
                            });
                        });
                    });
                }
                if (this.isNode()) {
                    const mod = options.url.startsWith("https") ? require("https") : require("http");
                    const u = new URL(options.url);
                    return new Promise((resolve) => {
                        const req = mod.request(
                            u,
                            { method, headers: options.headers || {} },
                            (res) => {
                                let body = "";
                                res.on("data", (chunk) => (body += chunk));
                                res.on("end", () =>
                                    resolve({ status: res.statusCode, headers: res.headers, body, error: null })
                                );
                            }
                        );
                        req.on("error", (err) => resolve({ status: 0, headers: {}, body: "", error: err.message || String(err) }));
                        if (options.body) {
                            req.write(typeof options.body === "string" ? options.body : JSON.stringify(options.body));
                        }
                        req.end();
                    });
                }
                return Promise.resolve({ status: 0, headers: {}, body: "", error: "Unsupported runtime" });
            };

            this.done = (val = {}) => {
                if (this.isQX()) {
                    if (typeof $request !== "undefined") $done(val);
                    else $done();
                } else if (this.isLoon() || this.isSurge() || this.isStash()) {
                    $done(val);
                }
            };
        }
    })(name);
}
