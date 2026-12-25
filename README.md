# 拾光档案 · 私密育儿手记

把孩子的照片、视频与日常成长记录安心留在自己家里。  
面向自托管家庭主机（如旧安卓手机 Termux + Ubuntu、树莓派、NAS 或 Linux 小主机）打造，采用 **React + Vite + Express + Node.js 内置 SQLite (`node:sqlite`)** 单体架构，数据与媒体文件全部保存在独立目录，零第三方云依赖。

## 核心能力

- **父母日常空间**：喂奶 / 睡眠 / 排便记录、补剂与健康日志、WHO 生长曲线（含早产矫正月龄）、疫苗接种清单、里程碑与辅食尝试追踪。
- **原画照片与家庭视频**：支持 15MB+ 高像素原图与百兆级视频流式直传落盘，支持 HTTP `206 Partial Content` 视频拖动播放与下载保存。
- **长辈只读相册**：单独的长辈口令与 `?view=elder` 模式，爷爷奶奶仅可浏览照片视频、送红心和发送暖心留言，无法误删或修改主档案。
- **隐私与安全控制台**：
  - 管理员 / 长辈双角色口令隔离（`scrypt` 哈希校验 + HttpOnly 会话 Cookie + 登录防爆破限流）
  - 软删除回收站、删除墓碑防复活同步、审计日志
  - 本地 AES-256-GCM 加密备份导出 / 恢复

## 运行环境要求

- **Node.js >= 22.18**（需支持内置 `node:sqlite` 与原生 TypeScript 类型剥离运行 `node server.ts`）
- 推荐配套进程守护：`supervisor`
- 推荐外网访问：Tailscale（内网穿透不限单文件体积）或 Cloudflare Tunnel（注意免费版单次请求上限约 100MB）

## 首次部署（以 Ubuntu / Termux PRoot Ubuntu 为例）

```bash
git clone <你的GitHub仓库地址> ~/shiguang
cd ~/shiguang

# 1. 安装依赖并构建前端
npm install --legacy-peer-deps
npm run build

# 2. 生成随机访问口令与独立数据目录（默认为 ~/shiguang-data，权限 600）
bash deploy/init-env.sh
```

### 使用 Supervisor 持久化守护

创建 `/etc/supervisor/conf.d/shiguang.conf`：

```ini
[program:shiguang]
directory=/root/shiguang
command=/usr/bin/node server.ts
environment=NODE_ENV="production"
autostart=true
autorestart=true
startsecs=3
stderr_logfile=/root/shiguang/shiguang.err.log
stdout_logfile=/root/shiguang/shiguang.out.log
```

加载并启动：

```bash
supervisorctl reread
supervisorctl update
supervisorctl status shiguang
```

## 日常通过 GitHub 一键更新

当仓库推送了新版本后，主机上只需执行：

```bash
cd ~/shiguang
bash deploy/update-xiaomi.sh
```

脚本会自动拉取最新代码、重建静态资源并重启 `supervisor` 中的 `shiguang` 服务，**不会改动 `.env` 与独立数据目录 `~/shiguang-data`**。

## 常用脚本

- `npm run dev`：本地开发模式（Vite 中间件 + Express API）
- `npm run start`：生产模式直接启动 `node server.ts`
- `npm run build`：构建前端产物到 `dist/`
- `npm run lint`：TypeScript 类型检查
- `npm test`：运行核心计算、SQLite 安全与跨浏览器同步端到端测试
