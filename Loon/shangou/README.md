# 淘宝闪购 · 自动取 CK — Loon 插件

在 Loon（3.5.1+）中自动抓取淘宝闪购 / 饿了么「幸运星」页面的登录态（`SID`、`cookie2`、`unb`、`x-umt` 等），自动同步到青龙面板环境变量或 Webhook。

> 本插件改写自 **yang7758258** 的 Quantumult X 脚本与配置，核心抓取与同步逻辑沿用原作者 `shangou_qx_ck.js`，并针对 Loon 3.5.1+ 做了 `$argument` JSON 解析、多域 MITM 累积、QUIC 回落规则与状态检查脚本适配，特此致谢。

---

## 原作者信息

| 项目 | 内容 |
| --- | --- |
| 原作者 | **yang7758258** |
| 原仓库 | <https://github.com/yang7758258/ohhh_QL-Script> |
| 原说明 | [README-淘宝闪购QX取CK.md](https://github.com/yang7758258/ohhh_QL-Script/blob/main/README-%E6%B7%98%E5%AE%9D%E9%97%AA%E8%B4%ADQX%E5%8F%96CK.md) |
| 原脚本 | [shangou_qx_ck.js](https://raw.githubusercontent.com/yang7758258/ohhh_QL-Script/main/shangou_qx_ck.js) |

---

## 安装使用

### 1. 安装插件

在 Loon 中「配置」→「插件」→ 点击右上角「`+`」，粘贴以下地址：

```text
https://raw.githubusercontent.com/5jwoj/BeRich/main/Loon/shangou/shangou_ck.plugin
```

### 2. 填写青龙参数（免 BoxJs）

点击已安装的插件，在参数面板中填写：

- **青龙地址**：如 `http://192.168.1.2:5700`（不要带结尾斜杠）
- **青龙 Client ID** / **青龙 Client Secret**：在青龙面板 → 应用设置 → 新建应用（权限只勾「环境变量」）
- 其余参数保持默认即可（默认变量名 `SHANGOU_CK`，多账号按 `unb` 合并）

### 3. 触发抓取与排错

1. 确认 Loon 的 **MitM** 已开启且证书已在 iOS **设置 → 通用 → 关于本机 → 证书信任设置** 中信任。
2. **完全划掉后台重开** 淘宝 App → 淘宝闪购 → 幸运星页（或淘宝闪购/饿了么 App 活动页），多点几个页面停留 2–3 秒。
3. 收到「闪购取CK · 已同步」通知即成功；也可在插件详情页点击 **「淘宝闪购 CK 状态」** 查看是否命中请求、已收域名和缺失字段。

---

## 文件说明

- `shangou_ck.plugin`：Loon 3.5.1+ 插件配置（含 QUIC 回落规则、多域 MITM、状态检查动作）
- `shangou_ck.js`：基于原 `shangou_qx_ck.js` 的 Loon 适配版（修复 JSON 字符串 `$argument` 解析并增加脚本日志）
- `shangou_ck_status.js`：手动查看当前抓取与累积状态的 Generic 脚本

---

## 许可

MIT
