# MyLife — 个人工作与生活空间

纯本地、完全离线、零外部 CDN 依赖的个人工作与生活工作台，采用「**静谧庭院 · 晨光 Bento**」（浅色晨光雾白 + 深色暮色深海玻璃）视觉设计，一套原生前端代码同时支持 **Windows 桌面浏览器** 与 **Android 手机 App（Capacitor）**。

## 6 大核心模块

| 模块 | 核心功能 |
| :--- | :--- |
| **首页总览** | 今日计划速览与快速勾选、快速备忘（置顶/编辑/归档）、健身/饮食/财务三张摘要卡、快捷 `+1 杯` 饮水与记一笔支出 |
| **今日计划** | 日期切换、昨日未完成一键顺延、核心重点（MIT）、上午/下午/晚上/随时 4 时段分组、自动保存的今日复盘小结 |
| **健身计划** | 周一至周日分化模板（含早/中/晚时段选填）、月度训练日历、力量（组/次/kg）与有氧（分钟/km）混合日志、SVG 体重趋势折线图 |
| **饮食计划** | 每日饮水打卡、早/午/晚/加餐计划与实际记录、选填热量/蛋白质（填了才统计）、常吃食谱备忘库一键填入 |
| **财务记录** | **仅记录每日支出**；自定义月度支出预算与阈值预警、分类下拉及自定义费用类型、6 色分类占比筛选、按天分组小计、超 10 条自动折叠及跨月按日期查找 |
| **数据与设置** | 本地文件存储状态、一键导出/导入 `.json` 备份、每日自动快照（保留最新 30 份）与一键恢复、浅/深色主题、自定义支出分类与支付方式、演示数据与清空重置 |

## 视觉与跨端体验

- **浅色模式**：晨光庭院雾白与磨砂瓷白卡片。
- **深色模式**：冷调暮色深海玻璃，低干扰柔和层次。
- **桌面端**：左侧毛玻璃导航栏 + 右侧主工作区。
- **手机端（≤ 720px）**：固定底部 6 栏毛玻璃导航（适配全面屏安全区 `viewport-fit=cover`）、移动端主题切换按钮、横向滑动周训练计划、紧凑月度日历、2 列记账表单及安卓返回键联动。

## 快速开始（Windows 桌面版，零运行依赖）

桌面版直接由 Node.js 内置模块驱动，无需安装 `npm` 依赖即可运行：

1. 安装 [Node.js](https://nodejs.org/)（建议 18+）。
2. 双击项目根目录的 `启动MyLife.bat`，或命令行运行：
   ```bash
   node server.js --open
   ```
3. 浏览器打开 `http://127.0.0.1:3847` 即可使用。
4. 如需创建桌面图标，运行一次 `创建桌面快捷方式.bat`。

> 所有数据自动原子写入 `./data/mylife-data.json`，每天首次保存自动生成 `./data/backups/auto-YYYY-MM-DD.json`（保留最近 30 份）。`data/` 已加入 `.gitignore`，不会上传到 Git 仓库。

## Android App（Capacitor）

项目前端 [public/js/store.js](public/js/store.js) 已内置双端存储适配层：
- **桌面端**：通过本地 HTTP 服务 `server.js` 读写硬盘 `./data/mylife-data.json`。
- **Android 端**：自动切换到 `@capacitor/filesystem`（写入 App 私有 `DATA` 目录，完全离线），并生成每日自动快照与恢复/重置前安全快照；导出备份调用 `@capacitor/share` 调起安卓系统分享或保存。

### 方式 1：从 GitHub Actions / Releases 下载 APK
每次推送到 `main` 或打 `v*` 标签时，GitHub Actions 会自动运行测试并编译 Debug APK：
- 前往仓库 **Actions** 页面 → 最新工作流 → **Artifacts** → 下载 `MyLife-android-debug` 解压安装。
- 若发布了 `v*` Tag，可直接从 **Releases** 页面下载 `MyLife-android-debug.apk`。

### 方式 2：本地使用 Android Studio 编译
```bash
npm install
npx cap sync android
npx cap open android
```
在 Android Studio 中等待 Gradle 同步完成后，点击 **Build → Build Bundle(s) / APK(s) → Build APK(s)**。

## 自动化测试

```bash
npm test
# 或
node --test tests/*.test.js
```

## 项目结构

```text
├── public/                 # 原生 HTML / CSS / ES Modules 前端（桌面与安卓共用）
│   ├── index.html
│   ├── styles/app.css
│   └── js/
│       ├── app.js          # 路由、壳层、弹窗、安卓返回键
│       ├── store.js        # 双端离线存储层（HTTP API + Capacitor Filesystem）
│       ├── icons.js        # 内联 SVG 图标集
│       ├── utils.js        # 本地日期、金额、转义等工具函数
│       └── modules/        # 6 大业务模块
├── android/                # Capacitor Android 原生工程
├── tests/                  # Node.js 内置测试套件
├── server.js               # 零依赖本地桌面 HTTP 服务
├── 启动MyLife.bat           # Windows 一键启动脚本
├── 创建桌面快捷方式.bat       # Windows 桌面快捷方式创建脚本
├── capacitor.config.json
├── package.json
├── PRD.md                  # 产品需求文档 v1.0
└── .github/workflows/      # CI 测试与 Android APK 自动构建工作流
```

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
