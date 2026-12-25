export interface ChecklistGroup {
  id: string;
  title: string;
  subtitle: string;
  items: {
    id: string;
    title: string;
    detail: string;
    command?: string;
    critical?: boolean;
  }[];
}

export const XIAOMI_CHECKLIST: ChecklistGroup[] = [
  {
    id: 'one-click-scripts',
    title: '一、初始化口令、启动服务与 3-2-1 备份脚本',
    subtitle: '项目内置 deploy/ 一键脚本，避免手工改配置文件出错；口令与数据目录独立保存在本机 .env（权限 600）。',
    items: [
      {
        id: 'init-env',
        title: '本地生成随机家庭口令与数据目录（.env）',
        detail: '首次部署在小米 10 Pro 执行一次即可，默认将数据存放在 ~/shiguang-data，可传入自定义路径。',
        command: `bash deploy/init-env.sh`,
        critical: true,
      },
      {
        id: 'start-service',
        title: '一键构建并启动本地 SQLite + 照片存储服务',
        detail: '自动检测 Node 22.5+ 内置 SQLite、补齐依赖与构建静态页，并打印局域网与 Tailscale 访问地址。',
        command: `bash deploy/start-xiaomi.sh`,
        critical: true,
      },
      {
        id: 'cron-backup',
        title: '执行或定时触发 3-2-1 滚动冷备',
        detail: '生成 SQLite 一致性快照并打包数据目录，自动保留最近 14 份备份，防止占满手机闪存。',
        command: `bash deploy/backup-321.sh`,
        critical: true,
      },
    ],
  },
  {
    id: 'network-https',
    title: '二、Tailscale 宿主组网与 HTTPS 反代（PWA 必需）',
    subtitle: '把 Tailscale 装在 Android 宿主而非 PRoot 容器内，并用 HTTPS 暴露内网端口以启用完整离线 PWA 与相机权限。',
    items: [
      {
        id: 'host-tailscale',
        title: '在 Android 宿主直接安装 Tailscale App',
        detail: 'Ubuntu 容器内无内核 /dev/net/tun 设备，Node 服务监听 3000 端口，由宿主 Tailscale 统一安全转发。',
        critical: true,
      },
      {
        id: 'tailscale-https',
        title: '开启 Tailscale 内网 HTTPS 反代（tailscale serve）',
        detail: '家里纯 Wi-Fi（http://局域网IP:3000）即可正常记日常、传原图和播视频；开启 HTTPS 后可解锁主屏幕 PWA 安装与 Web Crypto 加密备份导出。',
        command: `tailscale serve --bg 3000`,
        critical: true,
      },
      {
        id: 'elder-link',
        title: '仅向爷爷奶奶发送专属只读链接',
        detail: '打开 /?view=elder 自动隐藏顶部切换栏与运维控制台，避免长辈误点或误删记录。',
      },
    ],
  },
  {
    id: 'android-keepalive',
    title: '三、MIUI / HyperOS 防杀后台与硬件照护',
    subtitle: '骁龙 865 性能充足，长期稳定性取决于防杀进程与电池充电上限。',
    items: [
      {
        id: 'ppk-disable',
        title: '解除 Android Phantom Process Killer 限制',
        detail: 'Android 12+ 默认限制子进程数，PRoot 容器易触发强杀；首次插电脑执行一次后记得关闭 USB 调试。',
        command: `adb shell "/system/bin/device_config set_sync_disabled_for_tests persistent"\nadb shell "/system/bin/device_config put activity_manager max_phantom_processes 2147483647"`,
        critical: true,
      },
      {
        id: 'battery-wakelock',
        title: '设置省电策略「无限制」并开启 Termux 唤醒锁',
        detail: '在系统设置将 Termux 与 Tailscale 设为省电无限制、最近任务加锁，并在启动前执行唤醒锁。',
        command: `termux-wake-lock`,
        critical: true,
      },
      {
        id: 'charge-limit',
        title: '控制电量在 50%–70%，避免长期满电高温鼓包',
        detail: '建议配合智能定时插座或控电模块放在通风桌面支架上运行，远离被褥等易燃物。',
      },
    ],
  },
];

export const ARCHITECTURE_LAYERS = [
  {
    id: 'clients',
    name: '访问端（父母 / 长辈 PWA）',
    role: '父母日常记录 · 长辈专属只读链接（/?view=elder）',
    details: '打开 Tailscale HTTPS 地址并添加到手机主屏幕。照片上传前在浏览器本地剥离 GPS EXIF，仅提交安全图片与文字。',
    riskNote: '零第三方云端依赖，仅 Tailnet 受邀家庭设备可达。',
  },
  {
    id: 'tailnet',
    name: 'Android 宿主层 · Tailscale + HTTPS',
    role: 'WireGuard 加密隧道 · tailscale serve 内网 HTTPS',
    details: '直接在小米 10 Pro Android 宿主运行 Tailscale，避开 PRoot 缺少 TUN 权限的问题；通过内网 HTTPS 为 PWA 提供安全上下文。',
    riskNote: '外出使用 4G/5G 或公共 Wi-Fi 时流量仍端到端加密。',
  },
  {
    id: 'ubuntu',
    name: 'Termux + PRoot Ubuntu 服务层',
    role: 'Node.js 22+（内置 node:sqlite）· 口令鉴权 · 静态资源托管',
    details: '通过 deploy/start-xiaomi.sh 启动单进程 Express 服务，提供 409 版本冲突保护同步与 30 天有效期 Bearer 会话验证。',
    riskNote: '配合 termux-wake-lock 与省电无限制常驻运行。',
  },
  {
    id: 'vault',
    name: '本地磁盘卷 + 3-2-1 滚动冷备',
    role: 'SQLite WAL 数据库 · 磁盘原图目录 · deploy/backup-321.sh',
    details: '结构化记录写入 shiguang.sqlite（WAL 模式），照片经魔数校验与路径限制后直接落盘 media/；数据与代码目录彻底分离。',
    riskNote: '建议每周把 ~/shiguang-backups 或 .vault.json 加密包拷贝至电脑/移动硬盘。',
  },
];
