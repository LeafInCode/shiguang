import React, { useMemo, useState } from 'react';
import { Pencil, Trash2, X } from 'lucide-react';
import { BabyProfile, calculateAgeInfo } from '../data/domainTypes';
import { getTodayLocalStr } from '../utils/dateLocal';
import { GrowthRecord } from '../data/sandboxSeed';
import {
  BabySex,
  describeGrowthBand,
  estimateZScoreAndPercentile,
  GrowthMetric,
  METRIC_META,
  WHO_STANDARDS,
} from '../data/whoGrowthData';

interface GrowthCurveSandboxProps {
  profile: BabyProfile;
  records: GrowthRecord[];
  canWrite: boolean;
  canDelete: boolean;
  onAddRecord: (record: GrowthRecord) => void;
  onUpdateRecord?: (record: GrowthRecord) => void;
  onDeleteRecord: (id: string) => void;
}

function parseLocalYmd(ymd: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return null;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function calcMonthFromDate(birthDate: string, visitDate: string): number | null {
  const b = parseLocalYmd(birthDate);
  const v = parseLocalYmd(visitDate);
  if (!b || !v) return null;
  const diffDays = (v.getTime() - b.getTime()) / 86400000;
  return Math.max(0, Math.round((diffDays / 30.4375) * 10) / 10);
}

export function GrowthCurveSandbox({
  profile,
  records,
  canWrite,
  canDelete,
  onAddRecord,
  onUpdateRecord,
  onDeleteRecord,
}: GrowthCurveSandboxProps) {
  const initialDate = getTodayLocalStr();
  const initialMonth = calcMonthFromDate(profile.birthDate, initialDate);

  const [sexOverride, setSexOverride] = useState<BabySex | null>(null);
  const [metric, setMetric] = useState<GrowthMetric>('weight');
  const [useCorrectedAge, setUseCorrectedAge] = useState<boolean>(profile.isPremature);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dateInput, setDateInput] = useState<string>(initialDate);
  const [monthInput, setMonthInput] = useState<string>(
    initialMonth !== null ? String(initialMonth) : '0'
  );
  const [weightInput, setWeightInput] = useState<string>('');
  const [heightInput, setHeightInput] = useState<string>('');
  const [headInput, setHeadInput] = useState<string>('');
  const [noteInput, setNoteInput] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState('');

  const sex: BabySex = sexOverride ?? profile.sex;
  const ageInfo = useMemo(() => calculateAgeInfo(profile), [profile]);
  const correctionMonths = useCorrectedAge && profile.isPremature
    ? Number((ageInfo.correctionDays / 30.4375).toFixed(2))
    : 0;

  const meta = METRIC_META[metric];
  const standardPoints = WHO_STANDARDS[sex][metric];

  const plottedRecords = useMemo(
    () =>
      [...records]
        .filter((r) => typeof r[metric] === 'number')
        .map((r) => ({
          ...r,
          effectiveMonth: Math.max(0, Number((r.month - correctionMonths).toFixed(2))),
        }))
        .sort((a, b) => a.effectiveMonth - b.effectiveMonth),
    [records, metric, correctionMonths]
  );

  // SVG chart dimensions
  const width = 680;
  const height = 340;
  const pad = { top: 24, right: 44, bottom: 38, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const yMin = useMemo(() => {
    const vals = [
      ...standardPoints.map((p) => p.p3),
      ...plottedRecords.map((r) => r[metric] as number),
    ];
    return Math.floor(Math.min(...vals) - 1);
  }, [standardPoints, plottedRecords, metric]);

  const yMax = useMemo(() => {
    const vals = [
      ...standardPoints.map((p) => p.p97),
      ...plottedRecords.map((r) => r[metric] as number),
    ];
    return Math.ceil(Math.max(...vals) + 1);
  }, [standardPoints, plottedRecords, metric]);

  const xScale = (month: number) => pad.left + (Math.min(12, Math.max(0, month)) / 12) * plotW;
  const yScale = (val: number) => pad.top + ((yMax - val) / (yMax - yMin)) * plotH;

  const buildPath = (key: 'p3' | 'p15' | 'p50' | 'p85' | 'p97') =>
    standardPoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(p.month).toFixed(1)} ${yScale(p[key]).toFixed(1)}`)
      .join(' ');

  const buildBandPath = (upper: 'p85' | 'p97', lower: 'p15' | 'p3') => {
    const top = standardPoints.map(
      (p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(p.month).toFixed(1)} ${yScale(p[upper]).toFixed(1)}`
    );
    const bot = [...standardPoints]
      .reverse()
      .map((p) => `L ${xScale(p.month).toFixed(1)} ${yScale(p[lower]).toFixed(1)}`);
    return `${top.join(' ')} ${bot.join(' ')} Z`;
  };

  const babyPath = plottedRecords
    .map(
      (r, i) =>
        `${i === 0 ? 'M' : 'L'} ${xScale(r.effectiveMonth).toFixed(1)} ${yScale(r[metric] as number).toFixed(1)}`
    )
    .join(' ');

  const latestRecord = plottedRecords[plottedRecords.length - 1];
  const latestComment = latestRecord
    ? describeGrowthBand(standardPoints, latestRecord.effectiveMonth, latestRecord[metric] as number)
    : '暂无测量数据';

  const latestLms = latestRecord
    ? estimateZScoreAndPercentile(
        standardPoints,
        latestRecord.effectiveMonth,
        latestRecord[metric] as number
      )
    : null;

  function resetForm() {
    const today = getTodayLocalStr();
    const autoMonth = calcMonthFromDate(profile.birthDate, today);
    setEditingId(null);
    setDateInput(today);
    setMonthInput(autoMonth !== null ? String(autoMonth) : '0');
    setWeightInput('');
    setHeightInput('');
    setHeadInput('');
    setNoteInput('');
    setErrorMsg('');
  }

  function handleDateChange(nextDate: string) {
    setDateInput(nextDate);
    const autoMonth = calcMonthFromDate(profile.birthDate, nextDate);
    if (autoMonth !== null) {
      setMonthInput(String(autoMonth));
    }
  }

  function startEditRecord(r: GrowthRecord) {
    if (!canWrite || !onUpdateRecord) return;
    setEditingId(r.id);
    setDateInput(r.date || getTodayLocalStr());
    setMonthInput(String(r.month));
    setWeightInput(typeof r.weight === 'number' ? String(r.weight) : '');
    setHeightInput(typeof r.height === 'number' ? String(r.height) : '');
    setHeadInput(typeof r.head === 'number' ? String(r.head) : '');
    setNoteInput(r.note ?? '');
    setErrorMsg('');
  }

  function parseOptionalMetric(raw: string, key: GrowthMetric): number | undefined | 'invalid' {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const val = Number(trimmed);
    const m = METRIC_META[key];
    if (Number.isNaN(val) || val < m.min || val > m.max) return 'invalid';
    return Number(val.toFixed(1));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    const month = Number(monthInput);
    if (Number.isNaN(month) || month < 0 || month > 36) {
      setErrorMsg('请输入 0–36 之间的月龄。');
      return;
    }

    const weight = parseOptionalMetric(weightInput, 'weight');
    if (weight === 'invalid') {
      setErrorMsg(`体重范围需在 ${METRIC_META.weight.min}–${METRIC_META.weight.max} kg 之间。`);
      return;
    }
    const height = parseOptionalMetric(heightInput, 'height');
    if (height === 'invalid') {
      setErrorMsg(`身高范围需在 ${METRIC_META.height.min}–${METRIC_META.height.max} cm 之间。`);
      return;
    }
    const head = parseOptionalMetric(headInput, 'head');
    if (head === 'invalid') {
      setErrorMsg(`头围范围需在 ${METRIC_META.head.min}–${METRIC_META.head.max} cm 之间。`);
      return;
    }

    if (weight === undefined && height === undefined && head === undefined) {
      setErrorMsg('请至少填写体重、身高、头围中的一项数据。');
      return;
    }

    const payload: GrowthRecord = {
      id: editingId ?? `gr-${Date.now()}`,
      date: dateInput || getTodayLocalStr(),
      month: Number(month.toFixed(1)),
      weight,
      height,
      head,
      note: noteInput.trim() || undefined,
    };

    if (editingId && onUpdateRecord) {
      onUpdateRecord(payload);
    } else {
      onAddRecord(payload);
    }
    resetForm();
  }

  return (
    <div className="space-y-6">
      {/* LMS Z-score & Corrected Age KPI strip — calm tonal surfaces */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3 md:gap-4">
        <div className="bg-[var(--surface-muted)]/75 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-[var(--ink-muted)]">最新{meta.label}</p>
          <p className="font-serif text-2xl sm:text-3xl text-[var(--ink)] tabular-nums mt-2 leading-none">
            {latestRecord ? latestRecord[metric] : '--'}{' '}
            <span className="text-xs font-sans text-[var(--ink-muted)]">{meta.unit}</span>
          </p>
        </div>
        <div className="bg-[var(--surface-muted)]/75 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-[var(--ink-muted)]">参考百分位</p>
          <p className="font-serif text-2xl sm:text-3xl text-[var(--accent)] tabular-nums mt-2 leading-none">
            {latestLms ? `P${latestLms.percentile}` : '--'}
          </p>
        </div>
        <div className="bg-[var(--surface-muted)]/75 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-[var(--ink-muted)]">Z 分数</p>
          <p className="font-serif text-2xl sm:text-3xl text-[var(--ink)] tabular-nums mt-2 leading-none">
            {latestLms ? `${latestLms.zScore >= 0 ? '+' : ''}${latestLms.zScore.toFixed(2)}` : '--'}
          </p>
        </div>
        <div className="bg-[var(--surface-muted)]/75 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-[var(--ink-muted)]">评估基准</p>
          <p className="text-sm font-medium text-[var(--ink)] mt-2.5 sm:mt-3">
            {profile.isPremature && useCorrectedAge
              ? `纠正月龄（减 ${(ageInfo.correctionDays / 7).toFixed(0)} 周）`
              : '实际出生月龄'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Main SVG WHO chart */}
        <div className="lg:col-span-8 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-5 md:p-6 space-y-4 sm:space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
            <div className="space-y-1">
              <h3 className="font-serif text-xl text-[var(--ink)]">
                WHO 0–12 月龄{meta.label} LMS 百分位曲线
              </h3>
              <p className="text-xs text-[var(--ink-muted)]">
                {latestComment} · 纯本地公式估算，零外部请求
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {profile.isPremature && (
                <button
                  type="button"
                  onClick={() => setUseCorrectedAge((prev) => !prev)}
                  className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    useCorrectedAge
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-medium'
                      : 'border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {useCorrectedAge ? '已按纠正月龄平移' : '切换至纠正月龄'}
                </button>
              )}

              <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)]">
                {(['boy', 'girl'] as BabySex[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSexOverride(s)}
                    className={`px-2.5 py-1 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      sex === s ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {s === 'boy' ? '男宝' : '女宝'}
                  </button>
                ))}
              </div>
              <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)]">
                {(['weight', 'height', 'head'] as GrowthMetric[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMetric(m);
                      setErrorMsg('');
                    }}
                    className={`px-2.5 py-1 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      metric === m ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {METRIC_META[m].label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <p className="sm:hidden text-[11px] text-[var(--ink-muted)]">
            左右滑动查看完整 0–12 月曲线
          </p>
          <div className="w-full overflow-x-auto no-scrollbar">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full min-w-[520px] h-auto"
              role="img"
              aria-label={`WHO ${sex === 'boy' ? '男宝' : '女宝'} ${meta.label}百分位生长曲线`}
            >
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = pad.top + t * plotH;
                const val = yMax - t * (yMax - yMin);
                return (
                  <g key={t}>
                    <line
                      x1={pad.left}
                      x2={width - pad.right}
                      y1={y}
                      y2={y}
                      stroke="var(--border)"
                      strokeDasharray="3 4"
                    />
                    <text
                      x={pad.left - 8}
                      y={y + 4}
                      textAnchor="end"
                      fontSize="11"
                      fill="var(--ink-muted)"
                      fontFamily="var(--font-mono)"
                    >
                      {val.toFixed(0)}
                    </text>
                  </g>
                );
              })}

              {[0, 2, 4, 6, 8, 10, 12].map((m) => (
                <text
                  key={m}
                  x={xScale(m)}
                  y={height - 12}
                  textAnchor="middle"
                  fontSize="11"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {m}月
                </text>
              ))}

              <path d={buildBandPath('p97', 'p3')} fill="var(--accent-soft)" opacity="0.45" />
              <path d={buildBandPath('p85', 'p15')} fill="var(--accent-soft)" opacity="0.85" />

              <path d={buildPath('p97')} fill="none" stroke="var(--border-strong)" strokeWidth="1" strokeDasharray="3 3" />
              <path d={buildPath('p3')} fill="none" stroke="var(--border-strong)" strokeWidth="1" strokeDasharray="3 3" />
              <path d={buildPath('p50')} fill="none" stroke="var(--ink-muted)" strokeWidth="1.25" strokeDasharray="5 4" />

              {(['p97', 'p50', 'p3'] as const).map((k) => {
                const last = standardPoints[standardPoints.length - 1];
                return (
                  <text
                    key={k}
                    x={width - pad.right + 6}
                    y={yScale(last[k]) + 3}
                    fontSize="10"
                    fill="var(--ink-muted)"
                    fontFamily="var(--font-mono)"
                  >
                    {k.toUpperCase()}
                  </text>
                );
              })}

              {plottedRecords.length > 1 && (
                <path
                  d={babyPath}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {plottedRecords.map((r) => {
                const cx = xScale(r.effectiveMonth);
                const cy = yScale(r[metric] as number);
                return (
                  <g key={r.id}>
                    <circle cx={cx} cy={cy} r="5" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2.5" />
                    <text
                      x={cx}
                      y={cy - 10}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="600"
                      fill="var(--ink)"
                      fontFamily="var(--font-mono)"
                    >
                      {r[metric]}
                    </text>
                  </g>
                );
              })}

              <text x={pad.left - 8} y={pad.top - 10} textAnchor="end" fontSize="10" fill="var(--ink-muted)">
                {meta.unit}
              </text>
            </svg>
          </div>

          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
            Z-score 位于 -2 到 +2 之间通常代表常见发育范围。若宝宝为早产儿（&lt;37 周），可在上方「宝宝档案」中开启早产纠正月龄，曲线会自动按出生孕周差值平移对齐。
          </p>
        </div>

        {/* Right: Add measurement + history table */}
        <div className="lg:col-span-4 space-y-5">
          {!canWrite ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-2">
              <p className="text-xs font-medium text-[var(--accent)]">祖辈只读视图</p>
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                当前角色可查看宝宝生长走势与百分位，不可修改或删除儿保体检记录。
              </p>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-serif text-lg text-[var(--ink)]">
                  {editingId ? '编辑儿保测量' : '录入体检测量'}
                </h3>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>取消编辑</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="gr-date" className="text-xs text-[var(--ink-muted)]">
                    体检日期
                  </label>
                  <input
                    id="gr-date"
                    type="date"
                    value={dateInput}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="w-full px-3 py-2 text-base sm:text-sm font-mono tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="gr-month" className="text-xs text-[var(--ink-muted)]">
                    自动月龄（可微调）
                  </label>
                  <input
                    id="gr-month"
                    type="number"
                    min={0}
                    max={36}
                    step={0.1}
                    value={monthInput}
                    onChange={(e) => setMonthInput(e.target.value)}
                    className="w-full px-3 py-2 text-base sm:text-sm font-mono tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor="gr-weight" className="text-xs text-[var(--ink-muted)]">
                    体重 kg
                  </label>
                  <input
                    id="gr-weight"
                    type="number"
                    step={METRIC_META.weight.step}
                    value={weightInput}
                    onChange={(e) => setWeightInput(e.target.value)}
                    placeholder="6.4"
                    className="w-full px-2.5 py-2 text-base sm:text-sm font-mono tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="gr-height" className="text-xs text-[var(--ink-muted)]">
                    身高 cm
                  </label>
                  <input
                    id="gr-height"
                    type="number"
                    step={METRIC_META.height.step}
                    value={heightInput}
                    onChange={(e) => setHeightInput(e.target.value)}
                    placeholder="61.5"
                    className="w-full px-2.5 py-2 text-base sm:text-sm font-mono tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="gr-head" className="text-xs text-[var(--ink-muted)]">
                    头围 cm
                  </label>
                  <input
                    id="gr-head"
                    type="number"
                    step={METRIC_META.head.step}
                    value={headInput}
                    onChange={(e) => setHeadInput(e.target.value)}
                    placeholder="40.5"
                    className="w-full px-2.5 py-2 text-base sm:text-sm font-mono tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="gr-note" className="text-xs text-[var(--ink-muted)]">
                  备注（选填）
                </label>
                <input
                  id="gr-note"
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="如：42天儿保、社区满月体检"
                  className="w-full px-3 py-2 text-base sm:text-sm rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              {Number(monthInput) > 12 && (
                <p className="text-[11px] text-[var(--ink-muted)]">
                  提示：记录会完整保存，当前参考曲线展示范围为 0–12 月龄。
                </p>
              )}

              {errorMsg && <p className="text-xs text-[var(--danger)]">{errorMsg}</p>}

              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
              >
                {editingId ? '保存修改' : '保存本次体检记录'}
              </button>
            </form>
          )}

          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-[var(--ink)]">
                {meta.label}记录明细（含 Z-score）
              </h4>
              {canWrite && onUpdateRecord && (
                <span className="text-[11px] text-[var(--ink-muted)]">点击条目可编辑</span>
              )}
            </div>
            <div className="divide-y divide-[var(--border)] max-h-[280px] overflow-y-auto">
              {plottedRecords.map((r) => {
                const lms = estimateZScoreAndPercentile(
                  standardPoints,
                  r.effectiveMonth,
                  r[metric] as number
                );
                const isEditing = editingId === r.id;
                return (
                  <div
                    key={r.id}
                    className={`group flex items-start justify-between gap-2 py-2.5 px-2 -mx-2 rounded-lg text-sm transition-colors ${
                      isEditing ? 'bg-[var(--accent-soft)]/60' : 'hover:bg-[var(--surface-muted)]/40'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={!canWrite || !onUpdateRecord}
                      onClick={() => startEditRecord(r)}
                      className="flex-1 min-w-0 text-left cursor-pointer disabled:cursor-default space-y-0.5"
                    >
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="font-mono text-xs text-[var(--ink-muted)] shrink-0">
                          {r.month}月
                        </span>
                        <span className="font-mono text-[var(--ink)] font-medium shrink-0">
                          {r[metric]} {meta.unit}
                        </span>
                        <span className="text-xs font-mono text-[var(--ink-muted)] truncate">
                          P{lms.percentile} ({lms.zScore >= 0 ? '+' : ''}
                          {lms.zScore.toFixed(1)})
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--ink-muted)] tabular-nums truncate">
                        {r.date}
                        {r.note ? ` · ${r.note}` : ''}
                      </p>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {canWrite && onUpdateRecord && (
                        <button
                          type="button"
                          onClick={() => startEditRecord(r)}
                          aria-label={`编辑 ${r.month} 月记录`}
                          className="min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] opacity-65 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => {
                            if (editingId === r.id) resetForm();
                            onDeleteRecord(r.id);
                          }}
                          aria-label={`删除 ${r.month} 月记录`}
                          className="min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
