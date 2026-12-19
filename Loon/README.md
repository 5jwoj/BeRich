# 拼多多打卡（自动获取 CK）— Loon 插件

自动抓取拼多多登录凭证（`PDDAccessToken`），每日定时完成拼多多百亿补贴会员页签到打卡，并通过 Loon 通知推送结果。

> 本插件由 **5jwoj** 从 **TG@ZenMoFiShi** 的 Quantumult X 脚本改写为 Loon 版本，**原作者为 TG@ZenMoFiShi**，特此致谢。

---

## 🙏 原作者信息

| 项目 | 内容 |
| --- | --- |
| 原作者 | **TG@ZenMoFiShi** |
| 原仓库 | <https://github.com/ZenmoFeiShi/Qx> |
| 原脚本 | [pdddk.js](https://raw.githubusercontent.com/ZenmoFeiShi/Qx/refs/heads/main/pdddk.js)（v1.0.0） |

**感谢原作者 TG@ZenMoFiShi 的无私分享与持续维护！** 本仓库仅做 Loon 运行环境适配（`$persistentStore` / `$httpClient` / `$notification`），核心逻辑、接口调用与提示文案均沿用原脚本。

---

## 📌 功能特性

- 🍪 **自动获取 CK**：打开拼多多百亿补贴会员页（打卡页）即可自动捕获 `PDDAccessToken`、`pdd_user_id`、`anti-token`、UA、Referer 等凭证
- ⏰ **每日自动打卡**：默认每天 08:18 自动检查并签到
- 🎁 **抽奖日保护**：遇到打卡抽奖日自动跳过，不误触抽奖
- 📊 **结果通知**：签到成功、已打卡、CK 失效、风控拦截等情况均会推送通知
- 🔄 **凭证自动更新**：重新打开 App 或会员页即可自动刷新 CK

---

## 📥 安装使用

### 1. 安装插件

在 Loon 中「配置」->「插件」-> 点击右上角「+」，粘贴以下地址：

```text
https://raw.githubusercontent.com/5jwoj/BeRich/main/Loon/pdd_daka.plugin
```

> **注意**：使用前请确保在 Loon 中启用了 **MITM** 并已正确安装、信任证书。插件已包含主机名：
> `m.pinduoduo.net`、`api.pinduoduo.com`、`mobile.yangkeduo.com`

### 2. 获取登录凭证（首次使用必做）

1. 保持 Loon 运行并开启 MITM
2. 打开拼多多 App → 进入 **百亿补贴 → 会员页（打卡页）**
3. 收到「CK 获取成功」通知即表示凭证已保存
4. 之后每天 08:18 会自动打卡（也可在插件中手动运行一次测试）

### 3. 修改打卡时间（可选）

编辑插件中的 cron 行，例如改为每天 07:30：

```text
cron "30 7 * * *" script-path=..., timeout=120, tag=拼多多打卡, enable=true
```

---

## 📂 文件说明

- `pdd_daka.js`：Loon 版核心脚本（抓取 CK + 定时打卡）
- `pdd_daka.plugin`：Loon 插件配置文件
- `README.md`：本说明文档

---

## ❓ 常见问题

- **收不到通知 / 提示「未获取到 CK」**：请确认 MITM 已开启、证书已信任，并重新打开拼多多百亿补贴会员页一次。
- **提示「CK 已失效」**：CK 会过期，重新打开拼多多 App 或会员打卡页即可自动捕获新的 CK。
- **提示「打卡被风控」**：拼多多风控导致，脚本不会强行重试，请稍后手动打开 App 打卡。
- **「今日为打卡抽奖日」**：脚本已自动跳过，不会自动抽奖。

---

## 📄 致谢与许可

- 原脚本版权归原作者 **TG@ZenMoFiShi** 所有，感谢其分享。
- 本仓库采用 MIT 许可证。
