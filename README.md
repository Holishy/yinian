# 一念 · 一句话变待办

> 想到什么说什么，AI 把它变成一条带时间、地点、优先级的待办。

把「打开 App → 点新建 → 选日期 → 选钟点 → 选分类 → 设优先级」这串操作，压缩成**一句话**：

```
明天下午三点前交高数作业，顺便提醒我周五还书，再顺便取个快递
```

一次输入，AI 拆成 3 条待办：日期、时分、地点、重复规则、优先级、分类各自落位，写入日历。PC 网页、桌面悬浮窗、手机三端共用同一份云数据。

**在线体验**：<https://quick-todo-61004.app.workbuddy.host/?sharecode=ADQEQXE5LT>

> 链接必须带 `?sharecode=` 参数，裸域名会返回 403。首次使用需要注册（邮箱 + 密码），并在「👤 用户 → AI 识别服务」里填入自己的 API Key（见[配置 AI](#配置-ai)）。

---

## 功能

| 能力 | 说明 |
| --- | --- |
| 一句话全字段抽取 | 标题、起止时间、地点、重复规则、优先级、分类，一次解析 |
| 多任务拆分 | 逗号、分号、换行、连词都能拆成多条待办 |
| 跨天区间 | 「周末两天去露营」→ 周六 00:00 到周日 |
| 重复任务 | 「每周一三五晚上跑步」→ `weekly:[1,3,5]`；「每天早上背单词」→ `daily` |
| 自然语言改已记项 | 「之前记的班会改到周五晚上八点，在教四201」→ 匹配旧条目并打补丁 |
| 拿不准才问 | 地点是 AI 推断的会追问一次（「是菜鸟驿站吗」）；优先级没把握才确认。有把握的直接落库，不打扰 |
| 不编造 | 输入「好烦啊，什么都不想干」→ 0 条任务，不生成假待办 |
| 语音输入 | 浏览器端语音识别；桌面壳内引导 Windows 原生听写（Win+H） |
| 三端同步 | 网页 / Electron 双窗口（主窗 + 悬浮小窗）/ Android，同账号实时一致 |
| 悬浮小窗 | 无边框置顶、贴边收成小条、拖动记忆位置、`Ctrl+Shift+X` 全局唤起；主窗最小化自动弹出 |

## 三端形态

- **PC 网页**：完整功能，浏览器直接用
- **Windows 桌面版**：Electron 双窗口——主窗（完整应用）+ 悬浮小窗（贴边速记）。主窗最小化 → 小窗自动出现；小窗双击 → 主窗回来
- **Android**：WebView 壳，扫码安装 APK，与网页端共用账号和云数据

## 目录结构

```
web/         网页版（PC + 手机浏览器）—— 产品主体
  index.html     主页面
  download.html  手机版下载页
  css/ js/       样式与逻辑（ai.js 拆解层、db.js 数据层、auth.js 账户、user.js 用户页）
  download/      APK 与下载二维码
desktop/     Windows 桌面壳（Electron 源码）
  main.js        主进程：双窗口、贴边、全局快捷键、清缓存
  preload*.js    渲染进程桥接
android/     Android 壳（WebView + 自定义构建脚本，不依赖 Gradle）
docs/        AI 设计文档与回归测试
  PROMPT.md      prompt 设计说明与字段约定
  压测脚本.js     26 条例句回归压测（浏览器 console 里跑）
  CHANGELOG.md   逐版本开发记录
```

## 下载安装

| 平台 | 方式 |
| --- | --- |
| 网页版 | 直接用上面的在线地址，无需安装 |
| Windows | Releases 页下载 `yinian-v1.0.0-win-x64.zip`，解压后双击 `一念.exe`（portable 单文件，免安装） |
| Android | [`web/download/yinian.apk`](web/download/yinian.apk)（120 KB，随仓库提供；手机扫码见 `download.html`） |

> 仓库只收源码与构建脚本，不收 Windows 可执行文件——exe 约 105 MB，超出 GitHub 单文件 100 MB 上限，因此打包成 zip 走 Releases 附件发布（GitHub 附件类型白名单不含 `.exe`，直接传会被拒）。APK 只有 120 KB，下载页要用，所以随仓库一起提供。

## 本地运行

### 网页版

必须走 HTTP 服务，`file://` 直开会导致云服务 CORS 失败：

```bash
cd web
python -m http.server 8080
# 打开 http://localhost:8080
```

### Windows 桌面版

```bash
cd desktop
npm install
npm start
```

打包单文件 exe：

```bash
npm run dist     # 产物：dist/一念 1.0.0.exe（portable，约 105 MB）
```

> 桌面壳加载的是**已发布的线上域名**（`main.js` 里的 `REMOTE_URL`），不是本地文件——`loadFile` 打开本地页面连不上云。要指向自己的部署，改这一行即可。

### Android APK

`android/build.sh` 是手工构建脚本，只依赖 JDK 17 + Android build-tools + platform（不需要 Gradle）：

```bash
cd android
export KEYSTORE_PASS=<你的签名密码>
./build.sh
```

脚本里的路径（`C:/Users/Public/yinian-android`）需按本机环境调整。**注意必须放在纯 ASCII 路径下构建**，aapt2 打不开含中文的目录。

## 配置 AI

本项目**不内置任何 API Key**——前端 JS 里的密钥按 F12 就能看到，等于把额度公开。每位使用者填自己的：

1. 点右上角「👤 用户」→「AI 识别服务」
2. 填接口地址（base URL 或完整地址都行，代码会自动补 `/chat/completions`）、模型名、API Key
3. 「保存并测试」发一条极短探针请求验证连通性

Key 只存在本机 `localStorage`，不上云、不跨设备。默认地址指向武汉大学 MaaS（`https://maas.whu.edu.cn/v1/chat/completions`），校外使用请换成任意 OpenAI 兼容接口（DeepSeek、通义、Kimi 等均可）。

## 技术栈

- 原生 HTML / CSS / JavaScript，无框架、无构建步骤
- 云数据库 + 邮箱密码/验证码登录：WorkBuddy Cloud SDK（CDN 引入，版本钉死）
- LLM：任意 OpenAI 兼容 Chat Completions 接口，结构化 JSON 输出
- 桌面壳：Electron + electron-builder（portable）
- Android：单 Activity + WebView，aapt2/d8/apksigner 手工打包

## 已知限制

- APK 未上架应用商店，需允许「安装未知来源应用」
- 桌面壳依赖线上域名，离线不可用
- 语音输入依赖浏览器 Web Speech API（Chrome/Edge）；桌面壳内走系统听写
- 数据存在云端，删除账号需在用户页手动清理数据

## 许可

MIT，见 [LICENSE](LICENSE)。
