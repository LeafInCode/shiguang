import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import {
  BreastSide,
  CAREGIVER_OPTIONS,
  CareLogItem,
  CareLogType,
  DiaperAmount,
  SPITUP_KINDS,
  STOOL_COLORS,
  STOOL_TEXTURES,
  SpitupKind,
  StoolColor,
  StoolTexture,
  SupplementItem,
} from '../data/sandboxSeed';
import {
  addMinutesToDateTime,
  computeSessionSpan,
  getTodayLocalStr,
  nowHHMM,
} from '../utils/dateLocal';
import { useDialogA11y } from '../utils/useDialogA11y';
import { CARE_VISUALS } from './CareTimeline';

type DiaperKind = '湿' | '大便' | '混合';

interface CareLogEditorSheetProps {
  initial?: CareLogItem | null; // null/undefined = backfill new record
  defaultDate?: string;
  defaultType?: CareLogType;
  defaultCaregiver?: string;
  supplements: SupplementItem[];
  onSave: (item: CareLogItem, isEdit: boolean) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

function detectDiaperKind(summary: string): DiaperKind {
  if (summary.includes('混合')) return '混合';
  if (summary.includes('大便')) return '大便';
  return '湿';
}

export function CareLogEditorSheet({
  initial,
  defaultDate,
  defaultType = 'formula',
  defaultCaregiver = '妈妈',
  supplements,
  onSave,
  onDelete,
  onClose,
}: CareLogEditorSheetProps) {
  useDialogA11y(onClose);
  const isEdit = Boolean(initial);
  const initialDate = initial?.date || defaultDate || getTodayLocalStr();
  const initialStart = initial?.timestamp || nowHHMM();
  const initialDuration =
    initial?.type === 'breast' || initial?.type === 'sleep'
      ? initial.valueNum ?? (initial.type === 'sleep' ? 60 : 12)
      : 12;
  const initialSpanEnd = initial?.endTimestamp
    ? { date: initial.endDate || initialDate, time: initial.endTimestamp }
    : addMinutesToDateTime(initialDate, initialStart, initialDuration);

  const [type, setType] = useState<CareLogType>(initial?.type ?? defaultType);
  const [date, setDate] = useState<string>(initialDate);
  const [timestamp, setTimestamp] = useState<string>(initialStart);
  const [endTimestamp, setEndTimestamp] = useState<string>(initialSpanEnd.time);
  const [formulaMl, setFormulaMl] = useState<number>(
    initial?.type === 'formula' ? initial.valueNum ?? 120 : 120
  );
  const [breastSide, setBreastSide] = useState<BreastSide>(initial?.breastSide ?? 'left');
  const [durationMin, setDurationMin] = useState<number>(initialDuration);
  const [diaperKind, setDiaperKind] = useState<DiaperKind>(
    initial?.type === 'diaper' ? detectDiaperKind(initial.summary) : '湿'
  );
  const [diaperAmount, setDiaperAmount] = useState<DiaperAmount>(initial?.diaperAmount ?? '中');
  const [stoolColor, setStoolColor] = useState<StoolColor | ''>(initial?.stoolColor ?? '金黄');
  const [stoolTexture, setStoolTexture] = useState<StoolTexture | ''>(initial?.stoolTexture ?? '糊状');
  const [spitupKind, setSpitupKind] = useState<SpitupKind>(initial?.spitupKind ?? '轻微溢奶');
  const [caregiver, setCaregiver] = useState<string>(initial?.caregiver ?? defaultCaregiver);
  const [supplementId, setSupplementId] = useState<string>(
    initial?.supplementId ?? supplements[0]?.id ?? ''
  );
  const [note, setNote] = useState<string>(initial?.note ?? '');

  function updateDurationAndSyncEnd(mins: number) {
    const clean = Math.max(1, Math.min(900, Math.round(mins) || 1));
    setDurationMin(clean);
    const nextEnd = addMinutesToDateTime(date, timestamp, clean);
    setEndTimestamp(nextEnd.time);
  }

  function updateStartTime(nextStart: string) {
    setTimestamp(nextStart);
    if (type === 'sleep' || type === 'breast') {
      const nextEnd = addMinutesToDateTime(date, nextStart, durationMin);
      setEndTimestamp(nextEnd.time);
    }
  }

  function updateEndTime(nextEnd: string) {
    setEndTimestamp(nextEnd);
    if (timestamp && nextEnd) {
      const span = computeSessionSpan(date, timestamp, nextEnd);
      setDurationMin(Math.min(900, span.minutes));
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedNote = note.trim() || undefined;
    const base: CareLogItem = {
      id: initial?.id ?? `care-${Date.now()}`,
      date,
      type,
      timestamp,
      summary: '',
      detail: isEdit ? '已编辑更新' : '事后补记',
      caregiver: caregiver || undefined,
      note: trimmedNote,
    };

    if (type === 'formula') {
      const ml = Math.max(5, Math.min(500, Math.round(formulaMl) || 120));
      base.summary = `配方奶 ${ml} ml`;
      base.valueNum = ml;
      base.detail = isEdit ? '瓶喂 · 已修订' : '瓶喂补记';
    } else if (type === 'breast') {
      const mins = Math.max(1, Math.min(180, Math.round(durationMin) || 10));
      const span = computeSessionSpan(date, timestamp, endTimestamp || timestamp);
      const sideLabel = breastSide === 'left' ? '左侧' : breastSide === 'right' ? '右侧' : '双侧';
      base.summary = `亲喂 · ${sideLabel} ${mins} 分钟`;
      base.valueNum = mins;
      base.breastSide = breastSide;
      base.endTimestamp = endTimestamp || undefined;
      if (span.endDate !== date) base.endDate = span.endDate;
      base.detail = isEdit ? '亲喂 · 已修订' : '亲喂补记';
    } else if (type === 'sleep') {
      const mins = Math.max(1, Math.min(900, Math.round(durationMin) || 60));
      const computedEnd = endTimestamp
        ? computeSessionSpan(date, timestamp, endTimestamp)
        : { minutes: mins, endDate: addMinutesToDateTime(date, timestamp, mins).date };
      const finalEndTime = endTimestamp || addMinutesToDateTime(date, timestamp, mins).time;
      base.summary =
        mins >= 60
          ? `睡眠 ${Math.floor(mins / 60)} 小时 ${mins % 60} 分`
          : `小睡 ${mins} 分钟`;
      base.valueNum = mins;
      base.endTimestamp = finalEndTime;
      if (computedEnd.endDate !== date) base.endDate = computedEnd.endDate;
      base.detail =
        computedEnd.endDate !== date
          ? `跨夜 ${timestamp}–次日 ${finalEndTime}`
          : `起止 ${timestamp}–${finalEndTime}`;
    } else if (type === 'diaper') {
      const hasStool = diaperKind === '大便' || diaperKind === '混合';
      const stoolSuffix =
        hasStool && (stoolColor || stoolTexture) ? ` · ${stoolColor || ''}${stoolTexture || ''}` : '';
      base.summary = `换尿片 · ${diaperKind} · ${diaperAmount}量${stoolSuffix}`;
      base.diaperAmount = diaperAmount;
      base.stoolColor = hasStool && stoolColor ? stoolColor : undefined;
      base.stoolTexture = hasStool && stoolTexture ? stoolTexture : undefined;
      base.detail = isEdit ? '护理 · 已修订' : '护理补记';
    } else if (type === 'spitup') {
      base.summary = `吐奶/拍嗝 · ${spitupKind}`;
      base.spitupKind = spitupKind;
      base.detail = isEdit ? '喂后观察 · 已修订' : '喂后观察补记';
    } else {
      const sup = supplements.find((s) => s.id === supplementId) ?? supplements[0];
      const supName = sup?.name ?? '维生素 AD';
      const supDose = sup?.dose ?? '1 粒';
      base.summary = `${supName} · ${supDose}`;
      base.supplementId = sup?.id;
      base.detail = isEdit ? '营养补充 · 已修订' : '营养补充补记';
    }

    onSave(base, isEdit);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? '编辑照护记录' : '事后补记'}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[440px] max-h-[92dvh] sm:max-h-none sm:h-full rounded-t-2xl sm:rounded-none bg-[var(--canvas)] border-t sm:border-t-0 sm:border-l border-[var(--border)] flex flex-col shadow-2xl overflow-hidden pb-safe sm:pb-0"
      >
        <div className="sm:hidden flex justify-center pt-2.5">
          <span className="w-9 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>
        <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h2 className="font-serif text-xl text-[var(--ink)]">
              {isEdit ? '编辑记录' : '事后补记'}
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              {isEdit ? '修改时间、数值或补充观察备注' : '选好时间补上漏记的照护流水'}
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
          {/* Category selector */}
          <div className="space-y-2">
            <p className="text-xs text-[var(--ink-secondary)]">记录类型</p>
            <div className="flex flex-wrap gap-2">
              {(['breast', 'formula', 'diaper', 'sleep', 'supplement', 'spitup'] as CareLogType[]).map((t) => {
                const v = CARE_VISUALS[t];
                const Icon = v.icon;
                const active = type === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setType(t)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                      active
                        ? `${v.dotBg} text-white`
                        : `${v.softBg} ${v.textColor} hover:opacity-85`
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{v.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date & Time */}
          <div className="grid grid-cols-2 gap-3.5">
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">
                {type === 'sleep' ? '入睡日期' : '日期'}
              </span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">
                {type === 'sleep' ? '入睡时间' : type === 'breast' ? '开始时间' : '时间'}
              </span>
              <input
                type="time"
                value={timestamp}
                onChange={(e) => updateStartTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
          </div>

          {(type === 'sleep' || type === 'breast') && (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-[var(--surface-muted)]/60 px-3 py-2.5 text-xs">
              <span className="text-[var(--ink-secondary)] shrink-0">
                {type === 'sleep' ? '醒来时间' : '结束时间'}
                {endTimestamp && endTimestamp < timestamp ? '（次日）' : ''}
              </span>
              <input
                type="time"
                value={endTimestamp}
                onChange={(e) => updateEndTime(e.target.value)}
                className="px-2.5 py-1 rounded-md bg-[var(--surface)] border border-[var(--border)] text-sm font-mono tabular-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          )}

          {/* Type-specific inputs */}
          {type === 'formula' && (
            <div className="space-y-3">
              <p className="text-xs text-[var(--ink-secondary)]">实喝奶量 (ml)</p>
              <div className="flex flex-wrap gap-1.5">
                {[60, 90, 120, 150, 180].map((ml) => (
                  <button
                    key={ml}
                    type="button"
                    onClick={() => setFormulaMl(ml)}
                    className={`px-3 py-1 rounded-full text-xs font-mono tabular-nums cursor-pointer ${
                      formulaMl === ml
                        ? `${CARE_VISUALS.formula.dotBg} text-white`
                        : 'bg-[var(--surface-muted)] text-[var(--ink)]'
                    }`}
                  >
                    {ml}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFormulaMl((v) => Math.max(10, v - 10))}
                  className="px-3 py-1.5 rounded-lg bg-[var(--surface-muted)] text-xs font-mono text-[var(--ink)] cursor-pointer"
                >
                  −10
                </button>
                <input
                  type="number"
                  min={5}
                  max={500}
                  step={5}
                  value={formulaMl}
                  onChange={(e) => setFormulaMl(Number(e.target.value))}
                  className="w-24 px-3 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] text-center"
                />
                <span className="text-xs text-[var(--ink-muted)]">ml</span>
                <button
                  type="button"
                  onClick={() => setFormulaMl((v) => Math.min(500, v + 10))}
                  className="px-3 py-1.5 rounded-lg bg-[var(--surface-muted)] text-xs font-mono text-[var(--ink)] cursor-pointer"
                >
                  +10
                </button>
              </div>
            </div>
          )}

          {type === 'breast' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs text-[var(--ink-secondary)]">亲喂侧别</p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'left', label: '左侧' },
                      { id: 'right', label: '右侧' },
                      { id: 'both', label: '双侧' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setBreastSide(s.id)}
                      className={`py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                        breastSide === s.id
                          ? `${CARE_VISUALS.breast.dotBg} text-white`
                          : `${CARE_VISUALS.breast.softBg} ${CARE_VISUALS.breast.textColor}`
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="block space-y-1.5 text-xs">
                <span className="text-[var(--ink-secondary)]">时长（分钟）</span>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={durationMin}
                  onChange={(e) => updateDurationAndSyncEnd(Number(e.target.value))}
                  className="w-28 px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)]"
                />
              </label>
            </div>
          )}

          {type === 'sleep' && (
            <div className="space-y-2.5">
              <p className="text-xs text-[var(--ink-secondary)]">睡眠时长（分钟）</p>
              <div className="flex flex-wrap gap-1.5">
                {[30, 45, 60, 90, 120, 180].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => updateDurationAndSyncEnd(m)}
                    className={`px-3 py-1 rounded-full text-xs font-mono tabular-nums cursor-pointer ${
                      durationMin === m
                        ? `${CARE_VISUALS.sleep.dotBg} text-white`
                        : 'bg-[var(--surface-muted)] text-[var(--ink)]'
                    }`}
                  >
                    {m >= 60 ? `${m / 60}h` : `${m}m`}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={900}
                  value={durationMin}
                  onChange={(e) => updateDurationAndSyncEnd(Number(e.target.value))}
                  className="w-24 px-3 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] text-center"
                />
                <span className="text-xs text-[var(--ink-muted)]">
                  分钟（约 {(Math.max(0, durationMin) / 60).toFixed(1)} 小时）
                </span>
              </div>
            </div>
          )}

          {type === 'diaper' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs text-[var(--ink-secondary)]">类型</p>
                <div className="grid grid-cols-3 gap-2">
                  {(['湿', '大便', '混合'] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setDiaperKind(kind)}
                      className={`py-2 rounded-lg text-xs font-medium cursor-pointer ${
                        diaperKind === kind
                          ? `${CARE_VISUALS.diaper.dotBg} text-white`
                          : `${CARE_VISUALS.diaper.softBg} ${CARE_VISUALS.diaper.textColor}`
                      }`}
                    >
                      {kind}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-xs text-[var(--ink-secondary)]">量级</p>
                <div className="grid grid-cols-3 gap-2">
                  {(['少', '中', '大'] as const).map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setDiaperAmount(amt)}
                      className={`py-2 rounded-lg text-xs font-medium cursor-pointer ${
                        diaperAmount === amt
                          ? `${CARE_VISUALS.diaper.dotBg} text-white`
                          : 'bg-[var(--surface-muted)] text-[var(--ink)]'
                      }`}
                    >
                      {amt}量
                    </button>
                  ))}
                </div>
              </div>
              {(diaperKind === '大便' || diaperKind === '混合') && (
                <div className="space-y-3 pt-1">
                  <div className="space-y-1.5">
                    <p className="text-xs text-[var(--ink-secondary)]">大便颜色</p>
                    <div className="flex flex-wrap gap-1.5">
                      {STOOL_COLORS.map((c) => {
                        const active = stoolColor === c.value;
                        return (
                          <button
                            key={c.value}
                            type="button"
                            onClick={() => setStoolColor(active ? '' : c.value)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs cursor-pointer ${
                              active
                                ? 'bg-[var(--ink)] text-[var(--canvas)] font-medium'
                                : 'bg-[var(--surface-muted)] text-[var(--ink)]'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-black/10"
                              style={{ backgroundColor: c.swatch }}
                            />
                            <span>{c.value}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-xs text-[var(--ink-secondary)]">大便性状</p>
                    <div className="flex flex-wrap gap-1.5">
                      {STOOL_TEXTURES.map((tex) => {
                        const active = stoolTexture === tex;
                        return (
                          <button
                            key={tex}
                            type="button"
                            onClick={() => setStoolTexture(active ? '' : tex)}
                            className={`px-2.5 py-1 rounded-full text-xs cursor-pointer ${
                              active
                                ? `${CARE_VISUALS.diaper.dotBg} text-white font-medium`
                                : 'bg-[var(--surface-muted)] text-[var(--ink)]'
                            }`}
                          >
                            {tex}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {(stoolColor === '偏白/灰' || stoolColor === '带血丝') && (
                    <p className="text-[11px] text-[var(--danger)]">
                      提示：异常便色建议拍照留存并及时咨询儿科医生。
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {type === 'spitup' && (
            <div className="space-y-2.5">
              <p className="text-xs text-[var(--ink-secondary)]">喂后情况</p>
              <div className="grid grid-cols-2 gap-2">
                {SPITUP_KINDS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setSpitupKind(item.value)}
                    className={`px-3 py-2.5 rounded-xl text-left cursor-pointer transition-colors ${
                      spitupKind === item.value
                        ? item.alert
                          ? 'bg-[var(--danger)] text-white'
                          : `${CARE_VISUALS.spitup.dotBg} text-white`
                        : item.alert
                          ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                          : `${CARE_VISUALS.spitup.softBg} ${CARE_VISUALS.spitup.textColor}`
                    }`}
                  >
                    <p className="text-xs font-semibold">{item.value}</p>
                    <p className="text-[11px] opacity-80 mt-0.5">{item.desc}</p>
                  </button>
                ))}
              </div>
              {spitupKind === '喷射性吐奶' && (
                <p className="text-[11px] text-[var(--danger)]">
                  提示：喷射性吐奶若反复出现，建议及时就医评估。
                </p>
              )}
            </div>
          )}

          {type === 'supplement' && (
            <div className="space-y-2">
              <p className="text-xs text-[var(--ink-secondary)]">选择营养补剂</p>
              <div className="flex flex-wrap gap-2">
                {supplements.map((sup) => (
                  <button
                    key={sup.id}
                    type="button"
                    onClick={() => setSupplementId(sup.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer ${
                      supplementId === sup.id
                        ? `${CARE_VISUALS.supplement.dotBg} text-white`
                        : `${CARE_VISUALS.supplement.softBg} ${CARE_VISUALS.supplement.textColor}`
                    }`}
                  >
                    {sup.name} · {sup.dose}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Caregiver attribution */}
          <div className="space-y-2">
            <p className="text-xs text-[var(--ink-secondary)]">看护人</p>
            <div className="flex flex-wrap gap-1.5">
              {CAREGIVER_OPTIONS.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setCaregiver(name)}
                  className={`px-3 py-1 rounded-full text-xs cursor-pointer transition-colors ${
                    caregiver === name
                      ? 'bg-[var(--ink)] text-[var(--canvas)] font-medium'
                      : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>

          {/* Note */}
          <label className="block space-y-1.5 text-xs">
            <span className="text-[var(--ink-secondary)]">备注（选填）</span>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：吐奶一口、剩 20ml、金黄糊状、拍嗝顺利..."
              className="w-full px-3 py-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
            />
          </label>

          {/* Actions */}
          <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between gap-3">
            {isEdit && initial && onDelete ? (
              <button
                type="button"
                onClick={() => {
                  onDelete(initial.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1 text-xs text-[var(--danger)] hover:opacity-80 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>删除记录</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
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
                {isEdit ? '保存修改' : '添加记录'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
