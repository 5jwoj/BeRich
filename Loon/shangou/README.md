# 淘宝闪购 · 自动取CK（Loon 插件）

打开**淘宝 App → 淘宝闪购（幸运星 / 免单）活动页**时，Loon 自动从 `waimai-guide.ele.me` 的 H5 请求中提取完整登录态并同步到青龙面板（或 Webhook）：

- 请求头 Cookie：`SID` / `cookie2` / `unb`（账号身份）
- 请求头真机令牌：`x-umt` / `x-utdid` / `x-ele-ua`（青龙脚本领奖的硬门槛）
- 响应头 Set-Cookie：`_m_h5_tk` / `tfstk` 等（会话续期与附属字段）

写入青龙环境变量 **`SHANGOU_CK`**，格式与青龙签到脚本一致：

```text
闪购12***90#完整Cookie#x-umt#x-utdid#x-ele-ua
```

> 改写自 **yang7758258（Mist）** 的 Quantumult X 脚本 [ohhh_QL-Script / shangou_qx_ck.js](https://github.com/yang7758258/ohhh_QL-Script/blob/main/shangou_qx_ck.js)，仅做 Loon 运行时适配（`$persistentStore` / `$httpClient` / `$notification` / `$request` / `$response` / `$argument`），核心逻辑、字段与安全策略沿用原脚本。原脚本设计参考 Ferry（<https://github.com/lonelyman0108/ferry>）。感谢原作者！

- **只读头部**，永远 `$done({})` 原样放行，不改包、不注入、不发业务请求
- 最低版本：**Loon 3.5.1(983)**（使用新版 Script 语法与 `[Argument]` 参数）

---

## 📥 安装

### 方式一：Loon 内粘贴 Raw 链接

Loon →「配置」→「插件」→ 右上角 `+` → 粘贴：

```text
https://raw.githubusercontent.com/5jwoj/BeRich/main/Loon/shangou/shangou_ck.plugin
```

### 方式二：一键导入

在 Safari 中打开：

```text
https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2F5jwoj%2FBeRich%2Fmain%2FLoon%2Fshangou%2Fshangou_ck.plugin
```

安装后请确认：**Loon ≥ 3.5.1(983)**、**插件已启用**、**MITM 已开启**、**CA 证书已安装并在系统「证书信任设置」中信任**（MITM 域名：`waimai-guide.ele.me`，启用插件后会自动并入 Loon 的 MITM 主机名）。

插件详情页除抓取规则外，还有一个手动动作 **「检查抓取状态」**：点运行会弹通知，告诉你最近一次命中时间 / Cookie 长度 / 缺什么 / 配置是否齐全，用于 30 秒定位问题。

---

## ⚙️ 配置（两种方式，二选一即可）

### 方式 A：Loon 插件参数（最简，推荐）

Loon →「配置」→「插件」→「淘宝闪购 · 自动取CK」→ 参数：

| 参数 | 默认 | 说明 |
| :--- | :--- | :--- |
| 总开关 `enable` | 开 | 关闭后脚本只放行，不抓取也不推送 |
| 同步方式 `mode` | 留空 | `ql` 写青龙 / `http` 发 Webhook / `both` 两边都发；**留空时填了青龙三项就自动按 `ql`**；也留空则读 BoxJS，都没有时只本机抓取并提示 |
| 青龙面板地址 `qlUrl` | 空 | 如 `http://192.168.1.10:5700`（不要带结尾斜杠） |
| 青龙 Client ID `qlId` | 空 | 青龙「应用设置」新建应用，权限**只勾选「环境变量」** |
| 青龙 Client Secret `qlSecret` | 空 | 同一应用的 Client Secret（明文保存在本机 Loon 插件参数中） |
| Webhook 地址 `hook` | 空 | 同步方式含 `http` 时使用，如 `https://example.com/sgqx` |
| Webhook 令牌 `hookToken` | 空 | 会放进请求头 `X-SGQX-Token`（可留空） |

> 拿到青龙 Client ID / Secret：青龙面板 → 应用设置 → 新建应用（名称随意，如 `SHANGOU`，权限勾「环境变量」，有效期尽量长）。关掉弹窗后看不到 Secret，忘了就删掉重建。

### 方式 B：BoxJS 面板（含高级项）

BoxJS → 订阅 → 添加（你已在用 BeRich Loon 合集则无需重复添加）：

```text
https://raw.githubusercontent.com/5jwoj/BeRich/main/boxjs/BeRich_Loon.boxjs.json
```

然后到 BoxJS 首页 →「**淘宝闪购取CK (Loon)**」填写。比插件参数多出这些高级项：

| BoxJS 设置项（键名） | 默认 | 说明 |
| :--- | :--- | :--- |
| 总开关 `sg_loon_enable` | 开 | 插件开关与 BoxJS 开关同时生效，任一处关闭都停 |
| 同步方式 `sg_loon_mode` | `ql` | `ql` / `http` / `both` |
| 青龙地址 `sg_loon_qlurl` | 空 | 同上 |
| Client ID `sg_loon_qlid` | 空 | 同上 |
| Client Secret `sg_loon_qlsecret` | 空 | 同上 |
| 写入的变量名 `sg_loon_qlname` | `SHANGOU_CK` | 与青龙签到脚本读取的名字一致，一般不用改 |
| 多账号写入方式 `sg_loon_qlmode` | `merge` | `merge` 按 `unb` 合并保留其它账号；`replace` 整条覆盖 |
| Webhook 地址 `sg_loon_hook` | 空 | 同上 |
| Webhook 令牌 `sg_loon_hooktoken` | 空 | 同上 |
| 附属字段最小间隔 `sg_loon_interval` | `180` | 单位秒；`_m_h5_tk` / `tfstk` 轮转时在此窗口内不推 |
| 全量刷新周期 `sg_loon_refreshhours` | `6` | 单位小时；身份没变时，每隔多久推一次完整 Cookie |
| 异常通知 `sg_loon_alert` | 开 | 关掉后：抓取不合格、未配置通道、同步失败都静默 |

**优先级**：插件参数（非空项）> BoxJS > 默认值。两处填的是同一套配置，只用一处即可。

---

## ✅ 使用与验收

1. 打开淘宝 App，确认已登录。
2. 进入 **淘宝闪购 → 幸运星 / 免单** 活动页，停留 2–3 秒（必须在**淘宝 App 内**打开，小程序通道抓到的 Cookie 不完整会被硬拦）。
3. 应弹通知：

   ```text
   闪购取CK
   已同步 12***90（首次抓取）
   青龙 created；字段：SID、cookie2、unb、x-umt
   ```

4. 到青龙面板确认环境变量 `SHANGOU_CK` 已生成/更新；随后正常跑你的闪购签到脚本即可。
5. 若只看到「累积中（xxx 字符）」，说明这次请求只带了部分 Cookie，继续在 App 里多逛一两个页面（活动页、商品页、订单页）即可凑齐后自动推送。

---

## 🔄 行为规则

| 场景 | 行为 |
| :--- | :--- |
| 首次抓到合格 Cookie | 写入青龙 / Webhook + 通知「首次抓取」 |
| 身份变化（`SID` / `cookie2` / `unb` / 真机令牌变了） | 立即推送 + 通知「身份变化」 |
| 仅附属字段轮转（`_m_h5_tk` / `tfstk` 等） | 180 秒内不推；过了 180 秒但不到 6 小时也不推；**每 6 小时**推一次全量 |
| Cookie 与上次完全一致 | 静默跳过（不请求、不通知） |
| 缺 `SID` / `cookie2` / `unb` 或 Cookie < 400 字符 | 本地累积碎片（30 分钟有效），不推送；10 分钟节流提醒「累积中」 |
| 缺 `x-umt` | 仍会推送，但额外提示一次「缺 x-umt，脚本领奖可能被判 RISK_USER」 |
| 未配置同步通道 | 提示「已抓到…还没配置同步通道」，**不记去重**（配好后下一次页面请求立即同步） |
| 推送成功 | 清空本地累积碎片，避免下次换号串 Cookie |

**青龙写入细节**：

- OpenAPI token 缓存 24 小时；凭据错误 / 无权限（401）会清缓存并通知「同步失败」，**不写去重标记**，修好后下次请求自动重试。
- `merge` 模式按 `unb` 匹配已有行：同账号原位替换（保留原备注）、新账号追加；多账号之间用 `&` 分隔（也兼容换行）。
- 变量被禁用（青龙 `status=1`）时自动调用启用接口（原 QX 脚本此处的状态判断写反了，Loon 版已修正）。

---

## 💾 Loon 本地存储（`$persistentStore`）

| key | 内容 |
| :--- | :--- |
| `sgqx.acc.cookie` / `sgqx.acc.meta` | 累积中的 Cookie 碎片与元信息（**含敏感值，仅本机**，30 分钟过期，推送成功即清空） |
| `sgqx.last.<unb>` | 每账号上次回传的指纹（hash / full / 时间，不含 Cookie 原文） |
| `sgqx.ql.token` | 青龙 OpenAPI token 缓存（24 小时） |
| `sgqx.debug` | 最近一次抓取摘要（脱敏，排错用） |
| `sgqx.warn.*` | 通知节流时间戳 |

---

## ❓ 排错

| 现象 | 原因 / 处理 |
| :--- | :--- |
| 一直没通知 | 先做下面「不弹通知的三步定位」；最常见是 MITM 没开/证书没信任，或没真正进入活动页 |
| 「累积中…还缺 cookie2、unb」 | 抓到的是小程序通道或不完整请求，必须用**淘宝 App**打开活动页，并在 App 内多逛一两个页面 |
| 「已抓到…还没配置同步通道」 | 在 Loon 插件参数填青龙三项，或在 BoxJS「淘宝闪购取CK (Loon)」填；配好后重新打开一次活动页 |
| 「同步失败…连接青龙失败」 | 手机访问不到青龙：内网用内网 IP，外网用公网域名/反代 |
| 「青龙 失败：青龙返回 401…」 | Client ID / Secret 错误，或应用没勾「环境变量」权限；重建应用后重填 |
| 「未抓到 x-umt」 | 在 App 活动页重新停留一次；仍缺请检查是否通过 WebView/H5 访问并确认 MITM 正常 |
| 变量没变化 | 去重生效：同 Cookie 不推；换号或等 6 小时全量刷新 |
| 想手动重抓 | 在 Loon 插件里把它停用再启用，或清除 Loon 对应持久化键 `sgqx.last.<unb>` |

### 不弹通知的三步定位

0. **先确认插件已是 1.0.2 且 Loon 没在用缓存脚本**：插件详情页版本应为 `1.0.2`；v1.0.2 把脚本地址改成 `shangou_ck.js?v=102` 以破除 Loon 的远程脚本缓存（旧版缓存会让「检查抓取状态」跑了旧脚本而毫无反应）。若仍显示旧版，请删除插件后重新粘贴安装链接。
1. **运行「检查抓取状态」**：Loon →「配置」→「插件」→「淘宝闪购 · 自动取CK」→ 找到 `检查抓取状态`（generic 动作）点击运行。
   - 弹「**尚无命中记录**」→ 脚本从没被触发，继续第 2、3 步；
   - 弹「**最近命中 X 分钟前**」→ 触发正常，看通知里的 Cookie 长度 / 缺字段 / 配置是否配齐，对照上表处理。
2. **Safari 触发测试**：保持 Loon 开启，用 Safari 打开 `https://waimai-guide.ele.me/h5/`。
   - 应立刻弹 `闪购取CK · 累积中（0 字符）还缺 SID、cookie2、unb` → 说明插件规则 + MITM 正常，问题在淘宝 App 内流量/入口（不是幸运星页、或页面域名变了）；
   - Safari 也没通知 → 检查：Loon 的 MITM 开关是否打开、证书是否在系统里「信任」、插件 MITM 主机名是否含 `waimai-guide.ele.me`、插件是否启用、Loon 是否 ≥ 3.5.1(983)。
3. **看 Loon 日志**：Loon →「日志」，打开活动页后搜 `waimai-guide.ele.me`；同时看「脚本日志」里有没有 `[闪购取CK] 启动 1.0.2-loon`（点状态动作则显示 `启动 1.0.2-loon · 手动状态动作`）。
   - 连「启动」都没有 → 脚本没被下载/执行（远程脚本拉取失败或插件脚本条目无效），检查能否在 Safari 打开 `https://raw.githubusercontent.com/5jwoj/BeRich/main/Loon/shangou/shangou_ck.js?v=102`；
   - 完全没有这条请求 → App 没走这个域名（页面入口不对或请求没经过 Loon）；
   - 有请求但没有「脚本执行」记录 → 规则/MITM 未生效（回到第 2 步）；
   - 有脚本执行但无通知 → 查看是否有脚本下载失败（`raw.githubusercontent.com` 被网络阻断时会出现，可告知我换镜像地址）。

---

## 📂 文件说明

- `shangou_ck.plugin`：Loon 插件（7 个 `[Argument]` 参数 + response 头规则 + `检查抓取状态` 手动动作 + MITM，v1.0.2）
- `shangou_ck.js`：Loon 脚本（抓取 / 累积 / 校验 / 去重 / 青龙 / Webhook）
- `README.md`：本说明
- 本地开发资产（未推送仓库）：`tests/run_tests.js`（Node 模拟 Loon 运行时 32 例）
- BoxJS 面板：见 `boxjs/BeRich_Loon.boxjs.json` 里的「淘宝闪购取CK (Loon)」

---

## ⚠️ 注意

- `SHANGOU_CK` 等同账号登录态：不要发群、不要提交到仓库、不要截含通知的图。
- 抓取失败或未配置时，Cookie 碎片只在本机 Loon 持久化存储中，30 分钟自动过期。
- 自动化可能违反平台《用户协议》，仅用于自己有权操作的账号，风险自负。
