import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, KeyRound, Upload } from 'lucide-react';
import {
  EncryptedVaultBackup,
  exportEncryptedVault,
  importEncryptedVault,
} from '../utils/vaultCrypto';

interface EncryptionLabSectionProps {
  getVaultSnapshot: () => unknown | Promise<unknown>;
  onRestoreSnapshot: (data: unknown) => void;
  onAudit: (action: string, detail: string) => void;
}

export function EncryptionLabSection({
  getVaultSnapshot,
  onRestoreSnapshot,
  onAudit,
}: EncryptionLabSectionProps) {
  const [backupPass, setBackupPass] = useState('');
  const [restorePass, setRestorePass] = useState('');
  const [backupStatus, setBackupStatus] = useState('');
  const [backupError, setBackupError] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);

  function downloadBlob(content: string, filename: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleExportOpenJson() {
    setBackupError('');
    setBackupStatus('');
    setBackupBusy(true);
    try {
      const snapshot = await getVaultSnapshot();
      downloadBlob(
        JSON.stringify(snapshot, null, 2),
        `shiguang-open-export-${new Date().toISOString().slice(0, 10)}.json`,
        'application/json;charset=utf-8'
      );
      setBackupStatus('已导出开放格式 JSON（不绑定本软件，可永久查阅或迁移）。');
      onAudit('导出开放 JSON', '用于 3-2-1 备份与跨软件迁移');
    } catch {
      setBackupError('导出失败，请检查与家庭主机的连接。');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleExportEncryptedVault() {
    if (backupPass.trim().length < 6) {
      setBackupError('加密备份口令至少需要 6 位字符，请勿留空或使用简单数字。');
      return;
    }
    setBackupError('');
    setBackupStatus('');
    setBackupBusy(true);
    try {
      const snapshot = await getVaultSnapshot();
      const encrypted = await exportEncryptedVault(snapshot, backupPass.trim());
      downloadBlob(
        JSON.stringify(encrypted, null, 2),
        `shiguang-backup-${new Date().toISOString().slice(0, 10)}.vault.json`,
        'application/json;charset=utf-8'
      );
      setBackupStatus(
        `已生成 AES-256-GCM 加密备份包（指纹 ${encrypted.envelope.dekFingerprint}），可存入移动硬盘或网盘冷备。`
      );
      setBackupPass('');
      onAudit('导出加密备份包', `信封指纹 ${encrypted.envelope.dekFingerprint}`);
    } catch {
      setBackupError('加密导出失败，请确认当前处于 HTTPS 或本地服务环境。');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleRestoreFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError('');
    setBackupStatus('');
    setBackupBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;

      if (parsed && parsed.format === 'shiguang-vault') {
        if (!restorePass.trim()) {
          setBackupError('这是加密备份包（.vault.json），请先在上方输入解密口令再选择文件。');
          return;
        }
        const restored = await importEncryptedVault<unknown>(
          parsed as unknown as EncryptedVaultBackup,
          restorePass.trim()
        );
        onRestoreSnapshot(restored);
        setRestorePass('');
        setBackupStatus(
          `恢复成功：已解密 ${file.name} 并还原家庭记录与宝宝档案。`
        );
        onAudit('恢复加密备份', `成功解密还原 ${file.name}`);
        return;
      }

      if (
        parsed &&
        typeof parsed === 'object' &&
        (parsed.profile || Array.isArray(parsed.careLogs) || Array.isArray(parsed.timeline))
      ) {
        onRestoreSnapshot(parsed);
        setBackupStatus(`恢复成功：已导入开放 JSON 备份（${file.name}）。`);
        onAudit('恢复开放 JSON 备份', `成功导入 ${file.name}`);
        return;
      }

      setBackupError('文件格式不匹配，请选择由本系统导出的 .vault.json 或开放 .json 备份文件。');
    } catch {
      setBackupError('恢复失败：备份口令不正确或文件内容已损坏。');
    } finally {
      setBackupBusy(false);
      e.target.value = '';
    }
  }

  return (
    <section
      id="backup"
      className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-6 space-y-6"
    >
      <div className="space-y-1 border-b border-[var(--border)] pb-4">
        <h2 className="font-serif text-xl text-[var(--ink)] flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-[var(--accent)]" />
          <span>打包备份与恢复（防手机损坏）</span>
        </h2>
        <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
          网页导出的 <code className="font-mono">.vault.json</code> / <code className="font-mono">.json</code> 仅包含文字照护流水、生长曲线与相册索引（不含硬盘里的原图与视频文件）；含全部照片视频的整盘冷备，请在小米主机执行{' '}
          <code className="font-mono text-[11px] bg-[var(--surface-muted)] px-1.5 py-0.5 rounded">bash deploy/backup-321.sh</code>。
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8 items-start">
        {/* Export */}
        <div className="space-y-4">
          <div className="space-y-1">
            <h3 className="font-serif text-lg text-[var(--ink)]">把数据打包存到电脑 / 硬盘</h3>
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              导出加密包适合存网盘或 U 盘（需口令才能打开）；导出通用文件不依赖本软件也能打开阅读。
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="bk-pass" className="text-xs text-[var(--ink-secondary)]">
              设置打包口令（仅导出 .vault.json 加密包时需要）
            </label>
            <input
              id="bk-pass"
              type="password"
              autoComplete="new-password"
              value={backupPass}
              onChange={(e) => setBackupPass(e.target.value)}
              placeholder="输入至少 6 位口令"
              className="w-full px-3 py-2 text-base sm:text-sm font-mono rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)]"
            />
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={backupBusy}
              onClick={handleExportEncryptedVault}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-medium hover:bg-[var(--accent-hover)] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出加密备份 (.vault.json)</span>
            </button>
            <button
              type="button"
              onClick={handleExportOpenJson}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[var(--border-strong)] text-[var(--ink)] text-xs font-medium hover:bg-[var(--surface-muted)] cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出通用文件 (.json)</span>
            </button>
          </div>
        </div>

        {/* Restore */}
        <div className="space-y-4">
          <div className="space-y-1">
            <h3 className="font-serif text-lg text-[var(--ink)]">从备份文件恢复</h3>
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              换新手机或重装后，选回之前导出的备份文件即可还原全部记录；若已连上小米主机，恢复后会自动同步存盘。
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="rs-pass" className="text-xs text-[var(--ink-secondary)]">
              解锁口令（恢复 .vault.json 时填写；通用 .json 文件可留空）
            </label>
            <input
              id="rs-pass"
              type="password"
              autoComplete="off"
              value={restorePass}
              onChange={(e) => setRestorePass(e.target.value)}
              placeholder="输入对应加密备份的口令"
              className="w-full px-3 py-2 text-base sm:text-sm font-mono rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)]"
            />
          </div>

          <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-muted)]/60 hover:bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink)] cursor-pointer whitespace-nowrap">
            <Upload className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>{backupBusy ? '正在还原...' : '选择备份文件并还原'}</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleRestoreFile}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {backupStatus && (
        <div className="flex items-start gap-2 p-3.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{backupStatus}</span>
        </div>
      )}
      {backupError && (
        <div className="flex items-start gap-2 p-3.5 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{backupError}</span>
        </div>
      )}
    </section>
  );
}
