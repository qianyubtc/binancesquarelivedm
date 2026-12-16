# 安全边界与审计指南 (Security & Audit Guide)

> 作者：**芊羽Wing** · [bnb.fm](https://bnb.fm) · [qianyuwing.com](https://qianyuwing.com)

本文件列出「币安广场直播弹幕助手」桌面客户端的核心安全设计与逐项核验入口，方便社区用户与安全审查人员在 3 分钟内完成审查。

## 一、零敏感信息承诺（永不触碰）

- 绝不请求、读取或上传币安账号密码、短信/邮箱验证码、登录 Cookie、API Key 或钱包助记词；
- 不注入任何外部浏览器进程，不读取系统浏览器 Cookie 数据库或本地钱包文件；
- 所有网络请求均设置 `useSessionCookies: false`（见 `client/api-client.js`），不携带会话 Cookie。

## 二、客户端安全架构核验点

| 核验项 | 源码位置 | 预期实现 |
|---|---|---|
| Electron 进程与沙箱隔离 | `client/main.js` | `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true` |
| Preload 最小权限桥接 | `client/preload-control.js`、`client/preload-overlay.js` | 仅通过 `contextBridge.exposeInMainWorld` 暴露固定白名单 IPC 方法，不暴露 `ipcRenderer` 或 Node API |
| 唯一只读云端接口域名 | `client/api-client.js` | 固定连接 `https://bnb.fm/api/danmaku/`，严格校验 HTTPS 协议与响应体大小上限 |
| 导航与弹窗拦截 | `client/main.js`、`client/window-origin.js` | 禁止窗口跳转到外部页面，外部链接仅允许白名单域名通过系统默认浏览器打开 |
| 云端更新安全验签 | `client/updater.js` | 安装包下载严格限定 `https://bnb.fm/dl/danmu/` 同源路径，下载完成后强制校对 **SHA-256**，不匹配立即删除并拒绝启动 |
| 头像与内容渲染防 XSS | `client/control.js`、`client/overlay.js`、`client/avatar-cache.js` | 弹幕文本纯文本节点渲染，头像经只读代理加载并校验 MIME |

## 三、官方安装包 SHA-256 核验（v4.1.0 · 2026-12-16）

请务必仅从官方发布页下载：[https://bnb.fm/dm](https://bnb.fm/dm) 或 [https://bnb.fm/tools/danmu](https://bnb.fm/tools/danmu)。

| 平台 | 文件名 | 大小 | SHA-256 |
|---|---|---|---|
| Windows (x64) | `BinanceLiveDanmu-Setup-4.1.0.exe` | 116.7 MB | `62ef0138225037bb5c18323ee7db7d4e101da197f3e90eb7280eaf4b4b245a0b` |
| macOS (Universal · 已公证) | `BinanceLiveDanmu-4.1.0-universal-signed.dmg` | 216.4 MB | `10c8d008cb1e77c7b03329d0d98e0feef822bf8bf0e646eb7fe8974cb2887f86` |

## 四、漏洞反馈

如在审计过程中发现任何安全隐患，请通过 [https://bnb.fm](https://bnb.fm) 或 [https://qianyuwing.com](https://qianyuwing.com) 联系作者 **芊羽Wing**。
