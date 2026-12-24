# 美的服务签到（自动获取与刷新 CK）— Loon 插件

自动抓取并刷新美的服务微信小程序登录凭证（`ucAccessToken` / `refreshToken`），每日定时自动签到并推送积分与签到结果。

> 本插件由 **5jwoj** 从 **TG@ZenMoFiShi** 的 Quantumult X 脚本改写为最新版 Loon（3.5.1(983)+）插件，**原作者为 TG@ZenMoFiShi**，特此致谢。

## 原作者信息

| 项目 | 内容 |
| --- | --- |
| 原作者 | **TG@ZenMoFiShi** |
| 原仓库 | <https://github.com/ZenmoFeiShi/Qx> |
| 原脚本 | [midea.js](https://raw.githubusercontent.com/ZenmoFeiShi/Qx/refs/heads/main/midea.js)（v1.0.2） |

## 安装地址

在 Loon 中「配置」→「插件」→「+」，粘贴以下链接：

```text
https://raw.githubusercontent.com/5jwoj/BeRich/main/Loon/midea/midea.plugin
```

> 要求 Loon 版本 `>= 3.5.1(983)`，并开启 MITM 及信任证书（包含主机名 `mcsp.midea.com`、`mcsp-api.midea.com`）。

## 使用说明

1. 安装插件后保持「自动抓取 CK」开启。
2. 打开微信 **美的服务** 小程序完成登录/访问，收到「CK 获取成功」通知即可。
3. 默认每日 `09:10` 自动签到，也可在插件页点击「立即执行美的服务签到」手动测试。
