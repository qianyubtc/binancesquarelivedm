# 币安广场直播弹幕助手 · 客户端公开审计源码

> **作者**：芊羽Wing · [bnb.fm](https://bnb.fm) · [qianyuwing.com](https://qianyuwing.com)  
> **官方下载页**：[https://bnb.fm/dm](https://bnb.fm/dm)（独立纯净版） · [https://bnb.fm/tools/danmu](https://bnb.fm/tools/danmu)（币安宝典内置版）  
> **配套直播抽奖工具**：[https://bnb.fm/cj](https://bnb.fm/cj)（[核心审计源码](https://github.com/qianyubtc/binancesquarelivedraw)）

---

## 为什么公开本仓库？（非全量开源说明）

在加密货币与直播工具领域，主播最担心的永远是桌面软件是否安全——会不会暗中读取浏览器 Cookie、窃取币安账号信息、夹带木马或恶意更新。

**本仓库的公开目的，是为了证明「币安广场直播弹幕助手」桌面客户端完全干净、透明、可审计：**

- **本仓库公开的内容**：桌面端（Electron）**完整前端与主进程客户端源码**（`client/` 目录），覆盖窗口安全隔离、IPC 桥接、云端只读接口通信、悬浮窗渲染以及云端更新 SHA-256 校验逻辑。
- **本仓库不包含的内容**：服务端直播雷达巡检系统、弹幕聚合转发后端、部署配置与构建签名证书。因此本仓库属于 **Source-Available（源码可见，仅限安全审计）**，并非可随意二次打包商用的自由开源项目。详见 [LICENSE](./LICENSE)。

---

## 核心安全特性（可逐行核验）

1. **绝不触碰任何币安敏感信息**：无需登录币安账号，不收集密码、验证码、Cookie、API Key 或助记词。
2. **Electron 强沙箱隔离**：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`useSessionCookies: false`。
3. **只读公开数据流**：客户端仅请求 `https://bnb.fm/api/danmaku/*` 公开只读接口获取直播间公开弹幕与打赏提醒。
4. **安全云端更新**：更新包仅允许从 `https://bnb.fm/dl/danmu/*` 下载，安装前强制校验 SHA-256 哈希，防劫持篡改。

更详细的安全核验清单与 `v4.1.0` 官方安装包 SHA-256 校验值，请查看 [SECURITY.md](./SECURITY.md)。

---

## 目录结构导览

```text
client/
├── main.js                 # Electron 主进程（安全窗口配置、IPC 路由、更新调度）
├── preload-control.js      # 控制台最小权限 Preload 桥接
├── preload-overlay.js      # 悬浮弹幕窗最小权限 Preload 桥接
├── api-client.js           # 云端只读接口客户端（域名白名单、无 Cookie、限流与超时保护）
├── direct-transport.js     # 兼容直连传输层（零会话凭据）
├── cloud-feed.js           # 直播间实时弹幕与打赏增量轮询状态机
├── updater.js              # 云端版本检测、同源下载与 SHA-256 完整性验签
├── window-origin.js        # 窗口来源与外链白名单校验
├── core.js                 # 弹幕去重、游标校验与数据规范化核心
├── avatar-cache.js         # 主播/观众头像安全代理缓存
├── overlay-geometry.js     # 悬浮窗多屏边界与坐标吸附计算
├── overlay-interaction.js  # 鼠标锁定穿透与拖动手柄交互
├── diagnostics.js          # 本地脱敏运行诊断（绝不记录敏感信息）
├── control.html / .js      # 控制台界面与交互逻辑
├── overlay.html / .js      # 置顶半透明悬浮弹幕层
├── ui.css                  # 界面样式
└── package.json            # 客户端依赖清单（已脱敏）
```

---

## 版权与使用声明

Copyright © 2026 **芊羽Wing**（[https://bnb.fm](https://bnb.fm) · [https://qianyuwing.com](https://qianyuwing.com)）. All Rights Reserved.

本仓库代码**仅限个人阅读与安全审计**，未经作者书面授权，禁止复制、修改、重新打包、二次分发或用于任何商业及竞品用途。完整条款见 [LICENSE](./LICENSE)。
