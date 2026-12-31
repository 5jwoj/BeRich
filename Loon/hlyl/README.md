# 活力伊利签到 — Loon 插件

改写自 **TG@ZenMoFiShi** 的 Quantumult X 脚本，适配 Loon 3.5.1+ 新版插件语法，支持自动抓取微信「伊利之家」小程序登录态、每日定时签到并汇总积分与成长值。

## 功能特性

- **自动抓取与刷新 CK**：开启「自动抓取 CK」后打开微信「伊利之家」小程序首页一次即可自动捕获 `access-token`（已内置屏蔽 QUIC 规则确保 MITM 命中）
- **每日定时签到**：默认每天 `08:23` 自动执行签到，按北京时间复查签到记录
- **完整奖励播报**：推送日签奖励、连签奖励、连续签到天数、本月已签天数、当前总积分与等级成长值
- **一键手动执行**：插件页支持手动点击「立即执行活力伊利签到」

## 安装方式

在 Loon 中进入「配置」→「插件」→ 点击右上角「+」，粘贴以下链接：

```text
https://raw.githubusercontent.com/5jwoj/BeRich/main/Loon/hlyl/hlyl.plugin
```

> 使用前请确保已在 Loon 中开启 **MITM** 并安装信任 CA 证书。插件已自动包含主机名 `msmarket.msx.digitalyili.com`。
