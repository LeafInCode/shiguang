import { useState } from 'react';
import {
  CheckCircle2,
  Clock3,
  Database,
  Download,
  HardDriveUpload,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Upload,
  WifiOff,
} from 'lucide-react';
import { ServerStats } from '../utils/lanSync';

export type LanConnectionState = 'checking' | 'offline' | 'auth-required' | 'connected';

interface LanServerPanelProps {
  status: LanConnectionState;
  needsSetup: boolean;
  authEnabled: boolean;
  elderPasscodeEnabled?: boolean;
  envPasscode: boolean;
  stats: ServerStats | null;
  lastSyncedAt: string;
  busy: boolean;
  statusMessage: string;
  pendingLocalPhotoCount: number;
  onSetupPasscode: (passcode: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateElderPasscode?: (
    passcode: string
  ) => Promise<{ ok: boolean; enabled?: boolean; error?: string }>;
  onLogin: (passcode: string) => Promise<{ ok: boolean; error?: string }>;
  onLogout: () => Promise<void>;
  onPushAll: () => Promise<void>;
  onPullAll: () => Promise<void>;
  onMigratePhotos: () => Promise<void>;
  onCalibrateLegacyMedia?: () => Promise<void>;
  onRefreshStatus: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function LanServerPanel(props: LanServerPanelProps) {
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeConfirm, setPasscodeConfirm] = useState('');
  const [elderCodeInput, setElderCodeInput] = useState('');
  const [showElderForm, setShowElderForm] = useState(false);
  const [formMsg, setFormMsg] = useState('');
  const [formError, setFormError] = useState('');
  const [showSetupForm, setShowSetupForm] = useState(false);

  async function handleSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setFormMsg('');
    if (passcodeInput.trim().length < 4) {
      setFormError('口令至少需要 4 个字符。');
      return;
    }
    if (passcodeInput !== passcodeConfirm) {
      setFormError('两次输入的口令不一致。');
      return;
    }
    const res = await props.onSetupPasscode(passcodeInput.trim());
    if (!res.ok) {
      setFormError(res.error || '设置口令失败。');
      return;
    }
    setPasscodeInput('');
    setPasscodeConfirm('');
    setShowSetupForm(false);
    setFormMsg('已启用家庭访问口令保护。');
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setFormMsg('');
    const res = await props.onLogin(passcodeInput.trim());
    if (!res.ok) {
      setFormError(res.error || '口令不正确。');
      return;
    }
    setPasscodeInput('');
    setFormMsg('已解锁并连接小米家庭主机。');
  }

