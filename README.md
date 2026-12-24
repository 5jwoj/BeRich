# BeRich 🚀

![Visitor Count](https://visitor-badge.laobi.icu/badge?page_id=5jwoj.BeRich)

个人自动化脚本合集，旨在让生活更智能、更高效。包含针对 Surge 和 Loon 的多项优质脚本。

---

## 📂 项目列表

| 项目 | 描述 | 支持平台 |
| :--- | :--- | :--- |
| [**weibo (微博)**](./weibo) | 微博每日自动签到，支持多账号。 | Surge, Loon |
| [**JDCK (京东)**](./JDCK) | 自动化。自动捕获京东 Cookie 并同步至青龙面板。 | Surge, Loon |
| [**NFSQ (农夫山泉)**](./NFSQ) | 农夫山泉小程序自动任务与抽奏。 | Surge, Loon |
| [**zeeho (极核)**](./zeeho) | 极核 ZEEHO App CK 自动抓取，同步至青龙面板，配合签到脚本全自动签到。 | Loon |
| [**V2EX**](./V2EX) | V2EX 每日签到，自动领取登录奖励。 | 青龙面板 |
| [**Ninebot (九号出行)**](./Ninebot) | 九号出行自动签到，支持自动领取任务奖励。 | 青龙面板 |
| [**xyy (小阅阅)**](./xyy) | 微信小阅阅全自动阅读与金币结算。 | Quantumult X |
| [**tyqh (统一茄皇)**](./tyqh) | 统一茄皇的家五期，自动做任务、浇水与偷能量。 | Quantumult X |
| [**kuaishou (快手看广告)**](./kuaishou) | 快手/快手极速版看广告宝箱刷金币。 | Quantumult X |
| [**pdd (拼多多果园)**](./pdd_orchard.js) | 拼多多果园自动抓取 Cookie，自动签到、浇水领水滴与偷好友水滴。 | Quantumult X |
| [**Loon (拼多多打卡)**](./Loon) | 拼多多百亿补贴会员页自动获取 CK，每日定时自动签到打卡并推送结果。 | Loon |
| [**Loon/kuaishou (快手极速版)**](./Loon/kuaishou) | 打开快手极速版「去赚钱 / 任务中心」自动提取完整 Cookie（`ks_ck`，含 `egid`），点通知复制或自动写入青龙面板。 | Loon |
| [**Loon/shangou (淘宝闪购取CK)**](./Loon/shangou) | 打开淘宝闪购 / 饿了么活动页自动提取完整登录态（`SID/cookie2/unb` + `x-umt` 真机令牌），按账号合并写入青龙 `SHANGOU_CK` 或推送 Webhook。 | Loon |
| [**paperclip (WPS/QQ音乐/小米商城)**](./paperclip) | 适配并封装 Paperclip 系列脚本为 Loon 插件（WPS、QQ音乐、小米商城米金与抽奖）。 | Loon |

---

## 📦 安装方式

### BoxJS 订阅（按客户端选择）

为避免不同客户端配置冲突，请根据您的客户端选择对应的 BoxJS 订阅链接：

- **Quantumult X 订阅**: `https://raw.githubusercontent.com/5jwoj/BeRich/main/boxjs/BeRich.boxjs.json`
- **Loon 专用订阅**: `https://raw.githubusercontent.com/5jwoj/BeRich/main/boxjs/BeRich_Loon.boxjs.json`
- **Surge 专用订阅**: `https://raw.githubusercontent.com/5jwoj/BeRich/main/boxjs/BeRich_Surge.boxjs.json`

详细说明请查看：[boxjs/README.md](./boxjs/README.md)

### Surge 用户

请使用模块（`.sgmodule`）方式安装，详见各项目目录下的 `README.md` 或 `README_Surge.md` 文件。

### Loon 用户

请使用插件（`.plugin`）方式安装，详见各项目目录下的 `README_Loon.md` 文件。

---

## 🛠️ 通用使用指南

### 环境准备

- **Surge**: 安装并激活 Surge，使用模块（`.sgmodule`）方式安装脚本
- **Loon**: 安装并激活 Loon，插件文件（`.plugin`）放在 `Plugins` 目录，脚本文件（`.js`）放在 `scripts` 目录
- **Quantumult X**: 安装并激活 Quantumult X，可使用 BoxJS 订阅或手动配置

### 证书配置

所有平台都必须开启 **MITM** 功能并正确安装/信任证书，否则无法捕获 Cookie 或 Token。

### 安装方式

- **Surge**: 优先使用模块（`.sgmodule`）进行一键安装
- **Loon**: 使用插件（`.plugin`）进行安装，注意插件和脚本不需要放在同一文件夹
- **Quantumult X**: 使用 BoxJS 订阅或手动添加重写规则和定时任务

## 📄 免责声明

1.  本仓库提供的所有脚本仅供学习与编程研究，严禁用于任何商业用途。
2.  用户在下载、使用该脚本时需自行承担风险，作者不保证脚本的持久性与准确性。
3.  如有侵权，请联系作者进行删除。

---

> [!NOTE]
> 如果觉得好用，欢迎点个 **Star** ⭐ 支持一下！
