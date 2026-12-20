# 快手极速版 Cookie 抓取（ks_ck）— Loon 插件

打开快手极速版进入「去赚钱 / 任务中心」等 H5 页面时，Loon 自动从请求头提取完整 Cookie（含 `egid` 与 `kuaishou.api_st`），保存为 Loon 变量 `ks_ck`，可点通知复制，或可选自动写入青龙面板。

- **只读请求头**，不改包、不注入、不调用业务接口
- 变量口径依据 [yang7758258/ohhh_QL-Script](https://github.com/yang7758258/ohhh_QL-Script) 快手极速版文档整理：`ks_ck` 为 App 包 Cookie，必须同时具备 `kuaishou.api_st`、`egid`、`did`、`ud|userId`；网页版 Cookie 会被拒收
- 最低版本：**Loon 3.5.1(983)**（使用新版 Script 语法与 `[Argument]` 参数）

---

## 📥 安装

### 方式一：Loon 内粘贴 Raw 链接

Loon →「配置」→「插件」→ 右上角 `+` → 粘贴：

```text
https://raw.githubusercontent.com/5jwoj/BeRich/main/Loon/kuaishou/ks_ck_grab.plugin
```

### 方式二：一键导入

在 Safari 中打开：

```text
https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2F5jwoj%2FBeRich%2Fmain%2FLoon%2Fkuaishou%2Fks_ck_grab.plugin
```

安装后请确认：**插件已启用**、**MITM 已开启**、**CA 证书已安装并在系统「证书信任设置」中信任**。

---

## 🍪 使用与验收

1. 打开快手极速版 App，确认已登录。
2. 进入「去赚钱 / 任务中心」或任意会加载 `nebula.kuaishou.com` 的页面（只停在首页视频流可能不触发）。
3. 稍等片刻应弹通知：**「快手极速版 Cookie 已抓取」**，副标题形如 `ud_123… · 含 egid · 21 字段`。
   - 点通知 → 完整 Cookie 复制到剪贴板 → 粘贴到青龙环境变量 `ks_ck`（变量名固定 `ks_ck`，值就是整串，不需要额外加 `备注#`；多账号用换行，或直接由插件自动写入）。
   - 配了青龙三项参数 → 会再弹一条「快手 Cookie → 青龙 · 已更新/新建/已是最新」。
4. 在 Loon 里手动运行一次 generic 动作「**快手 Cookie 状态**」可随时查看摘要并重新复制 Cookie。
5. 回到青龙手动执行一次 `task ks_nebula_daily.js`，日志出现金币/签到信息即闭环。

---

## ⚙️ 插件参数

Loon → 配置 → 插件 →「快手极速版 Cookie 抓取」→ 参数：

| 参数 | 默认 | 说明 |
| :--- | :--- | :--- |
| 启用抓取 `enable` | 开 | 总开关 |
| 抓取成功通知 `notify` | 开 | 仅在新 Cookie / 字段更全时提醒 |
| 点通知复制 ks_ck `copyOnTap` | 开 | 点击通知把完整 Cookie 写入剪贴板 |
| 青龙地址 `qlUrl` | 空 | 如 `http://192.168.1.10:5700`；留空 = 只存本机 |
| 青龙用户名 `qlUser` | 空 | 用于登录取 token |
| 青龙密码 `qlPass` | 空 | 明文保存在本机 Loon 插件参数中 |

三项青龙参数都填了才会自动写入；留空时只用「点通知复制」手动粘贴。

---

## 💾 Loon 持久化变量（脚本写入）

| key | 内容 |
| :--- | :--- |
| `ks_ck` | 完整 Cookie（直接作为青龙 `ks_ck` 的值） |
| `ks_ck_meta` | JSON 元信息（`ud/egid/did/kpn/isApp/fieldCount/fields/apiLen/len/host/capturedAt/ts`，不含令牌明文） |
| `ks_ud` / `ks_ua` / `ks_referer` / `ks_ck_time` | 账号、UA、Referer、抓取时间戳 |

---

## 🔄 行为规则（什么时候写、什么时候不写）

| 状态 | 条件 | 结果 |
| :--- | :--- | :--- |
| new | 之前没有合格 Cookie | 保存 + 通知 |
| relogin | `kuaishou.api_st` 变了 | 覆盖 + 通知「已更新（重新登录）」 |
| refreshed | 令牌相同但 `egid/did` 变了 | 覆盖 + 通知「已刷新」 |
| enriched | 令牌相同、字段更全 | 覆盖 + 通知「字段更全了」 |
| ignored | 重复请求或字段更少 | 静默跳过 |

**只收 App 包**：必须同时有 `kuaishou.api_st` + `egid` + `did` + `ud|userId`。网页版 Cookie（`kuaishou.web.api_st`、`kpn=KUAISHOU_VISION`、无 `egid`）一律拒收，不会覆盖已有 App Cookie。

**青龙合并**：按账号 `ud/userId` 匹配已有行 → 同账号原位替换（保留 `备注#` 前缀，重新登录换了令牌也能覆盖旧行）；新账号追加一行；已是同一份不写；15 秒内并发请求只推一次；失败会通知并允许下次重试。

---

## ❓ 抓不到？按顺序排查

1. Loon：MITM 是否开启、CA 证书是否已安装并在系统「证书信任设置」里信任。
2. 插件是否启用、`enable` 是否打开、Loon 运行模式是否为规则/全局代理（不能是全局直连）。
3. 是否真的进了「去赚钱 / 任务中心」这类 H5 页（`nebula.kuaishou.com`）。
4. Loon 日志里看 `[ks_ck]`：
   - `跳过 ... 非 App 包` → 抓到的是网页版 Cookie（缺 `egid`），不是 App 内 H5 包，换页面再试。
   - 完全没有 `[ks_ck]` 日志 → 流量没经 Loon 或 MITM 未生效；检查其他 VPN/代理冲突。
5. 临时把插件的 `[Mitm] hostname` 收窄为 `nebula.kuaishou.com, ppg.viviv.com` 再试。
6. 仍不行：确认 Loon 版本 ≥ 3.5.1(983)。

---

## 📂 文件说明

- `ks_ck_grab.plugin`：Loon 插件（6 个参数 + request 规则 + generic 状态动作 + MITM 域名）
- `ks_ck_grab.js`：抓取脚本（http-request，只读请求头）
- `ks_ck_status.js`：状态脚本（generic，手动运行：查看摘要 + 点通知复制 `ks_ck`）
- `README.md`：本说明文档

---

## ⚠️ 注意

- `ks_ck` 等同登录态：不要发群、不要提交到仓库、不要截含通知/日志的图。
- 自动化可能违反平台《用户协议》，仅用于自己有权操作的账号，风险自负。
- `kuaishou.api_st` 不续期，过期后重新打开 App 进一次任务中心即可自动刷新；插件会识别为「重新登录」并更新青龙。
- 本插件只负责「采集变量 + 可选推青龙」，不替代青龙里的业务脚本（主站金币、抓鸭子等仍由 [ohhh_QL-Script](https://github.com/yang7758258/ohhh_QL-Script) 原脚本执行）。
