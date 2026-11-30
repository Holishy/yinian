# 一念 · Android APK（WebView 壳）

产出文件：`yinian.apk`，站内下载入口是 `web/download/yinian.apk`（同一份文件，复制过去即可）

## 它是什么

一个极简的 Android WebView 壳（`app/src/com/yinian/todo/MainActivity.java`，约 200 行），
启动后加载线上地址：

```
https://quick-todo-61004.app.workbuddy.host/?sharecode=ADQEQXE5LT
```

**没有把网页打包进 APK**。理由：改一次文案、调一次样式，手机端重开就是新版，
不用为每处改动重新打包发版；而数据本来就在云数据库里，两端登录同账号即同步。

代价：首次打开需要联网，断网时只显示一个「连不上服务器 / 重新加载」的兜底页。

## 改了什么才需要重新打包

| 改动 | 要重打包吗 |
|---|---|
| 网页文案、样式、功能（`web/` 里任何文件） | **不用**，重新部署网页即可 |
| 桌面图标（`desktop/build/icon.png`） | 要，`py make-icons.py` 后重新构建 |
| 应用名（`res/values/strings.xml`） | 要 |
| 加载地址（`MainActivity.APP_URL`） | 要 |
| 包名 / 版本号（`AndroidManifest.xml`） | 要 |

## 构建

环境（本机已装在 `C:\Users\Public\yinian-android`）：

- Temurin JDK 17 → `jdk/jdk-17.0.21.1+2`
- Android build-tools 34.0.0 → `sdk/build-tools/android-14`
- Android platform 34（`android-34-ext12`）→ `sdk/platforms/android-34/android.jar`

```bash
bash build.sh
```

脚本做 7 步（不依赖 Gradle / AGP，所以不用下载 500MB+ 的 Gradle 依赖）：

1. `aapt2 compile` 编译资源
2. `aapt2 link` 链接资源并生成 `R.java`
3. `javac` 编译（`-source 8 -target 8 -bootclasspath android.jar`）
4. `d8` 转 `classes.dex`
5. 把 dex 塞进 APK（Python zipfile）
6. `zipalign -p 4` 对齐
7. `apksigner` 签名（v1 + v2）

## 两个坑（都踩过）

1. **必须放在纯 ASCII 路径下构建**。`aapt2` 打不开含中文的目录，
   报 `failed to open directory: 系统找不到指定的文件`——看起来像文件不存在，其实是编码问题。
   所以工具链和工程放在 `C:\Users\Public\yinian-android`，产物再拷回项目目录。
2. **`javac` 要用绝对路径调用**（`"$JDK/bin/javac.exe"`）。
   在 Git Bash 里把 `C:/...` 形式的路径塞进 `PATH`，bash 不一定认，
   会报 `javac: command not found`。

## 签名

`yinian.keystore`（在 `C:\Users\Public\yinian-android`，**不进仓库**，`.gitignore` 已排除 `*.keystore`）

- 密码通过环境变量传入，不写在代码里：`export KEYSTORE_PASS=<你的密码>`（可选 `KEYSTORE_ALIAS`，默认 `yinian`）
- 有效期 10950 天（30 年）
- **这个 keystore 要留着**：以后发新版必须用同一个签名，否则覆盖安装会失败（提示"签名不一致"，
  只能先卸旧版）。丢了就得换包名或用新包名重发。

## 已知边界

- 只做了 Android。iOS 需要 macOS + Xcode + 688 元/年的开发者账号，本轮没做。
- 未上任何应用商店（自签名包）。首次安装系统会提示"未知来源"，
  部分国产 ROM 还会弹"该应用未经安全检测"，属正常，允许即可。
- minSdk 23（Android 6.0），targetSdk 34。
- 手机端的 AI API Key 存在本地 `localStorage`，与 PC 端不共享，需各填一次。
