import { useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { BabyProfile } from '../data/domainTypes';
import { useDialogA11y } from '../utils/useDialogA11y';

interface BabyProfileSheetProps {
  profile: BabyProfile;
  onSave: (next: BabyProfile) => void;
  onClose: () => void;
}

function resizeAvatarToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        // Center-crop square to strip EXIF metadata and keep localStorage lean
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function BabyProfileSheet({ profile, onSave, onClose }: BabyProfileSheetProps) {
  useDialogA11y(onClose);
  const [draft, setDraft] = useState<BabyProfile>({ ...profile });
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeAvatarToDataUrl(file);
      setDraft((prev) => ({ ...prev, avatarDataUrl: dataUrl }));
      setError('');
    } catch {
      setError('图片读取失败，请换一张 JPG/PNG 照片');
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.nickname.trim()) {
      setError('请填写宝宝小名');
      return;
    }
    if (!draft.birthDate) {
      setError('请选择出生日期');
      return;
    }
    onSave({
      ...draft,
      nickname: draft.nickname.trim(),
      fullName: draft.fullName?.trim() || undefined,
      bloodType: draft.bloodType?.trim() || undefined,
      allergies: draft.allergies?.trim() || undefined,
    });
    onClose();
  }

  const monogram = (draft.nickname || '宝').slice(0, 1);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="编辑宝宝档案"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[440px] max-h-[92dvh] sm:max-h-none sm:h-full rounded-t-2xl sm:rounded-none bg-[var(--canvas)] border-t sm:border-t-0 sm:border-l border-[var(--border)] flex flex-col shadow-2xl overflow-hidden pb-safe sm:pb-0"
      >
        <div className="sm:hidden flex justify-center pt-2.5">
          <span className="w-9 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>
        <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h2 className="font-serif text-xl text-[var(--ink)]">宝宝档案</h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              所有信息与头像仅保存在本机浏览器，自动抹除照片 EXIF
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="min-w-[40px] min-h-[40px] -mr-2 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {/* Avatar */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="relative w-16 h-16 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center overflow-hidden shrink-0 cursor-pointer group"
              aria-label="更换宝宝头像"
            >
              {draft.avatarDataUrl ? (
                <img
                  src={draft.avatarDataUrl}
                  alt={draft.nickname}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-serif text-2xl font-medium">{monogram}</span>
              )}
              <span className="absolute inset-0 bg-black/35 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <Camera className="w-4 h-4" />
              </span>
            </button>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                {draft.avatarDataUrl ? '更换头像' : '上传头像'}
              </button>
              {draft.avatarDataUrl && (
                <button
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, avatarDataUrl: undefined }))}
                  className="ml-3 text-xs text-[var(--ink-muted)] hover:text-[var(--danger)] cursor-pointer"
                >
                  移除
                </button>
              )}
              <p className="text-[11px] text-[var(--ink-muted)]">本地居中裁剪至 256×256</p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              className="hidden"
            />
          </div>

          {/* Names */}
          <div className="grid grid-cols-2 gap-3.5">
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">小名 / 昵称 *</span>
              <input
                type="text"
                value={draft.nickname}
                onChange={(e) => setDraft({ ...draft, nickname: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">大名（选填）</span>
              <input
                type="text"
                value={draft.fullName ?? ''}
                onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                placeholder="例如 林致禾"
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
          </div>

          {/* Sex & Blood type */}
          <div className="grid grid-cols-2 gap-3.5">
            <div className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">性别</span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { value: 'boy', label: '男宝' },
                    { value: 'girl', label: '女宝' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setDraft({ ...draft, sex: opt.value })}
                    className={`py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                      draft.sex === opt.value
                        ? 'bg-[var(--ink)] text-[var(--canvas)]'
                        : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">血型</span>
              <select
                value={draft.bloodType ?? ''}
                onChange={(e) => setDraft({ ...draft, bloodType: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="">暂未记录</option>
                <option value="A">A 型</option>
                <option value="B">B 型</option>
                <option value="O">O 型</option>
                <option value="AB">AB 型</option>
              </select>
            </label>
          </div>

          {/* Birth date & time */}
          <div className="grid grid-cols-2 gap-3.5">
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">出生日期 *</span>
              <input
                type="date"
                value={draft.birthDate}
                onChange={(e) => setDraft({ ...draft, birthDate: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">出生时刻</span>
              <input
                type="time"
                value={draft.birthTime ?? ''}
                onChange={(e) => setDraft({ ...draft, birthTime: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
          </div>

          {/* Birth measurements */}
          <div className="space-y-2">
            <p className="text-xs text-[var(--ink-secondary)]">出生体格（选填）</p>
            <div className="grid grid-cols-3 gap-2.5">
              <label className="space-y-1 text-[11px] text-[var(--ink-muted)]">
                <span>体重 (kg)</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.5"
                  max="8"
                  value={draft.birthWeightKg ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      birthWeightKg: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  placeholder="3.25"
                  className="w-full px-2.5 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </label>
              <label className="space-y-1 text-[11px] text-[var(--ink-muted)]">
                <span>身长 (cm)</span>
                <input
                  type="number"
                  step="0.5"
                  min="30"
                  max="65"
                  value={draft.birthHeightCm ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      birthHeightCm: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  placeholder="50"
                  className="w-full px-2.5 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </label>
              <label className="space-y-1 text-[11px] text-[var(--ink-muted)]">
                <span>头围 (cm)</span>
                <input
                  type="number"
                  step="0.1"
                  min="20"
                  max="45"
                  value={draft.birthHeadCm ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      birthHeadCm: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  placeholder="34"
                  className="w-full px-2.5 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </label>
            </div>
          </div>

          {/* Allergies */}
          <label className="block space-y-1.5 text-xs">
            <span className="text-[var(--ink-secondary)]">过敏史 / 特别提示</span>
            <input
              type="text"
              value={draft.allergies ?? ''}
              onChange={(e) => setDraft({ ...draft, allergies: e.target.value })}
              placeholder="例如：暂无已知过敏，或牛奶蛋白过敏"
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          {/* Premature toggle */}
          <div className="pt-2 border-t border-[var(--border)] space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-medium text-[var(--ink)]">早产儿矫正胎龄</p>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  开启后生长曲线与发育窗口自动按矫正日龄参考
                </p>
              </div>
              <input
                type="checkbox"
                checked={draft.isPremature}
                onChange={(e) => setDraft({ ...draft, isPremature: e.target.checked })}
                className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
              />
            </label>
            {draft.isPremature && (
              <label className="flex items-center justify-between gap-3 text-xs">
                <span className="text-[var(--ink-secondary)]">出生孕周</span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="24"
                    max="39"
                    value={draft.gestationalWeeks}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        gestationalWeeks: Math.min(39, Math.max(24, Number(e.target.value) || 36)),
                      })
                    }
                    className="w-20 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] text-center"
                  />
                  <span className="text-[var(--ink-muted)]">周</span>
                </div>
              </label>
            )}
          </div>

          {error && <p className="text-xs text-[var(--danger)]">{error}</p>}

          <div className="pt-3 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-muted)] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium cursor-pointer hover:opacity-90"
            >
              保存档案
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