  async function handleElderPasscodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!props.onUpdateElderPasscode) return;
    setFormError('');
    setFormMsg('');
    const clean = elderCodeInput.trim();
    if (clean.length > 0 && clean.length < 4) {
      setFormError('长辈只读口令至少需要 4 位。');
      return;
    }
    const res = await props.onUpdateElderPasscode(clean);
    if (!res.ok) {
      setFormError(res.error || '保存长辈口令失败。');
      return;
    }
    setElderCodeInput('');
    setShowElderForm(false);
    setFormMsg(
      res.enabled
        ? '已开启长辈只读口令：用该口令登录仅可看相册、送红心和留言，无法改动其他数据。'
        : '已取消独立长辈只读口令。'
    );
  }

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
        <div className="space-y-1">
          <h2 className="font-serif text-xl text-[var(--ink)] flex items-center gap-2">
            <Database className="w-5 h-5 text-[var(--accent)]" />
            <span>小米家庭主机连接与影音存盘</span>
          </h2>
          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
            连上家里的小米 10 Pro 后，支持 15MB+ 高像素原图与短视频直存主机硬盘，夫妻两部手机自动后台同步，不经过第三方云端。
          </p>
        </div>

        <div className="flex items-center gap-2">
          {props.status === 'connected' && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#e6f1ee] dark:bg-[#1a2c27] text-[#21574b] dark:text-[#8fd0bf] text-xs font-medium whitespace-nowrap">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>已连上家庭主机</span>
            </span>
          )}
          {props.status === 'auth-required' && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--warn-soft)] text-[var(--warn)] text-xs font-medium whitespace-nowrap">
              <Lock className="w-3.5 h-3.5" />
              <span>需输入家庭口令</span>
            </span>
          )}
          {(props.status === 'offline' || props.status === 'checking') && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--surface-muted)] text-[var(--ink-muted)] text-xs font-medium whitespace-nowrap">
              <WifiOff className="w-3.5 h-3.5" />
              <span>{props.status === 'checking' ? '连接检测中…' : '仅存在本机浏览器'}</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => void props.onRefreshStatus()}
            disabled={props.busy}
            aria-label="重新检测本地服务"
            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg bg-[var(--surface-muted)] text-[var(--ink)] hover:opacity-85 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${props.busy ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Live server stats when available */}
      {props.status === 'connected' && props.stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[var(--surface-muted)]/60 space-y-1">
            <span className="text-[11px] text-[var(--ink-muted)] block">文字记录库</span>
            <span className="font-mono text-base font-medium text-[var(--ink)] tabular-nums">
              {formatBytes(props.stats.sqliteBytes)}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-[var(--surface-muted)]/60 space-y-1">
            <span className="text-[11px] text-[var(--ink-muted)] block">单文件直传上限</span>
            <span className="font-mono text-base font-medium text-[var(--ink)] tabular-nums">
              {props.stats.maxMediaMB ?? 512} MB
            </span>
          </div>
          <div className="p-3 rounded-lg bg-[var(--surface-muted)]/60 space-y-1">
            <span className="text-[11px] text-[var(--ink-muted)] block">主机照片与视频</span>
            <span className="font-mono text-base font-medium text-[var(--ink)] tabular-nums">
              {props.stats.mediaCount} 份
              {props.stats.videoCount ? `（含 ${props.stats.videoCount} 视频）` : ''}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-[var(--surface-muted)]/60 space-y-1">
            <span className="text-[11px] text-[var(--ink-muted)] block">影音占用空间</span>
            <span className="font-mono text-base font-medium text-[var(--ink)] tabular-nums">
              {formatBytes(props.stats.mediaBytes)}
            </span>
          </div>
        </div>
      )}

      {/* Sync actions */}
      {props.status === 'connected' && (
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={props.busy}
            onClick={() => void props.onPushAll()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium hover:opacity-90 cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>立即上传到主机</span>
          </button>
          <button
            type="button"
            disabled={props.busy}
            onClick={() => void props.onPullAll()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--surface-muted)] text-[var(--ink)] text-xs font-medium hover:opacity-85 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>从主机同步最新</span>
          </button>
          {props.pendingLocalPhotoCount > 0 && (
            <button
              type="button"
              disabled={props.busy}
              onClick={() => void props.onMigratePhotos()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90 cursor-pointer disabled:opacity-50"
            >
              <HardDriveUpload className="w-3.5 h-3.5" />
              <span>把 {props.pendingLocalPhotoCount} 份离线影像存进主机硬盘</span>
            </button>
          )}
          {props.onCalibrateLegacyMedia && (
            <button
              type="button"
              disabled={props.busy}
              onClick={() => void props.onCalibrateLegacyMedia?.()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--surface-muted)] text-[var(--ink)] text-xs font-medium hover:opacity-85 cursor-pointer disabled:opacity-50"
            >
              <Clock3 className="w-3.5 h-3.5" />
              <span>校准老原图与视频拍摄时间</span>
            </button>
          )}
          {props.lastSyncedAt && (
            <span className="text-[11px] font-mono text-[var(--ink-muted)] tabular-nums ml-auto">
              上次同步：{props.lastSyncedAt}
            </span>
          )}
        </div>
      )}

      {/* Auth unlock when server has passcode enabled */}
      {props.status === 'auth-required' && (
        <form onSubmit={handleLoginSubmit} className="space-y-3 pt-1">
          <p className="text-xs text-[var(--ink-secondary)]">
            当前本地服务已启用家庭访问口令保护，请输入口令解锁（连续输错 5 次将暂停 60 秒）。
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="password"
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder="输入家庭访问口令"
              autoComplete="current-password"
              className="flex-1 px-3 py-2 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              disabled={props.busy}
              className="px-5 py-2 rounded-full bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              解锁同步
            </button>
          </div>
        </form>
      )}

      {/* First-run passcode setup (only when connected & no env passcode & not yet claimed) */}
      {props.status === 'connected' && props.needsSetup && (
        <div className="pt-3 border-t border-[var(--border)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-[var(--ink-secondary)] flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>尚未设置家庭访问口令（当前内网免密直连）。分享给更多设备前建议启用。</span>
            </div>
            <button
              type="button"
              onClick={() => setShowSetupForm((v) => !v)}
              className="text-xs text-[var(--accent)] underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              {showSetupForm ? '暂不设置' : '设置访问口令'}
            </button>
          </div>

          {showSetupForm && (
            <form onSubmit={handleSetupSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="password"
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="新口令（至少 4 位）"
                autoComplete="new-password"
                className="px-3 py-2 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
              <input
                type="password"
                value={passcodeConfirm}
                onChange={(e) => setPasscodeConfirm(e.target.value)}
                placeholder="再次确认口令"
                autoComplete="new-password"
                className="px-3 py-2 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={props.busy}
                className="px-5 py-2 rounded-full bg-[var(--accent)] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                确认启用保护
              </button>
            </form>
          )}
        </div>
      )}

      {/* Optional separate Elder read-only passcode + Admin session footer */}
      {props.status === 'connected' && props.authEnabled && (
        <div className="pt-3 border-t border-[var(--border)] space-y-3 text-xs">
          {props.onUpdateElderPasscode && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[var(--ink-secondary)] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>
                    长辈只读口令：
                    {props.elderPasscodeEnabled
                      ? '已启用（仅看相册 / 送红心 / 留言，不可删改数据）'
                      : '未设置（当前共用父母口令）'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowElderForm((v) => !v)}
                  className="text-[var(--accent)] underline underline-offset-4 cursor-pointer whitespace-nowrap"
                >
                  {showElderForm ? '收起' : props.elderPasscodeEnabled ? '修改或关闭' : '设置长辈口令'}
                </button>
              </div>
              {showElderForm && (
                <form onSubmit={handleElderPasscodeSubmit} className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="password"
                    value={elderCodeInput}
                    onChange={(e) => setElderCodeInput(e.target.value)}
                    placeholder="输入长辈专用口令（如 8888；留空点保存可关闭）"
                    autoComplete="new-password"
                    className="flex-1 px-3 py-2 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="submit"
                    disabled={props.busy}
                    className="px-4 py-2 rounded-full bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    保存长辈口令
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[var(--ink-muted)]">
              {props.envPasscode
                ? '父母主口令已通过主机配置文件固定保护'
                : '父母主口令已加密保护'}
            </span>
            <button
              type="button"
              onClick={() => void props.onLogout()}
              className="inline-flex items-center gap-1 text-[var(--ink-secondary)] hover:text-[var(--ink)] underline underline-offset-4 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>退出并锁定</span>
            </button>
          </div>
        </div>
      )}

      {(props.statusMessage || formMsg) && (
        <p className="text-xs text-[#21574b] dark:text-[#8fd0bf]">{formMsg || props.statusMessage}</p>
      )}
      {formError && <p className="text-xs text-[var(--danger)]">{formError}</p>}

      {props.status === 'connected' && props.stats?.dataDir && (
        <p className="text-[11px] text-[var(--ink-muted)] font-mono break-all">
          主机存放位置：{props.stats.dataDir}（含数据库与影音文件夹）
        </p>
      )}
    </div>
  );
}

