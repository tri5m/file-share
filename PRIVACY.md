# 隐私政策 / Privacy Policy

最后更新日期 / Last Updated: 2026-12-10

FileShare 是一款面向局域网（LAN）的开源文件与文本共享工具。我们高度重视用户隐私，遵循“数据本地化、零遥测”的设计原则。本文档提供中文与英文两个版本，以便用户、应用商店与代码签名审核机构查阅。

FileShare is an open-source local area network (LAN) file and text sharing application. We take user privacy seriously and follow a "local-first, zero-telemetry" design principle. This policy is provided in both Chinese and English for users, app store reviewers, and code signing auditors.

---

## 中文版（Chinese）

### 1. 我们不收集任何个人数据或遥测信息

- **无账号与身份采集**：FileShare 无需注册或登录，不收集姓名、邮箱、手机号、设备唯一标识符或任何个人身份信息。
- **无遥测与行为追踪**：应用内不包含任何第三方统计 SDK、广告 SDK、崩溃上报或使用行为追踪代码。
- **无云端中转**：你共享或上传的所有文件、目录和文本均不会经过开发者或任何第三方云服务器。

### 2. 本地数据处理与存储

FileShare 处理的所有业务数据均仅保存在你的本机设备上：

- **共享文件与共享目录**：管理端添加本机文件或共享目录时，仅在本地登记路径，不向外部服务器上传文件内容。从剪贴板直接粘贴的无路径文件仅缓存在本机应用缓存目录（`FileShare/pasted`）中。
- **客户端上传的文件**：局域网设备通过浏览器上传的文件会直接保存到服务端电脑当前用户的 `Downloads` 目录（或在目录浏览模式下保存到当前所选共享目录），上传过程中的临时分片仅保存在本机应用数据目录的隔离临时文件夹中。
- **本地配置元数据**：共享列表记录（`FileShare/items.json`）及共享目录配置与可选访问密码哈希（`FileShare/directories.json`）仅保存在操作系统当前用户的本地应用数据目录中。你随时可以通过移除条目或删除上述本地目录来彻底清除配置。

### 3. 局域网（LAN）通信说明

- 仅当你主动点击“启动服务 / 启动分享”后，FileShare 才会在本机指定端口（默认 `5421`）启动 HTTP 服务。
- 服务运行期间，同一局域网内的访问设备可浏览你在应用内主动开放的共享列表或共享目录（若设置了目录访问密码，需验证通过后方可访问），并用于在网页标题展示本机主机名及局域网访问地址二维码。
- 点击“停止分享”或退出应用后，局域网 HTTP 服务立即关闭。FileShare 不提供任何公网穿透或自动公网暴露能力。

### 4. 外部互联网请求（仅限版本更新检查）

除局域网内由用户主动发起的共享通信外，FileShare 独立安装包版本**唯一的外部互联网请求**为应用版本更新检查：

- **触发时机**：桌面端启动后在后台执行一次静默版本检查，或当你主动在系统托盘菜单点击“检查更新”时触发。
- **请求内容**：应用通过 HTTPS `GET` 请求获取静态版本清单文件 `latest-{{target}}-{{arch}}.json`，不包含任何用户文件、文本或遥测参数。若检测到新版本，**仅在你弹窗点击确认后**才会下载对应的更新安装包并校验签名。
- **请求目标与第三方服务**：
  - GitHub Releases（`github.com`）—— 受 [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) 约束。
  - GitHub Release 加速镜像（`gh-proxy.org`、`hk.gh-proxy.org`、`cdn.gh-proxy.org`）—— 仅用于提升中国大陆网络环境下获取 GitHub 公开 Release 清单与安装包的可用性。上述服务在标准 HTTPS 连接中可能会记录常规网络访问日志（如客户端公网 IP 地址、请求时间与 User-Agent）。
- *注：如果通过操作系统官方应用商店（如 Microsoft Store）安装商店构建版本，版本更新将由对应应用商店平台统一管理。*

### 5. 联系方式

如果你对本隐私政策或软件的数据处理行为有任何疑问，可通过以下方式联系维护者：

- GitHub Issues: https://github.com/tri5m/file-share/issues
- 维护者邮箱: trifolium.wang@gmail.com

---

## English Version

### 1. Zero Personal Data Collection & Zero Telemetry

- **No Accounts or Personal Identifiers**: FileShare requires no registration or login. We do not collect names, email addresses, phone numbers, hardware identifiers, or any personally identifiable information (PII).
- **No Telemetry or Analytics**: The application contains no analytics SDKs, advertising trackers, crash reporters, or usage telemetry.
- **No Cloud Relay**: None of the files, folders, or text snippets you share or upload are ever uploaded to or routed through developer-operated or third-party cloud servers.

### 2. Local Data Processing and Storage

All operational data handled by FileShare stays strictly on your own computer:

- **Shared Files and Directories**: When sharing local files or directories from the desktop app, FileShare maps local filesystem paths directly without copying contents to external servers. Clipboard-pasted files without an existing disk path are stored only in the local application cache folder (`FileShare/pasted`).
- **Uploaded Files**: Files uploaded from peer browsers on your local network are written directly to the host user's `Downloads` directory (or to the active shared folder when uploaded inside directory browsing). Temporary upload buffers reside strictly inside an isolated local application data directory.
- **Local Configuration Metadata**: Shared item records (`FileShare/items.json`) and shared directory settings, including optional SHA-256 hashed directory access passwords (`FileShare/directories.json`), are stored exclusively in the operating system's local user application data directory. You can delete these local files at any time.

### 3. Local Area Network (LAN) Communication

- FileShare binds a local HTTP server on your chosen port (default `5421`) **only** when you explicitly start sharing.
- While sharing is active, devices on the same LAN can view and transfer the items or directories you explicitly chose to share (subject to your optional directory password) and view the host computer's hostname and LAN IP QR code for connection convenience.
- Stopping sharing or quitting the application immediately shuts down the HTTP server. FileShare does not include NAT traversal, tunnel relays, or public internet exposure features.

### 4. External Network Connections (Update Checks Only)

Apart from user-initiated LAN transfers, the **only** external internet requests made by standalone distributions of FileShare are for software update checks:

- **When It Happens**: The desktop app checks for a newer release once in the background shortly after startup, and whenever you manually click "Check for Updates" ("检查更新") in the system tray menu.
- **What Is Transmitted**: A standard HTTPS `GET` request fetches the static release manifest (`latest-{{target}}-{{arch}}.json`). No user files, shared text, directory names, or telemetry parameters are sent. Downloading and installing a new release happens **only after explicit user confirmation** in the update dialog, verified against the embedded updater public key.
- **Third-Party Endpoints Contacted**:
  - **GitHub Releases** (`github.com`), governed by the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
  - **GitHub Release Mirrors** (`gh-proxy.org`, `hk.gh-proxy.org`, `cdn.gh-proxy.org`), configured solely as fallback mirrors to ensure reliable access to public GitHub Release manifests and signed packages in restricted network regions. As with any standard HTTPS request, these endpoints observe standard connection metadata (such as public IP address, timestamp, and HTTP User-Agent).
- *Note: In builds distributed through official OS app stores (such as Microsoft Store), application updates are handled directly by the store platform.*

### 5. Contact

If you have any questions about this Privacy Policy or FileShare's data practices, please contact the maintainer:

- GitHub Issues: https://github.com/tri5m/file-share/issues
- Email: trifolium.wang@gmail.com
