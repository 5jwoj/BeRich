# 京东 Cookie 同步与助手合集 (JDCK)

> **作者**: z.W.

## 🚀 四合一单脚本（推荐）

`JD_AllInOne.js` 将本目录的 4 个京东功能整合为**单个跨平台脚本**（兼容 Loon / Surge / Quantumult X / Stash / 青龙 Node.js），复用原有 BoxJS 配置 key，无需重复填写：

1. **Cookie 自动抓取同步**（`http-request` 拦截自动触发，5 秒防抖 + 静默同步）
2. **账号过期检测**（`mode=check`，定时扫描青龙日志并预警）
3. **京豆资产查询**（`mode=bean`，定时推送京豆今日收入/余额/即将过期汇总）
4. **充值金/日志阈值监控**（`mode=monitor`，提取指定 Pin 最新数值，超阈值提醒兑换）

| 平台 | 一体化配置链接 |
| :--- | :--- |
| **通用核心脚本** | `https://raw.githubusercontent.com/5jwoj/BeRich/main/JDCK/JD_AllInOne.js` |
| **Loon 插件** | `https://raw.githubusercontent.com/5jwoj/BeRich/main/JDCK/JD_AllInOne_Loon.plugin` |
| **Surge 模块** | `https://raw.githubusercontent.com/5jwoj/BeRich/main/JDCK/JD_AllInOne_Surge.sgmodule` |
| **Stash 覆写** | `https://raw.githubusercontent.com/5jwoj/BeRich/main/JDCK/JD_AllInOne_Stash.stoverride` |
| **Quantumult X 配置** | `https://raw.githubusercontent.com/5jwoj/BeRich/main/JDCK/JD_AllInOne_QX.conf` |

> **Node.js / 青龙面板执行**：支持 `node JD_AllInOne.js check|bean|monitor|all` 或环境变量 `JD_AIO_MODE`。

---

## 原独立脚本说明（保留兼容）

自动捕获京东 App 或小程序中的 Cookie (`pt_key`, `pt_pin`) 并同步到青龙面板环境变量 (`JD_COOKIE`)。

## ✨ 功能特点

- 🎣 **自动捕获**: 打开京东 App 或小程序时自动捕获 Cookie
- 🔄 **自动同步**: 捕获后立即同步到配置的青龙面板
- 🛠️ **自动更新**: 自动识别并更新已有环境变量的值
- ⚡ **状态检查**: 自动确保环境变量处于启用状态
- 🔔 **智能通知**: 首次捕获或同步成功时发送通知
- 📝 **详细日志**: 在 Loon 日志中可查看详细运行信息

## 📦 安装说明

### Loon

在 Loon 的「插件」中添加：

| 类型 | 链接 |
| :--- | :--- |
| **插件地址** | `https://raw.githubusercontent.com/5jwoj/BeRich/main/JDCK/JD_Cookie_Sync_Loon.plugin` |
| **BoxJS订阅** | `https://raw.githubusercontent.com/5jwoj/BeRich/main/boxjs/BeRich_Loon.boxjs.json` |

详细安装与配置指南请查看：[README_Loon.md](README_Loon.md)

### Surge

在 Surge 的「模块」或「脚本」中添加：

| 类型 | 链接 |
| :--- | :--- |
| **模块地址** | `https://raw.githubusercontent.com/5jwoj/BeRich/main/JDCK/JD_Cookie_Sync_Surge.sgmodule` |

### Quantumult X

在 Quantumult X 的配置文件中添加以下内容：

**方法一：使用远程脚本（推荐）**

在 `[rewrite_local]` 部分添加：
```
^https?://api\.m\.jd\.com/ url script-request-header https://raw.githubusercontent.com/5jwoj/BeRich/main/JDCK/JD_Cookie_Sync_QX.js
```

在 `[mitm]` 部分的 `hostname` 中添加：
```
hostname = api.m.jd.com
```

**方法二：查看详细说明**

详细的安装和配置说明请查看：[README_QX.md](README_QX.md)

### Stash

在 Stash 中添加覆写和 BoxJS 订阅：

| 类型 | 链接 |
| :--- | :--- |
| **覆写地址** | `https://raw.githubusercontent.com/5jwoj/BeRich/main/JDCK/JD_Cookie_Sync_Stash.stoverride` |
| **BoxJS订阅** | `https://raw.githubusercontent.com/5jwoj/BeRich/main/boxjs/BeRich.boxjs.json` |

**详细说明**

详细的安装和配置说明请查看：[README_Stash.md](README_Stash.md)

## ⚙️ 配置指南

### 获取 Client ID 和 Secret

1. 登录青龙面板
2. 进入 **系统设置** → **应用设置**
3. 点击 **新建应用**
4. 权限选择 **环境变量**（或所有权限）
5. 复制生成的 Client ID 和 Client Secret

### Loon 配置方法

**推荐使用 BoxJS**，订阅 `https://raw.githubusercontent.com/5jwoj/BeRich/main/boxjs/BeRich_Loon.boxjs.json`，在「京东Cookie同步 (Loon)」中填写青龙参数；亦可编辑 `JD_Cookie_Sync_Loon.js` 中的 `MANUAL_CONFIG`：

| 参数 | 说明 | 示例 |
| :--- | :--- | :--- |
| **url** | 青龙面板地址 (带端口) | `http://192.168.1.1:5700` |
| **id** | 青龙面板 API Client ID | `xYzAbCdE...` |
| **secret** | 青龙面板 API Client Secret | `123456...` |

## 📖 使用指南

1. **启动插件**: 确保 Loon/Surge 处于开启状态
2. **触发捕获**: 打开「京东」App 或微信「京东购物」小程序
3. **浏览页面**: 随便浏览商品或个人中心
4. **查看通知**: 首次捕获或 Cookie 更新时会收到通知
5. **核对结果**: 登录青龙面板，确认 `JD_COOKIE` 已成功创建或更新

## 🔍 故障排查

### 没有收到通知

1. **检查 MITM**: 确保 Loon 的 MITM 功能已开启并信任证书
2. **查看日志**: 在 Loon 中查看日志，搜索 `[jd_cookie_sync]`
3. **启用调试**: 在脚本中设置 `debug: true`，查看详细日志
4. **检查域名**: 确认访问的是京东相关域名

### 提示"配置未生效"

1. 检查 `MANUAL_CONFIG` 是否正确填写
2. 确认三个参数（url, id, secret）都不为空
3. URL 格式正确，包含 `http://` 或 `https://`

### 提示"无法获取青龙 Token"

1. 检查青龙面板地址是否正确（包括端口号）
2. 检查 Client ID 和 Secret 是否正确
3. 确认青龙面板网络可访问（可在浏览器中测试）
4. 检查青龙面板应用权限是否包含"环境变量"

### Cookie 同步失败

1. 查看 Loon 日志中的详细错误信息
2. 确认青龙面板应用权限正确
3. 尝试在青龙面板手动创建 `JD_COOKIE` 变量测试

## ⚠️ 注意事项

- 请确保青龙面板的外网访问权限或在同一内网环境
- 本插件需要 MITM 功能支持，请确保已正确配置证书
- 配置信息包含敏感数据，请妥善保管，不要分享给他人
- 如遇问题，可开启调试模式查看详细日志

## 📝 更新日志

### v2.1.0 (2026-01-29)
- ✅ 优化通知逻辑，首次捕获和同步成功时发送通知
- ✅ 扩展域名匹配，支持更多京东域名
- ✅ 添加调试模式，方便排查问题
- ✅ 改进日志输出，更详细的运行信息
- ✅ 简化配置方式，统一使用 MANUAL_CONFIG
