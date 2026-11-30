# 轻账 · Android APK 打包说明

轻账本体是纯前端 PWA，可以先直接用浏览器运行。若想得到可安装的 APK，可用 Capacitor 把 `dist/` 包进 Android WebView。

> 当前开发环境没有 Android SDK，也没有外网下载权限，因此没有在这里直接产出 APK。下面的配置和 GitHub Actions 工作流已准备好；在具备 Android SDK 的电脑或 GitHub Actions 上可构建。

## 方式一：GitHub Actions（推荐，不装 Android Studio）

1. 把整个项目上传到 GitHub 仓库。
2. 打开仓库的 **Actions** 标签。
3. 选择 **Build Android APK** → **Run workflow**。
4. 完成后在运行记录的 **Artifacts** 里下载 `qingzhang-debug-apk`。
5. 将 `app-debug.apk` 发到 Android 手机安装（需要允许“安装未知来源应用”）。

工作流会：

```text
python3 build_dist.py
cd packaging && npm install
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
```

产物是 debug APK，适合自己安装体验；上架应用商店需要自行生成签名 release 包。

## 方式二：本地构建

前置：

- Node.js 20+
- JDK 17 或 21
- Android Studio（含 Android SDK、platform-tools、build-tools）

步骤：

```bash
# 1. 生成 Web 资源
python build_dist.py

# 2. 安装 Capacitor
cd packaging
npm install

# 3. 生成 Android 工程（只需一次）
npx cap add android

# 4. 同步 Web 资源
npx cap sync android

# 5. 构建 debug APK
cd android
# Windows
gradlew.bat assembleDebug
# macOS / Linux
./gradlew assembleDebug
```

APK 位置：

```text
packaging/android/app/build/outputs/apk/debug/app-debug.apk
```

## 应用信息

| 项 | 值 |
|---|---|
| appId | `com.qingzhang.app` |
| appName | 轻账 |
| webDir | `../dist` |
| 最低建议 Android | 8.0+ |
| 构建产物 | debug APK |

## 图标与启动图

Capacitor 生成的 Android 工程默认使用 Capacitor 图标。要换成轻账图标，可以：

1. 用 Android Studio 打开 `packaging/android`；
2. 在 `android/app/src/main/res/` 下替换 `mipmap-*` 图标；
3. 或安装 `@capacitor/assets`，把 `icons/icon-512.png` 放到 `resources/icon.png` 后运行资源生成命令。

## 关于通知

APK 内的 WebView 对 Web Notification 的支持取决于系统版本和 WebView 实现，不能保证后台定时提醒。当前版本内置的「写入系统日历」是最可靠的兜底方案。

如果要在 APK 中实现真正的本地定时通知，可接入 `@capacitor/local-notifications`：

```bash
cd packaging
npm install @capacitor/local-notifications
npx cap sync android
```

然后在应用启动时检查 `window.Capacitor?.Plugins?.LocalNotifications`，按 `profile.reminderTime` 调用 `schedule({ notifications: [...] })`。这需要对 Android 13+ 的通知权限和精确闹钟权限做额外处理，建议在真机上验证。

## 常见问题

**`cap add android` 报错找不到 webDir**

先在项目根目录运行 `python build_dist.py`，确认 `dist/index.html` 存在。

**Gradle 下载失败**

需要能访问 Google Maven / Gradle 分发。国内网络可配置镜像，或直接在 GitHub Actions 上构建。

**安装 APK 提示“应用未安装”**

先卸载旧版本，或检查是否与已安装版本签名冲突。debug APK 与 release APK 不能互相覆盖。

**APK 里导入文件没反应**

Android WebView 的文件选择器需要系统文件管理器支持。建议用 Chrome 打开 PWA 版本导入，或确认 WebView 版本较新。
