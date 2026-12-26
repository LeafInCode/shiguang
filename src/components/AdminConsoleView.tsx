import { Suspense, lazy, useEffect, useState } from 'react';
import {
  Baby,
  Check,
  Database,
  HardDrive,
  Link2,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AuditLogEntry, BabyProfile, TrashItem } from '../data/domainTypes';
import { LanConnectionState, LanServerPanel } from './LanServerPanel';
import { ServerStats } from '../utils/lanSync';

const loadEncryptionLabSection = () =>
  import('./EncryptionLabSection').then((m) => ({ default: m.EncryptionLabSection }));
const loadXiaomiBlueprintSection = () =>
  import('./XiaomiBlueprintSection').then((m) => ({ default: m.XiaomiBlueprintSection }));

const EncryptionLabSection = lazy(loadEncryptionLabSection);
const XiaomiBlueprintSection = lazy(loadXiaomiBlueprintSection);

type AdminTab = 'sync-backup' | 'governance' | 'xiaomi';

interface AdminConsoleViewProps {
  profile: BabyProfile;
  onChangeProfile: (p: BabyProfile) => void;
  trashItems: TrashItem[];
  onRestoreTrash: (id: string) => void;
  onPurgeTrash: (id: string) => void;
  auditLogs: AuditLogEntry[];
  getVaultSnapshot: () => unknown | Promise<unknown>;
  onRestoreSnapshot: (data: unknown) => void;
  onAudit: (action: string, detail: string) => void;
  checkedIds: string[];
  onToggleCheck: (id: string) => void;
  onResetAllDemo: () => void;
  onStartFresh?: () => void;
  lanServer?: {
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
  };
}

