# FileShare 目录共享交接说明

## 交接范围

这是 FileShare 目录共享功能的交接文档，包含已经落地的目录浏览功能、界面原型、已确认的交互规则，以及下一阶段目录访问密码需求。

原型文件位于 [`docs/prototypes/v1.0.15/`](./prototypes/v1.0.15/)。优先打开 [`v1.0.15-fileshare-directory-prototype.html`](./prototypes/v1.0.15/v1.0.15-fileshare-directory-prototype.html)。

版本化需求文档位于 [`docs/requirements/`](./requirements/)。已实现的目录共享需求见 [`v1.0.15-directory-sharing.md`](./requirements/v1.0.15-directory-sharing.md)，待实现的密码需求见 [`v1.0.16-directory-access-password.md`](./requirements/v1.0.16-directory-access-password.md)。

## 已完成的功能

- 主机端新增“目录共享”Tab，可以通过系统目录选择器登记本机目录。
- 共享目录配置持久化到用户数据目录的 `FileShare/directories.json`。
- Web 端新增“目录浏览”Tab，使用单列表资源管理器布局。
- 文件夹只能双击进入，单击文件行不会下载。
- 文件只能通过明确的“下载”按钮下载。
- 目录第一行显示“返回上级”。
- 面包屑路径支持省略和 hover 完整名称。
- 目录选择框桌面端约占工具栏一半，刷新和上传按钮紧贴下拉框，移动端恢复整行布局。
- 目录变更支持主动刷新和 SSE 实时刷新。
- 主机端新增或移除共享目录后，Web 端收到 `directory-changed` 事件并自动刷新根目录，不需要重启分享或手动刷新。
- 文件夹排序在文件之前。
- 每个目录最多显示 500 个条目，超出后截断并提示。
- 目录内容读取错误、权限错误、路径失效和上传错误会返回友好提示。
- 目录列表只过滤明确的系统文件和临时文件，例如 `.DS_Store`、`.$*`、`._*`、`Thumbs.db`、`desktop.ini`、`$RECYCLE.BIN`、`~$*`、`~lock.*`、`.tmp`、`.bak`、`.swp`、`.crdownload` 和 `.part`。
- `.git`、`.env`、`.hidden` 等普通项目文件保持显示。
- 过滤只影响目录列表枚举，不删除、移动、重命名或修改磁盘文件。

## 已确认的界面决策

- 使用顶部工具栏资源管理器布局。
- 不使用侧边目录树。
- 目录浏览页保留安全提示，提醒共享目录会向同一局域网访问者开放。
- 目录根选择、刷新和上传控件放在同一组中。
- 长文件名保留扩展名，中间显示省略号，hover 显示完整名称。
- 进入文件数量较少的子目录后，页面滚动位置回到顶部，页面高度随内容变化。

## 关键代码位置

- `public/directory-explorer.js` 负责目录 Tab、根目录加载、目录进入、返回、下载、上传、SSE 和布局交互。
- `public/styles.css` 负责目录工具栏、表格、面包屑、文件名省略和移动端布局。
- `public/admin.html` 负责主机端目录共享 Tab。
- `src-tauri/src/directories.rs` 负责目录配置持久化、路径校验、目录读取、排序、过滤和 500 项限制。
- `src-tauri/src/server.rs` 负责目录 HTTP 接口、目录文件下载、上传和目录事件 SSE。
- `src-tauri/src/main.rs` 负责 Tauri 目录管理命令。

## 主要 HTTP 接口

- `/api/directories` 获取共享根目录。
- `/api/directories/:id/entries` 获取当前目录内容。
- `/api/directories/:id/download` 下载目录文件并支持 Range。
- `/api/directories/:id/upload` 上传文件到当前目录。
- `/api/directories/:id/events` 推送当前目录内容变化。
- `/api/events` 推送共享列表变化，同时通过 `directory-changed` 命名事件推送共享目录配置变化。

## 下一阶段需求 目录访问密码

用户希望为目录共享增加可选密码保护。

当前推荐按“所有共享目录共用一个访问密码”设计，原因是用户描述的是目录共享整体的访问控制。若需要每个目录独立密码，应在实现前重新确定数据结构和管理端交互。

### 期望行为

- 管理端没有设置目录访问密码时，Web 端可以直接浏览目录。
- 管理端设置密码后，Web 端进入目录浏览时必须输入正确密码。
- 密码验证成功后，只在当前浏览器 Tab 的 `sessionStorage` 会话中保持解锁状态。
- 每个目录请求携带新的随机数和签名。
- 目录根列表、目录内容、下载、上传和目录变化 SSE 都需要校验签名。
- 修改或清除管理端密码后，旧的 Web 会话应失效并重新要求输入。
- 管理端需要提供设置密码、更新密码和清除密码的入口。
- 服务端不保存明文密码。
- 目录密码配置需要持久化，并支持已有 `directories.json` 配置正常恢复。

### 推荐协议

- 服务端提供公开的访问信息接口，返回是否需要密码和用于派生密钥的盐值。
- Web 端使用输入密码和盐值派生会话密钥，sessionStorage 保存派生密钥和盐值版本，不保存明文密码。
- 每次请求生成新的随机 nonce。
- 签名内容绑定 HTTP 方法、规范化路径和 nonce。
- 签名使用 HMAC-SHA256。
- 服务端保存盐值和密码派生密钥，维护短期已使用 nonce 集合，拒绝重复 nonce。
- SSE 不能使用自定义请求头时，需要使用签名查询参数或改用带签名的 fetch 流式连接。
- 下载不能继续使用直接设置 `window.location.href` 的方式，应改为带签名的 fetch 后触发浏览器下载。

### 实现顺序建议

1. 在 `DirectoryManager` 中增加密码配置的持久化、状态查询、密码更新和签名校验。
2. 为目录相关 HTTP 接口统一增加认证中间层或统一校验函数。
3. 增加管理端密码设置 UI 和 Tauri command。
4. 增加 Web 端密码输入状态、sessionStorage 会话和签名请求封装。
5. 接入目录下载、上传和 SSE。
6. 增加错误状态、密码修改后的会话失效处理和测试。

## 当前提交记录

- `a1f05f6` 目录共享持久化基础。
- `18e64e7` 主机端目录管理 UI。
- `0cddaec` Web 目录浏览和下载。
- `08ccdb9` 目录上传和实时同步。
- `2becaaa` 目录错误提示和边界处理。
- `279288c` 主机端目录路径展示。
- `b4fd69c` 目录错误状态展示。
- `074b623` 目录列表反序列化修复。
- `1c22c8d` 双击进入、文件行行为、路径紧凑展示。
- `e9c8b60` 目录排序和系统临时文件过滤。
- `14f69a7` 目录列表布局、500 项限制和滚动复位。
- `aa11bea` 运行中同步共享目录配置。
- `1d3de8f` 收窄系统文件过滤范围。
- `105c702` 仅在目录列表中过滤系统临时文件，保留 `.git`、`.env` 等项目文件，并加入 `.$*` 规则。
- `f219f84` 收窄目录选择框宽度。
- `d8ffc47` 调整目录工具栏操作组位置。

密码功能尚未提交实现。交接前已撤销中断留下的未完成密码代码，当前仓库保持在已完成目录功能的稳定状态。

## 验证方式

```bash
cargo test --manifest-path src-tauri/Cargo.toml
node --check public/directory-explorer.js
node --check public/app-core.js
```

开发模式使用 `npm run dev`。修改 `public/` 静态资源后需要重启开发进程，资源才会重新内嵌到 Tauri 应用。
