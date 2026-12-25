# 福田e家每日签到 — Loon 插件

自动抓取「福田e家」App 登录凭证，每日定时完成签到并查询最新积分，通过 Loon 系统通知推送结果。

## 功能特性

- **自动获取凭证**：开启「获取凭证」后打开福田e家 App 即可自动保存 Token、加密 `memberId` 与客户端时间偏移量
- **每日自动签到**：默认每天 `08:10` 自动检查签到状态并执行每日签到（支持自定义 Cron）
- **防重复签到**：签到前自动查询当日签到状态，已签到时直接汇报当前总积分
- **手动立即执行**：支持在插件页面一键手动触发签到/查询积分

## 安装与使用

### 1. 安装插件

在 Loon 中进入「配置」→「插件」→ 点击右上角「+」，粘贴以下链接：

```text
https://raw.githubusercontent.com/5jwoj/BeRich/main/Loon/foton/foton_ehome_checkin.plugin
```

> 使用前请确保已在 Loon 中开启 **MITM** 并安装、信任 CA 证书。插件已包含主机名 `czyl.foton.com.cn`。

### 2. 首次获取凭证

1. 在该插件参数页打开 **「获取凭证」** 开关
2. 打开一次「福田e家」App，收到 **「凭证获取成功」** 系统通知
3. 关闭 **「获取凭证」** 开关即可（JWT 凭证有效期约 30 天，过期后重新开启刷新一次即可）

## 文件说明

- `foton_ehome_checkin.plugin`：Loon 插件配置
- `foton_ehome_checkin.js`：Loon 凭证抓取与定时签到脚本
- `README.md`：使用说明