export function AdminConsoleView(props: AdminConsoleViewProps) {
  const [tab, setTab] = useState<AdminTab>('sync-backup');
  const [copiedElderLink, setCopiedElderLink] = useState(false);
  const [confirmFresh, setConfirmFresh] = useState(false);

  useEffect(() => {
    const prefetchAdminTabs = () => {
      void loadEncryptionLabSection().catch(() => {});
      void loadXiaomiBlueprintSection().catch(() => {});
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(prefetchAdminTabs, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetchAdminTabs, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  async function handleCopyElderLink() {
    const url = `${window.location.origin}/?view=elder`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedElderLink(true);
      window.setTimeout(() => setCopiedElderLink(false), 2000);
    } catch {
      // Fallback ignored
    }
  }

  return (
    <div className="pb-16">
      {/* Compact Admin Header & 3 Production Sub-tabs */}
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 md:px-10 pt-6 sm:pt-8 md:pt-12 space-y-5 sm:space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[var(--border)] pb-5 sm:pb-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs text-[var(--ink-muted)] tracking-wider">
              家庭后台 · 主机连接、备份与恢复
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl md:text-4xl text-[var(--ink)]">
              家庭主机与数据管理
            </h1>
            <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
              平时家人只需停留在「父母日常」和「长辈相册」；给爷爷奶奶发专属只读链接（/?view=elder）即可自动隐藏编辑与管理入口。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
            <button
              type="button"
              onClick={() => void handleCopyElderLink()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-soft)] text-xs font-medium text-[var(--accent)] hover:opacity-85 cursor-pointer whitespace-nowrap"
            >
              {copiedElderLink ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>{copiedElderLink ? '已复制长辈链接' : '复制长辈专属只读链接'}</span>
            </button>
            {props.onStartFresh && (
              confirmFresh ? (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs">
                  <span>确定清空示例？</span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmFresh(false);
                      props.onStartFresh?.();
                    }}
                    className="font-semibold underline cursor-pointer"
                  >
                    确认清空
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmFresh(false)}
                    className="opacity-75 cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmFresh(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>清空示例，新建自家档案</span>
                </button>
              )
            )}
            <button
              type="button"
              onClick={props.onResetAllDemo}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>恢复示例数据</span>
            </button>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]"
          role="tablist"
          aria-label="家庭后台模块"
        >
          {(
            [
              { id: 'sync-backup', label: '主机连接与备份', icon: Database },
              {
                id: 'governance',
                label: '宝宝档案 · 回收站 · 记录',
                icon: Trash2,
                badge: props.trashItems.length || undefined,
              },
              { id: 'xiaomi', label: '小米 10 Pro 安装指引', icon: HardDrive },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`flex-1 min-w-fit inline-flex items-center justify-center gap-2 px-3.5 py-2 sm:py-2.5 rounded-lg text-xs md:text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-[var(--accent)]' : 'opacity-70'}`} />
                <span>{item.label}</span>
                {'badge' in item && item.badge ? (
                  <span className="font-mono text-xs text-[var(--accent)] tabular-nums">
                    ({item.badge})
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: Local SQLite Sync + Real 3-2-1 Backup & Restore */}
      {tab === 'sync-backup' && (
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 md:px-10 pt-6 sm:pt-8 space-y-6 sm:space-y-8">
          {props.lanServer && <LanServerPanel {...props.lanServer} />}
          <Suspense
            fallback={
              <div className="py-8 text-center text-xs text-[var(--ink-muted)]">
                正在加载备份加密模块…
              </div>
            }
          >
            <EncryptionLabSection
              getVaultSnapshot={props.getVaultSnapshot}
              onRestoreSnapshot={props.onRestoreSnapshot}
              onAudit={props.onAudit}
            />
          </Suspense>
        </div>
      )}

      {/* Tab 2: Baby Profile (Corrected Age) + Recycle Bin + Audit Logs */}
      {tab === 'governance' && (
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 md:px-10 pt-6 sm:pt-8 space-y-6 sm:space-y-8">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-6 space-y-5">
            <div className="space-y-1 border-b border-[var(--border)] pb-3">
              <h2 className="font-serif text-xl text-[var(--ink)] flex items-center gap-2">
                <Baby className="w-5 h-5 text-[var(--accent)]" />
                <span>宝宝基础档案与早产纠正月龄</span>
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">
                开启早产儿纠正月龄后，生长曲线、疫苗提醒与发育里程碑会自动按出生孕周差值（相对 40 周足月）提示对照。
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
              <div className="space-y-1">
                <label htmlFor="adm-name" className="text-xs text-[var(--ink-muted)]">小名</label>
                <input
                  id="adm-name"
                  type="text"
                  value={props.profile.nickname}
                  onChange={(e) => props.onChangeProfile({ ...props.profile, nickname: e.target.value })}
                  className="w-full px-3 py-2 text-base sm:text-sm rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="adm-birth" className="text-xs text-[var(--ink-muted)]">出生日期</label>
                <input
                  id="adm-birth"
                  type="date"
                  value={props.profile.birthDate}
                  onChange={(e) => props.onChangeProfile({ ...props.profile, birthDate: e.target.value })}
                  className="w-full px-3 py-2 text-base sm:text-sm font-mono rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="adm-sex" className="text-xs text-[var(--ink-muted)]">性别</label>
                <select
                  id="adm-sex"
                  value={props.profile.sex}
                  onChange={(e) =>
                    props.onChangeProfile({ ...props.profile, sex: e.target.value as 'boy' | 'girl' })
                  }
                  className="w-full px-3 py-2 text-base sm:text-sm rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)]"
                >
                  <option value="boy">男宝</option>
                  <option value="girl">女宝</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm text-[var(--ink)] pb-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={props.profile.isPremature}
                  onChange={(e) =>
                    props.onChangeProfile({
                      ...props.profile,
                      isPremature: e.target.checked,
                      gestationalWeeks: e.target.checked ? Math.min(36, props.profile.gestationalWeeks) : 39,
                    })
                  }
                  className="w-4 h-4 accent-[var(--accent)]"
                />
                <span>启用早产矫正</span>
              </label>
              <div className="space-y-1">
                <label htmlFor="adm-weeks" className="text-xs text-[var(--ink-muted)]">出生孕周</label>
                <input
                  id="adm-weeks"
                  type="number"
                  min={24}
                  max={40}
                  disabled={!props.profile.isPremature}
                  value={props.profile.gestationalWeeks}
                  onChange={(e) =>
                    props.onChangeProfile({
                      ...props.profile,
                      gestationalWeeks: Math.min(40, Math.max(24, Number(e.target.value) || 36)),
                    })
                  }
                  className="w-full px-3 py-2 text-base sm:text-sm font-mono tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] disabled:opacity-50"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
            <div className="lg:col-span-6 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-6 space-y-4">
              <div className="space-y-1 border-b border-[var(--border)] pb-3">
                <h2 className="font-serif text-xl text-[var(--ink)]">误删找回（保留 30 天）</h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  不小心删掉的照片或喂养记录都会暂存这里，随时可以一键恢复。
                </p>
              </div>
              {props.trashItems.length === 0 ? (
                <p className="text-sm text-[var(--ink-muted)] py-6 text-center">回收站目前为空。</p>
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {props.trashItems.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--ink)] truncate">{item.title}</p>
                        <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                          {item.deletedAt} · 剩余 {item.expiresInDays} 天
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => props.onRestoreTrash(item.id)}
                          className="px-2.5 py-1 rounded text-xs font-medium bg-[var(--accent-soft)] text-[var(--accent)] cursor-pointer"
                        >
                          恢复
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onPurgeTrash(item.id)}
                          className="px-2.5 py-1 rounded text-xs text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
                        >
                          清除
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-6 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-6 space-y-4">
              <div className="space-y-1 border-b border-[var(--border)] pb-3">
                <h2 className="font-serif text-xl text-[var(--ink)]">家庭操作记录</h2>
                <p className="text-xs text-[var(--ink-muted)]">记录什么时候修改了档案、备份导出或删改数据。</p>
              </div>
              <div className="divide-y divide-[var(--border)] max-h-[280px] overflow-y-auto">
                {props.auditLogs.slice(0, 20).map((log) => (
                  <div key={log.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="text-[var(--ink)] font-medium">
                        {log.action} · <span className="font-normal text-[var(--ink-muted)]">{log.detail}</span>
                      </p>
                    </div>
                    <span className="font-mono text-[var(--ink-muted)] tabular-nums shrink-0">
                      {log.timestamp}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Xiaomi 10 Pro deployment scripts & Tailscale HTTPS guide */}
      {tab === 'xiaomi' && (
        <Suspense
          fallback={
            <div className="py-12 text-center text-xs text-[var(--ink-muted)]">
              正在加载部署指引…
            </div>
          }
        >
          <XiaomiBlueprintSection
            checkedIds={props.checkedIds}
            onToggleCheck={props.onToggleCheck}
          />
        </Suspense>
      )}
    </div>
  );
}
