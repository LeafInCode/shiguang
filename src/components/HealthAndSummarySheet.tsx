import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Pill,
  Printer,
  Stethoscope,
  Thermometer,
  Trash2,
  X,
} from 'lucide-react';
import { BabyProfile, calculateAgeInfo } from '../data/domainTypes';
import {
  CareLogItem,
  HealthLogItem,
  HealthLogKind,
} from '../data/sandboxSeed';

import { getTodayLocalStr, nowHHMM, offsetLocalYmd } from '../utils/dateLocal';
import { useDialogA11y } from '../utils/useDialogA11y';

interface HealthAndSummarySheetProps {
  profile: BabyProfile;
  careLogs: CareLogItem[];
  healthLogs: HealthLogItem[];
  onAddHealthLog: (item: HealthLogItem) => void;
  onDeleteHealthLog: (id: string) => void;
  onClose: () => void;
}

export function HealthAndSummarySheet({
  profile,
  careLogs,
  healthLogs,
  onAddHealthLog,
  onDeleteHealthLog,
  onClose,
}: HealthAndSummarySheetProps) {
  useDialogA11y(onClose);
  const [tab, setTab] = useState<'log' | 'summary'>('log');
  const [kind, setKind] = useState<HealthLogKind>('temperature');
  const [date, setDate] = useState(getTodayLocalStr);
  const [time, setTime] = useState(nowHHMM);
  const [tempC, setTempC] = useState(36.8);
  const [medName, setMedName] = useState('对乙酰氨基酚滴剂');
  const [medDose, setMedDose] = useState('');
  const [cooldownHours, setCooldownHours] = useState(4);
  const [symptomTitle, setSymptomTitle] = useState('轻微吐奶');
  const [note, setNote] = useState('');
  const [summaryDays, setSummaryDays] = useState<3 | 7>(3);
  const [copied, setCopied] = useState(false);

  const ageInfo = useMemo(() => calculateAgeInfo(profile), [profile]);

  const sortedHealth = useMemo(
    () =>
      [...healthLogs].sort((a, b) => {
        const dc = b.date.localeCompare(a.date);
        return dc !== 0 ? dc : b.timestamp.localeCompare(a.timestamp);
      }),
    [healthLogs]
  );

  // Check ALL medicine records still in cooldown (deduped by medicine name)
  // so logging saline drops never hides an active ibuprofen/acetaminophen alert.
  const activeMedAlerts = useMemo(() => {
    const seen = new Set<string>();
    const list: { med: HealthLogItem; remainMins: number; safeTimeStr: string }[] = [];
    const nowMs = Date.now();
    for (const med of sortedHealth) {
      if (med.kind !== 'medicine' || !med.cooldownHours) continue;
      const key = (med.medName || '用药').trim();
      if (seen.has(key)) continue;
      seen.add(key);
      const givenAt = new Date(`${med.date}T${med.timestamp}:00`).getTime();
      if (Number.isNaN(givenAt)) continue;
      const safeAt = givenAt + med.cooldownHours * 3600 * 1000;
      const remainMins = Math.round((safeAt - nowMs) / 60000);
      if (remainMins > 0) {
        list.push({
          med,
          remainMins,
          safeTimeStr: new Date(safeAt).toLocaleTimeString('zh-CN', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        });
      }
    }
    return list.sort((a, b) => b.remainMins - a.remainMins);
  }, [sortedHealth]);

  // Doctor visit one-page summary
  const summaryData = useMemo(() => {
    const validDates = new Set<string>();
    for (let i = 0; i < summaryDays; i++) validDates.add(offsetLocalYmd(i));

    const fallbackToday = getTodayLocalStr();
    const recentCare = careLogs.filter((c) => validDates.has(c.date || fallbackToday));
    const recentHealth = sortedHealth.filter((h) => validDates.has(h.date));

    const formulaTotal = recentCare
      .filter((c) => c.type === 'formula')
      .reduce((s, c) => s + (c.valueNum ?? 0), 0);
    const breastCount = recentCare.filter((c) => c.type === 'breast').length;
    const diaperCount = recentCare.filter((c) => c.type === 'diaper').length;
    const poopCount = recentCare.filter(
      (c) => c.type === 'diaper' && (c.summary.includes('大便') || c.summary.includes('混合'))
    ).length;
    const sleepMins = recentCare
      .filter((c) => c.type === 'sleep')
      .reduce((s, c) => s + (c.valueNum ?? 0), 0);
    const supCount = recentCare.filter((c) => c.type === 'supplement').length;

    const temps = recentHealth.filter((h) => h.kind === 'temperature' && h.tempC);
    const maxTemp = temps.length ? Math.max(...temps.map((t) => t.tempC!)) : null;
    const meds = recentHealth.filter((h) => h.kind === 'medicine');
    const symptoms = recentHealth.filter((h) => h.kind === 'symptom');

    const plainText = [
      `【${profile.nickname} 看诊摘要 · 近 ${summaryDays} 天】`,
      `月龄：第 ${ageInfo.actualDays} 天（约 ${ageInfo.approxMonths} 月 ${ageInfo.remainderDays} 天）${profile.isPremature ? ` / 矫正 ${ageInfo.correctedMonths} 月` : ''}`,
      `血型/过敏：${profile.bloodType ? `${profile.bloodType}型` : '未记'} / ${profile.allergies || '暂无'}`,
      `喂养：配方奶日均 ${Math.round(formulaTotal / summaryDays)} ml，亲喂累计 ${breastCount} 次`,
      `排泄：日均换尿片 ${(diaperCount / summaryDays).toFixed(1)} 片，近 ${summaryDays} 天大便 ${poopCount} 次`,
      `睡眠：日均记录 ${(sleepMins / 60 / summaryDays).toFixed(1)} 小时`,
      `营养补充：打卡 ${supCount} 次`,
      `体温：${maxTemp ? `最高 ${maxTemp.toFixed(1)}℃` : '无发热记录'}`,
      meds.length ? `用药：${meds.map((m) => `${m.date.slice(5)} ${m.timestamp} ${m.medName || ''} ${m.medDose || ''}`).join('；')}` : '用药：无',
      symptoms.length ? `症状：${symptoms.map((s) => `${s.date.slice(5)} ${s.symptomTitle || ''}${s.note ? `（${s.note}）` : ''}`).join('；')}` : '症状：无',
    ].join('\n');

    return {
      avgFormula: Math.round(formulaTotal / summaryDays),
      breastCount,
      avgDiaper: (diaperCount / summaryDays).toFixed(1),
      poopCount,
      avgSleepHrs: (sleepMins / 60 / summaryDays).toFixed(1),
      supCount,
      maxTemp,
      meds,
      symptoms,
      plainText,
    };
  }, [careLogs, sortedHealth, summaryDays, profile, ageInfo]);

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const base: HealthLogItem = {
      id: `hl-${Date.now()}`,
      date,
      timestamp: time,
      kind,
      note: note.trim() || undefined,
    };
    if (kind === 'temperature') {
      base.tempC = Math.round(tempC * 10) / 10;
    } else if (kind === 'medicine') {
      base.medName = medName.trim() || '退烧药';
      base.medDose = medDose.trim() || undefined;
      base.cooldownHours = cooldownHours;
    } else {
      base.symptomTitle = symptomTitle.trim() || '异常观察';
    }
    onAddHealthLog(base);
    setNote('');
    setMedDose('');
  }

  async function handleCopySummary() {
    try {
      await navigator.clipboard.writeText(summaryData.plainText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted iframes
    }
  }

  return (
    <div
      className="print-sheet-backdrop fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="健康记录与看诊摘要"
        onClick={(e) => e.stopPropagation()}
        className="print-sheet-panel w-full sm:max-w-[480px] max-h-[92dvh] sm:max-h-none sm:h-full rounded-t-2xl sm:rounded-none bg-[var(--canvas)] border-t sm:border-t-0 sm:border-l border-[var(--border)] flex flex-col shadow-2xl overflow-hidden pb-safe sm:pb-0"
      >
        <div className="sm:hidden flex justify-center pt-2.5 no-print">
          <span className="w-9 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>
        <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-[var(--border)] flex items-center justify-between no-print">
          <div className="flex items-center gap-2">
            <Stethoscope className="w-5 h-5 text-[var(--accent)]" />
            <div>
              <h2 className="font-serif text-xl text-[var(--ink)]">健康与看诊</h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                体温、用药安全间隔与儿保一页纸摘要
              </p>
            </div>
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

        <div
          role="tablist"
          aria-label="健康面板视图"
          className="no-print px-6 pt-3 flex items-center gap-6 border-b border-[var(--border)] text-sm"
        >
          {(
            [
              { id: 'log', label: '健康记录' },
              { id: 'summary', label: '看诊一页纸' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`pb-2.5 border-b-2 -mb-px cursor-pointer transition-colors ${
                tab === t.id
                  ? 'border-[var(--ink)] text-[var(--ink)] font-semibold'
                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {tab === 'log' ? (
            <>
              {activeMedAlerts.length > 0 && (
                <div className="space-y-2">
                  {activeMedAlerts.map((alert) => (
                    <div
                      key={alert.med.id}
                      className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[var(--warn-soft)] text-[var(--warn)] text-xs leading-relaxed"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        上次服用「{alert.med.medName}」于 {alert.med.timestamp}，建议至少间隔{' '}
                        {alert.med.cooldownHours} 小时（最早 <strong>{alert.safeTimeStr}</strong> 后）再评估给药，防重复过量。
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleAdd} className="space-y-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'temperature', label: '测体温', icon: Thermometer },
                      { id: 'medicine', label: '记用药', icon: Pill },
                      { id: 'symptom', label: '记症状', icon: AlertTriangle },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = kind === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setKind(item.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer ${
                          active
                            ? 'bg-[var(--ink)] text-[var(--canvas)]'
                            : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs font-mono tabular-nums text-[var(--ink)]"
                  />
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs font-mono tabular-nums text-[var(--ink)]"
                  />
                </div>

                {kind === 'temperature' && (
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      step="0.1"
                      min="34"
                      max="42"
                      value={tempC}
                      onChange={(e) => setTempC(Number(e.target.value))}
                      className="w-24 px-3 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base font-mono tabular-nums text-[var(--ink)]"
                    />
                    <span className="text-xs text-[var(--ink-muted)]">℃</span>
                    <span
                      className={`text-xs font-medium ${
                        tempC >= 38
                          ? 'text-[var(--danger)]'
                          : tempC >= 37.3
                            ? 'text-[var(--warn)]'
                            : 'text-[#2f7565] dark:text-[#5eb09c]'
                      }`}
                    >
                      {tempC >= 38 ? '发热（3月内需就医）' : tempC >= 37.3 ? '低热观察' : '正常体温'}
                    </span>
                  </div>
                )}

                {kind === 'medicine' && (
                  <div className="space-y-3 text-xs">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { name: '对乙酰氨基酚滴剂', hours: 4 },
                        { name: '布洛芬混悬液', hours: 6 },
                        { name: '海盐水滴鼻', hours: 2 },
                      ].map((preset) => (
                        <button
                          key={preset.name}
                          type="button"
                          onClick={() => {
                            setMedName(preset.name);
                            setCooldownHours(preset.hours);
                          }}
                          className={`px-2.5 py-1 rounded-full cursor-pointer ${
                            medName === preset.name
                              ? 'bg-[var(--accent)] text-white'
                              : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)]'
                          }`}
                        >
                          {preset.name}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={medName}
                        onChange={(e) => setMedName(e.target.value)}
                        placeholder="药名"
                        className="col-span-2 px-3 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)]"
                      />
                      <input
                        type="text"
                        value={medDose}
                        onChange={(e) => setMedDose(e.target.value)}
                        placeholder="剂量如1.2ml"
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)]"
                      />
                    </div>
                    <div className="flex items-center gap-2 text-[var(--ink-muted)]">
                      <span>安全间隔</span>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        value={cooldownHours}
                        onChange={(e) => setCooldownHours(Number(e.target.value) || 4)}
                        className="w-16 px-2 py-1 rounded-md bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs font-mono tabular-nums text-[var(--ink)] text-center"
                      />
                      <span>小时后可再次评估</span>
                    </div>
                  </div>
                )}

                {kind === 'symptom' && (
                  <div className="space-y-2 text-xs">
                    <div className="flex flex-wrap gap-1.5">
                      {['轻微吐奶', '腹胀哭闹', '皮疹/湿疹', '鼻塞咳嗽', '大便偏稀'].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setSymptomTitle(s)}
                          className={`px-2.5 py-1 rounded-full cursor-pointer ${
                            symptomTitle === s
                              ? 'bg-[var(--accent)] text-white'
                              : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)]'
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={symptomTitle}
                      onChange={(e) => setSymptomTitle(e.target.value)}
                      placeholder="症状名称"
                      className="w-full px-3 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)]"
                    />
                  </div>
                )}

                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="补充备注（测量部位/精神状态/诱因）"
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
                />

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium cursor-pointer hover:opacity-90"
                  >
                    保存健康记录
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <p className="text-xs font-medium text-[var(--ink-secondary)]">近期健康记录</p>
                {sortedHealth.length === 0 ? (
                  <p className="text-xs text-[var(--ink-muted)] py-6 text-center">暂无记录</p>
                ) : (
                  <ul className="divide-y divide-[var(--border)]">
                    {sortedHealth.map((h) => (
                      <li key={h.id} className="py-3 flex items-start justify-between gap-3">
                        <div className="space-y-0.5 text-xs">
                          <div className="flex items-baseline gap-2">
                            <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                              {h.date.slice(5)} {h.timestamp}
                            </span>
                            <span
                              className={`text-sm font-medium ${
                                h.kind === 'temperature' && (h.tempC ?? 0) >= 38
                                  ? 'text-[var(--danger)]'
                                  : 'text-[var(--ink)]'
                              }`}
                            >
                              {h.kind === 'temperature'
                                ? `体温 ${h.tempC?.toFixed(1)}℃`
                                : h.kind === 'medicine'
                                  ? `${h.medName}${h.medDose ? ` · ${h.medDose}` : ''}`
                                  : h.symptomTitle}
                            </span>
                          </div>
                          {h.note && <p className="text-[var(--ink-muted)] leading-relaxed">{h.note}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteHealthLog(h.id)}
                          aria-label="删除健康记录"
                          className="min-w-[40px] min-h-[40px] -mr-2 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-5">
              <div className="no-print flex items-center justify-between gap-2 flex-wrap">
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-muted)] text-xs">
                  {([3, 7] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSummaryDays(d)}
                      className={`px-3 py-1 rounded-md cursor-pointer ${
                        summaryDays === d
                          ? 'bg-[var(--surface)] text-[var(--ink)] font-medium shadow-sm'
                          : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      近 {d} 天
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--surface-muted)] text-xs text-[var(--ink)] cursor-pointer hover:opacity-80"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#2f7565]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? '已复制' : '复制摘要'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--canvas)] text-xs cursor-pointer hover:opacity-90"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>打印</span>
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
                <div className="border-b border-[var(--border)] pb-3 space-y-1">
                  <h3 className="font-serif text-lg text-[var(--ink)]">
                    {profile.nickname} 看诊一页纸（近 {summaryDays} 天）
                  </h3>
                  <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                    第 {ageInfo.actualDays} 天 · 约 {ageInfo.approxMonths} 月 {ageInfo.remainderDays} 天
                    {profile.bloodType ? ` · ${profile.bloodType}型` : ''} · 过敏史：{profile.allergies || '暂无'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <p className="text-[var(--ink-muted)]">日均配方奶 / 亲喂</p>
                    <p className="font-mono text-base text-[var(--ink)] tabular-nums mt-0.5">
                      {summaryData.avgFormula} ml / {summaryData.breastCount} 次
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--ink-muted)]">日均尿片 / 大便累计</p>
                    <p className="font-mono text-base text-[var(--ink)] tabular-nums mt-0.5">
                      {summaryData.avgDiaper} 片 / {summaryData.poopCount} 次
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--ink-muted)]">日均记录睡眠</p>
                    <p className="font-mono text-base text-[var(--ink)] tabular-nums mt-0.5">
                      {summaryData.avgSleepHrs} 小时
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--ink-muted)]">最高体温记录</p>
                    <p
                      className={`font-mono text-base tabular-nums mt-0.5 ${
                        (summaryData.maxTemp ?? 0) >= 38 ? 'text-[var(--danger)]' : 'text-[var(--ink)]'
                      }`}
                    >
                      {summaryData.maxTemp ? `${summaryData.maxTemp.toFixed(1)} ℃` : '无发热记录'}
                    </p>
                  </div>
                </div>

                {(summaryData.meds.length > 0 || summaryData.symptoms.length > 0) && (
                  <div className="pt-3 border-t border-[var(--border)] space-y-2 text-xs text-[var(--ink-secondary)]">
                    {summaryData.meds.length > 0 && (
                      <p>
                        <strong className="text-[var(--ink)]">用药：</strong>
                        {summaryData.meds
                          .map((m) => `${m.date.slice(5)} ${m.timestamp} ${m.medName} ${m.medDose || ''}`)
                          .join('；')}
                      </p>
                    )}
                    {summaryData.symptoms.length > 0 && (
                      <p>
                        <strong className="text-[var(--ink)]">症状：</strong>
                        {summaryData.symptoms
                          .map((s) => `${s.date.slice(5)} ${s.symptomTitle}${s.note ? `（${s.note}）` : ''}`)
                          .join('；')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
