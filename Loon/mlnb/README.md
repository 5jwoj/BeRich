# 茉莉奶白（自动获取 CK 与签到）— Loon 插件

茉莉奶白微信小程序每日自动签到，支持天数阶梯奖励核对、按月自动获取活动 ID、自动捕获与刷新登录态。

> 本插件由 **5jwoj** 从 **TG@ZenMoFiShi** 的 Quantumult X 脚本改写为最新版 Loon（3.5.1(983)+）插件，**原作者为 TG@ZenMoFiShi**，特此致谢。

## 原作者信息

| 项目 | 内容 |
| --- | --- |
| 原作者 | **TG@ZenMoFiShi** |
| 原仓库 | <https://github.com/ZenmoFeiShi/Qx> |
| 原脚本 | [mlnb.js](https://raw.githubusercontent.com/ZenmoFeiShi/Qx/refs/heads/main/mlnb.js)（v1.0.0） |

## 安装地址

在 Loon 中「配置」→「插件」→「+」，粘贴以下链接：

```text
https://raw.githubusercontent.com/5jwoj/BeRich/main/Loon/mlnb/mlnb.plugin
```

> 要求 Loon 版本 `>= 3.5.1(983)`，并开启 MITM 及信任证书（包含主机名 `webapi.qmai.cn`）。

## 使用说明

1. 安装插件后保持「自动抓取 CK」开启。
2. 打开微信 **茉莉奶白** 小程序一次，收到「CK 已自动获取」通知即可。
3. 默认每日 `08:25`、`12:25`、`20:25` 自动签到与校验 CK，也可在插件页点击「立即执行茉莉奶白签到」手动测试。
