import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Baby,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Droplets,
  GripVertical,
  Heart,
  HelpCircle,
  Moon,
  PencilLine,
  Play,
  SlidersHorizontal,
  Square,
  Stethoscope,
  TrendingUp,
  UserCheck,
  Wind,
  X,
} from 'lucide-react';
import { BabyProfile, calculateAgeInfo } from '../data/domainTypes';
import { getActiveStages } from '../data/developmentStages';
import { estimateWakeStatus } from '../data/wakeWindows';
import { SolidFoodItem } from '../data/solidsData';
import {
  ActiveTimerState,
  BreastSide,
  CAREGIVER_OPTIONS,
  CareLogItem,
  CareLogType,
  DiaperAmount,
  GrowthRecord,
  HealthLogItem,
  MilestoneItem,
  SPITUP_KINDS,
  STOOL_COLORS,
  STOOL_TEXTURES,
  SpitupKind,
  StoolColor,
  StoolTexture,
  SupplementItem,
  TimelineEntry,
  VaccineItem,
} from '../data/sandboxSeed';
import {
  formatElapsedZh,
  formatHHMMFromMs,
  formatLocalYmd,
  getMinutesSinceEvent,
  getTodayLocalStr,
  nowHHMM,
} from '../utils/dateLocal';
import { loadLocalState, saveLocalState } from '../utils/storage';
import { CARE_VISUALS, CareTimeline } from './CareTimeline';
import { CareTrendsView } from './CareTrendsView';
import { DateStripCalendar } from './DateStripCalendar';
import { FussinessTriageCard } from './FussinessTriageCard';
import { SupplementChecklistBar } from './SupplementChecklistBar';
import { BabyProfileSheet } from './BabyProfileSheet';
import { CareLogEditorSheet } from './CareLogEditorSheet';
import { HealthAndSummarySheet } from './HealthAndSummarySheet';
import { QuickPhotoCaptureSheet } from './QuickPhotoCaptureSheet';
import { TimelineSandbox } from './TimelineSandbox';
import { PWAInstallButton } from './PWAInstallButton';

const loadGrowthCurveSandbox = () =>
  import('./GrowthCurveSandbox').then((m) => ({ default: m.GrowthCurveSandbox }));
const loadVaccineMilestoneSandbox = () =>
  import('./VaccineMilestoneSandbox').then((m) => ({ default: m.VaccineMilestoneSandbox }));
const loadMonthlyKeepsakeView = () =>
  import('./MonthlyKeepsakeView').then((m) => ({ default: m.MonthlyKeepsakeView }));

const GrowthCurveSandbox = lazy(loadGrowthCurveSandbox);
const VaccineMilestoneSandbox = lazy(loadVaccineMilestoneSandbox);
const MonthlyKeepsakeView = lazy(loadMonthlyKeepsakeView);

type ParentTab = 'care' | 'photos' | 'growth' | 'milestones' | 'keepsake';
type DiaperKind = '湿' | '大便' | '混合';
type PrimaryCardType = 'breast' | 'formula' | 'diaper' | 'sleep';

const CARD_ORDER_KEY = 'shiguang:cardOrder';
const ACTIVE_TIMER_KEY = 'shiguang:activeTimer';
const CAREGIVER_KEY = 'shiguang:currentCaregiver';
const DEFAULT_CARD_ORDER: PrimaryCardType[] = ['breast', 'formula', 'diaper', 'sleep'];

interface ParentSanctuaryProps {
  profile: BabyProfile;
  todayStr?: string;
  activeTimer?: ActiveTimerState | null;
  onChangeActiveTimer?: (next: ActiveTimerState | null) => void;
  remoteSyncNotice?: { seq: number; message: string } | null;
  isDemoProfile?: boolean;
  onStartFreshFromHome?: () => void;
  onDismissDemoHint?: () => void;
  timeline: TimelineEntry[];
  timelinePagination?: {
    totalCount: number;
    monthCounts: Array<{ key: string; count: number }> | null;
    hasMore: boolean;
    loadingMore: boolean;
    onLoadMore: () => void | Promise<void>;
    onLoadMonth: (monthKey: string) => void | Promise<void>;
    onEnsureAll: () => Promise<TimelineEntry[]>;
  };
  careLogs: CareLogItem[];
  supplements: SupplementItem[];
  healthLogs: HealthLogItem[];
  growthRecords: GrowthRecord[];
  vaccines: VaccineItem[];
  milestones: MilestoneItem[];
  solids?: SolidFoodItem[];
  onChangeProfile: (p: BabyProfile) => void;
  onChangeSupplements: (next: SupplementItem[]) => void;
  onChangeSolids?: (next: SolidFoodItem[]) => void;
  onAddHealthLog: (h: HealthLogItem) => void;
  onDeleteHealthLog: (id: string) => void;
  onAddTimeline: (e: TimelineEntry) => void;
  onUpdateTimeline?: (e: TimelineEntry) => void;
  onToggleHeart?: (id: string) => void;
  onDeleteTimeline: (id: string) => void;
  onRestoreTimelineById?: (id: string) => void;
  onAddCareLog: (e: CareLogItem) => void;
  onUpdateCareLog: (e: CareLogItem) => void;
  onDeleteCareLog: (id: string) => void;
  onRestoreCareLogById?: (id: string) => void;
  onAddGrowth: (e: GrowthRecord) => void;
  onUpdateGrowth?: (e: GrowthRecord) => void;
  onDeleteGrowth: (id: string) => void;
  onToggleVaccine: (id: string) => void;
  onToggleMilestone: (id: string) => void;
  onSaveVaccine?: (v: VaccineItem, isNew: boolean) => void;
  onDeleteVaccine?: (id: string) => void;
  onSaveMilestone?: (m: MilestoneItem, isNew: boolean) => void;
  onDeleteMilestone?: (id: string) => void;
  onOpenAdmin: () => void;
}

function currentHHMM() {
  return nowHHMM();
}

export function ParentSanctuary(props: ParentSanctuaryProps) {
  const activeToday = props.todayStr || getTodayLocalStr();
  const prevTodayRef = useRef<string>(activeToday);
  const [activeTab, setActiveTab] = useState<ParentTab>('care');
  const [selectedDate, setSelectedDate] = useState<string>(activeToday);
  const [quickPanel, setQuickPanel] = useState<'none' | 'formula' | 'diaper' | 'spitup'>('none');
  const [formulaMl, setFormulaMl] = useState(120);
  const [quickNote, setQuickNote] = useState('');
  const [diaperKind, setDiaperKind] = useState<DiaperKind>('湿');
  const [diaperAmount, setDiaperAmount] = useState<DiaperAmount>('中');
  const [stoolColor, setStoolColor] = useState<StoolColor | ''>('金黄');
  const [stoolTexture, setStoolTexture] = useState<StoolTexture | ''>('糊状');
  const [caregiver, setCaregiver] = useState<string>(() =>
    loadLocalState<string>(CAREGIVER_KEY, '妈妈')
  );
  const [localTimer, setLocalTimer] = useState<ActiveTimerState | null>(() =>
    loadLocalState(ACTIVE_TIMER_KEY, null)
  );
  const activeTimer = props.onChangeActiveTimer ? (props.activeTimer ?? null) : localTimer;
  const setActiveTimer = (
    updater:
      | ActiveTimerState
      | null
      | ((prev: ActiveTimerState | null) => ActiveTimerState | null)
  ) => {
    if (props.onChangeActiveTimer) {
      const next = typeof updater === 'function' ? updater(activeTimer) : updater;
      props.onChangeActiveTimer(next);
    } else {
      setLocalTimer(updater);
    }
  };
  const [pendingSwitchMode, setPendingSwitchMode] = useState<'breast' | 'sleep' | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toast, setToast] = useState<{
    message: string;
    undoLabel?: string;
    onUndo?: () => void;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const quickPanelRef = useRef<HTMLDivElement | null>(null);

  // Sheets / Drawers
  const [careSubView, setCareSubView] = useState<'timeline' | 'trends'>('timeline');
  const [profileOpen, setProfileOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    item: CareLogItem | null;
    defaultType?: CareLogType;
  }>({ open: false, item: null });

  // Reorderable 4 primary cards (hidden toggle by default)
  const [cardOrder, setCardOrder] = useState<PrimaryCardType[]>(() => {
    const saved = loadLocalState<PrimaryCardType[]>(CARD_ORDER_KEY, DEFAULT_CARD_ORDER);
    const valid =
      Array.isArray(saved) &&
      saved.length === 4 &&
      DEFAULT_CARD_ORDER.every((k) => saved.includes(k));
    return valid ? saved : DEFAULT_CARD_ORDER;
  });
  const [editingOrder, setEditingOrder] = useState(false);
  const [draggingCard, setDraggingCard] = useState<PrimaryCardType | null>(null);

  // Developmental stage detail & deterministic fussiness triage card
  const [stageExpanded, setStageExpanded] = useState(false);
  const [triageOpen, setTriageOpen] = useState(false);
  const [confirmHomeFresh, setConfirmHomeFresh] = useState(false);

  useEffect(() => {
    saveLocalState(CARD_ORDER_KEY, cardOrder);
  }, [cardOrder]);

  useEffect(() => {
    if (activeTab === 'keepsake' && props.timelinePagination?.hasMore) {
      void props.timelinePagination.onEnsureAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, props.timelinePagination?.hasMore]);

  useEffect(() => {
    const prefetchTabs = () => {
      void loadGrowthCurveSandbox().catch(() => {});
      void loadVaccineMilestoneSandbox().catch(() => {});
      void loadMonthlyKeepsakeView().catch(() => {});
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const timer = window.setTimeout(() => {
        w.requestIdleCallback?.(prefetchTabs, { timeout: 3000 });
      }, 3500);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(prefetchTabs, 3500);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!props.onChangeActiveTimer) {
      saveLocalState(ACTIVE_TIMER_KEY, localTimer);
    }
  }, [localTimer, props.onChangeActiveTimer]);

  // Roll selectedDate forward automatically at midnight if user was viewing today
  useEffect(() => {
    if (prevTodayRef.current !== activeToday) {
      const prevToday = prevTodayRef.current;
      prevTodayRef.current = activeToday;
      setSelectedDate((prev) => (prev === prevToday ? activeToday : prev));
    }
  }, [activeToday]);

  useEffect(() => {
    if (props.remoteSyncNotice?.seq) {
      flashToast(props.remoteSyncNotice.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.remoteSyncNotice?.seq]);

  useEffect(() => {
    saveLocalState(CAREGIVER_KEY, caregiver);
  }, [caregiver]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!activeTimer) {
      setElapsedSec(0);
      setPendingSwitchMode(null);
      return;
    }
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - activeTimer.startedAt) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [activeTimer]);

  function flashToast(msg: string, undoAction?: { label: string; onUndo: () => void }) {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message: msg, undoLabel: undoAction?.label, onUndo: undoAction?.onUndo });
    toastTimerRef.current = window.setTimeout(
      () => setToast(null),
      undoAction ? 6000 : 2400
    );
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (quickPanel === 'none') return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const raf = window.requestAnimationFrame(() => {
      const el = quickPanelRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const tall = rect.height > window.innerHeight * 0.7;
      el.scrollIntoView({
        behavior: prefersReduced ? 'auto' : 'smooth',
        block: tall ? 'start' : 'center',
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [quickPanel]);

  const ageInfo = useMemo(() => calculateAgeInfo(props.profile), [props.profile]);
  const effectiveAgeDays = props.profile.isPremature
    ? ageInfo.correctedDays
    : ageInfo.actualDays;
  const activeStages = useMemo(() => getActiveStages(effectiveAgeDays), [effectiveAgeDays]);

  const dayLogs = useMemo(
    () => props.careLogs.filter((c) => (c.date || activeToday) === selectedDate),
    [props.careLogs, selectedDate, activeToday]
  );

  // Latest feeding across all days for live elapsed time hint
  const latestFeedOverall = useMemo(() => {
    return [...props.careLogs]
      .filter((c) => c.type === 'formula' || c.type === 'breast')
      .sort((a, b) => {
        const dc = (b.date || activeToday).localeCompare(a.date || activeToday);
        return dc !== 0 ? dc : b.timestamp.localeCompare(a.timestamp);
      })[0];
  }, [props.careLogs, activeToday]);

  const elapsedSinceFeedStr = useMemo(() => {
    if (!latestFeedOverall) return '';
    const mins = getMinutesSinceEvent(
      latestFeedOverall.date || activeToday,
      latestFeedOverall.timestamp,
      nowMs
    );
    return mins >= 0 ? formatElapsedZh(mins) : '';
  }, [latestFeedOverall, activeToday, nowMs]);

  const latestSleepOverall = useMemo(() => {
    return [...props.careLogs]
      .filter((c) => c.type === 'sleep')
      .sort((a, b) => {
        const dc = (b.date || activeToday).localeCompare(a.date || activeToday);
        return dc !== 0 ? dc : b.timestamp.localeCompare(a.timestamp);
      })[0];
  }, [props.careLogs, activeToday]);

  const wakeHint = useMemo(
    () =>
      estimateWakeStatus(
        effectiveAgeDays,
        latestSleepOverall?.date || activeToday,
        latestSleepOverall?.timestamp,
        latestSleepOverall?.valueNum,
        nowMs
      ),
    [effectiveAgeDays, latestSleepOverall, activeToday, nowMs]
  );

  // Breastfeeding side memory across all records
  const lastBreastMemory = useMemo(() => {
    const latest = [...props.careLogs]
      .filter((c) => c.type === 'breast')
      .sort((a, b) => {
        const dateCmp = (b.date || activeToday).localeCompare(a.date || activeToday);
        return dateCmp !== 0 ? dateCmp : b.timestamp.localeCompare(a.timestamp);
      })[0];
    if (!latest) return { last: null as BreastSide | null, suggest: 'left' as BreastSide };
    const inferred: BreastSide | null =
      latest.breastSide ??
      (latest.summary.includes('右侧')
        ? 'right'
        : latest.summary.includes('左侧')
          ? 'left'
          : latest.summary.includes('双侧')
            ? 'both'
            : null);
    const suggest: BreastSide = inferred === 'left' ? 'right' : 'left';
    return { last: inferred, suggest };
  }, [props.careLogs, activeToday]);

  const summary = useMemo(() => {
    const formula = dayLogs
      .filter((c) => c.type === 'formula')
      .reduce((s, c) => s + (c.valueNum ?? 0), 0);
    const breast = dayLogs.filter((c) => c.type === 'breast').length;
    const diaper = dayLogs.filter((c) => c.type === 'diaper').length;
    const sleepMins = dayLogs
      .filter((c) => c.type === 'sleep')
      .reduce((s, c) => s + (c.valueNum ?? 0), 0);
    const latestFeed = [...dayLogs]
      .filter((c) => c.type === 'formula' || c.type === 'breast')
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
    return { formula, breast, diaper, sleepHrs: (sleepMins / 60).toFixed(1), latestFeed };
  }, [dayLogs]);

  function moveCard(type: PrimaryCardType, dir: -1 | 1) {
    setCardOrder((prev) => {
      const idx = prev.indexOf(type);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
      return copy;
    });
  }

  function swapCardOrder(from: PrimaryCardType, to: PrimaryCardType) {
    if (from === to) return;
    setCardOrder((prev) => {
      const fromIdx = prev.indexOf(from);
      const toIdx = prev.indexOf(to);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const copy = [...prev];
      copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, from);
      return copy;
    });
  }

  function createTimerState(mode: 'breast' | 'sleep'): ActiveTimerState {
    const now = Date.now();
    return {
      id: `tm-${now}`,
      mode,
      startedAt: now,
      breastSide: mode === 'breast' ? lastBreastMemory.suggest : undefined,
      caregiver,
    };
  }

  function finishTimerAndSave(timer: ActiveTimerState, nextTimer?: ActiveTimerState | null) {
    const endedAt = Date.now();
    const minutes = Math.max(1, Math.round((endedAt - timer.startedAt) / 60000));
    const startDate = formatLocalYmd(new Date(timer.startedAt));
    const startHHMM = formatHHMMFromMs(timer.startedAt);
    const endDate = formatLocalYmd(new Date(endedAt));
    const endHHMM = formatHHMMFromMs(endedAt);
    const crossedMidnight = endDate !== startDate;
    const side = timer.breastSide ?? lastBreastMemory.suggest;
    const sideLabel = side === 'left' ? '左侧' : side === 'right' ? '右侧' : '双侧';
    const label =
      timer.mode === 'sleep'
        ? `睡眠 ${minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分` : `${minutes} 分钟`}`
        : `亲喂 · ${sideLabel} ${minutes} 分钟`;
    const logId = `care-${endedAt}`;
    const detail = crossedMidnight
      ? `跨夜 ${startHHMM}–次日 ${endHHMM}`
      : `起止 ${startHHMM}–${endHHMM} · 快捷计时`;

    props.onAddCareLog({
      id: logId,
      date: startDate,
      type: timer.mode,
      timestamp: startHHMM,
      endDate: crossedMidnight ? endDate : undefined,
      endTimestamp: endHHMM,
      summary: label,
      detail,
      valueNum: minutes,
      breastSide: timer.mode === 'breast' ? side : undefined,
      caregiver: timer.caregiver || caregiver,
    });
    setActiveTimer(nextTimer ?? null);
    setPendingSwitchMode(null);
    flashToast(
      `已记录 · ${label}（${startHHMM}–${endHHMM}）`,
      nextTimer
        ? undefined
        : {
            label: '撤销并恢复计时',
            onUndo: () => {
              props.onDeleteCareLog(logId);
              setActiveTimer(timer);
              flashToast('已恢复计时');
            },
          }
    );
  }

  function toggleTimer(mode: 'breast' | 'sleep') {
    if (activeTimer && activeTimer.mode === mode) {
      finishTimerAndSave(activeTimer);
      return;
    }
    if (activeTimer && activeTimer.mode !== mode) {
      setPendingSwitchMode(mode);
      return;
    }
    setActiveTimer(createTimerState(mode));
    setPendingSwitchMode(null);
  }

  function logFormula(ml: number) {
    const cleanMl = Math.max(5, Math.min(500, Math.round(ml) || 120));
    props.onAddCareLog({
      id: `care-${Date.now()}`,
      date: selectedDate,
      type: 'formula',
      timestamp: currentHHMM(),
      summary: `配方奶 ${cleanMl} ml`,
      detail: '瓶喂记录',
      valueNum: cleanMl,
      caregiver,
      note: quickNote.trim() || undefined,
    });
    setQuickNote('');
    setQuickPanel('none');
    flashToast(`已记录 · 配方奶 ${cleanMl} ml`);
  }

  function logDiaper(kind: DiaperKind, amount: DiaperAmount) {
    const hasStool = kind === '大便' || kind === '混合';
    const stoolSummary =
      hasStool && (stoolColor || stoolTexture) ? ` · ${stoolColor || ''}${stoolTexture || ''}` : '';
    const label = `换尿片 · ${kind} · ${amount}量${stoolSummary}`;
    props.onAddCareLog({
      id: `care-${Date.now()}`,
      date: selectedDate,
      type: 'diaper',
      timestamp: currentHHMM(),
      summary: label,
      detail: '护理记录',
      diaperAmount: amount,
      stoolColor: hasStool && stoolColor ? stoolColor : undefined,
      stoolTexture: hasStool && stoolTexture ? stoolTexture : undefined,
      caregiver,
      note: quickNote.trim() || undefined,
    });
    setQuickNote('');
    setQuickPanel('none');
    flashToast(`已记录 · ${kind}（${amount}量）`);
  }

  function logSpitup(kind: SpitupKind) {
    const label = `吐奶/拍嗝 · ${kind}`;
    props.onAddCareLog({
      id: `care-${Date.now()}`,
      date: selectedDate,
      type: 'spitup',
      timestamp: currentHHMM(),
      summary: label,
      detail: '喂后观察',
      spitupKind: kind,
      caregiver,
      note: quickNote.trim() || undefined,
    });
    setQuickNote('');
    setQuickPanel('none');
    flashToast(`已记录 · ${kind}`);
  }

  function handleToggleSupplement(item: SupplementItem, checked: boolean) {
    const existing = dayLogs.find((l) => l.type === 'supplement' && l.supplementId === item.id);
    if (!checked && existing) {
      props.onDeleteCareLog(existing.id);
      flashToast(`已取消 · ${item.name}`);
      return;
    }
    if (checked && !existing) {
      props.onAddCareLog({
        id: `care-${Date.now()}`,
        date: selectedDate,
        type: 'supplement',
        timestamp: currentHHMM(),
        summary: `${item.name} · ${item.dose}`,
        detail: '每日营养打卡',
        supplementId: item.id,
        caregiver,
      });
      flashToast(`已打卡 · ${item.name} ${item.dose}`);
    }
  }

  const formatTimer = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  function renderQuickCard(type: PrimaryCardType, index: number) {
    const isFirst = index === 0;
    const isLast = index === cardOrder.length - 1;
    const isDragging = draggingCard === type;

    let label = '';
    let icon = null;
    let actionHint = null;
    let valueDisplay: string | number = '';
    let unit = '';
    let subHint = '';
    let isActive = false;
    let onClick = () => {};

    if (type === 'breast') {
      label = '亲喂';
      icon = <Heart className="w-3.5 h-3.5" />;
      isActive = activeTimer?.mode === 'breast';
      actionHint = isActive ? (
        <Square className="w-3.5 h-3.5" />
      ) : (
        <Play className="w-3.5 h-3.5 opacity-70" />
      );
      valueDisplay = isActive ? formatTimer(elapsedSec) : summary.breast;
      unit = isActive ? '' : '次';
      if (isActive) {
        subHint =
          activeTimer?.breastSide === 'right'
            ? '右侧计时中'
            : activeTimer?.breastSide === 'both'
              ? '双侧计时中'
              : '左侧计时中';
      } else {
        subHint =
          lastBreastMemory.last === 'left'
            ? '建议先右'
            : lastBreastMemory.last === 'right'
              ? '建议先左'
              : '点击开始计时';
      }
      onClick = () => toggleTimer('breast');
    } else if (type === 'formula') {
      label = '配方奶';
      icon = <Droplets className="w-3.5 h-3.5" />;
      isActive = quickPanel === 'formula';
      actionHint = <span className="text-[11px] opacity-75">记一顿</span>;
      valueDisplay = summary.formula;
      unit = 'ml';
      subHint = '支持自定义量';
      onClick = () => {
        setQuickNote('');
        setQuickPanel((p) => (p === 'formula' ? 'none' : 'formula'));
      };
    } else if (type === 'diaper') {
      label = '换尿片';
      icon = <Baby className="w-3.5 h-3.5" />;
      isActive = quickPanel === 'diaper';
      actionHint = <span className="text-[11px] opacity-75">记一次</span>;
      valueDisplay = summary.diaper;
      unit = '次';
      subHint = '类型 + 量级';
      onClick = () => {
        setQuickNote('');
        setQuickPanel((p) => (p === 'diaper' ? 'none' : 'diaper'));
      };
    } else {
      label = '睡眠';
      icon = <Moon className="w-3.5 h-3.5" />;
      isActive = activeTimer?.mode === 'sleep';
      actionHint = isActive ? (
        <Square className="w-3.5 h-3.5" />
      ) : (
        <Play className="w-3.5 h-3.5 opacity-70" />
      );
      valueDisplay = isActive ? formatTimer(elapsedSec) : summary.sleepHrs;
      unit = isActive ? '' : 'h';
      subHint = isActive ? '睡眠计时中' : '点击开始计时';
      onClick = () => toggleTimer('sleep');
    }

    const vis = CARE_VISUALS[type];

    return (
      <div
        key={type}
        draggable={editingOrder}
        onDragStart={(e) => {
          if (!editingOrder) return;
          setDraggingCard(type);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => {
          if (!editingOrder) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(e) => {
          if (!editingOrder) return;
          e.preventDefault();
          if (draggingCard) swapCardOrder(draggingCard, type);
          setDraggingCard(null);
        }}
        onDragEnd={() => setDraggingCard(null)}
        className={`relative rounded-xl transition-all ${
          editingOrder
            ? 'ring-1 ring-dashed ring-[var(--border-strong)] cursor-grab active:cursor-grabbing'
            : ''
        } ${isDragging ? 'opacity-50 scale-[0.98]' : ''}`}
      >
        <button
          type="button"
          onClick={() => {
            if (!editingOrder) onClick();
          }}
          aria-expanded={type === 'formula' || type === 'diaper' ? isActive && !editingOrder : undefined}
          aria-controls={
            (type === 'formula' || type === 'diaper') && isActive && !editingOrder
              ? 'quick-panel-detail'
              : undefined
          }
          className={`w-full text-left p-4 md:p-5 rounded-xl transition-colors ${
            editingOrder ? 'cursor-grab' : 'cursor-pointer'
          } ${
            isActive && !editingOrder
              ? `${vis.dotBg} text-white`
              : `${vis.softBg} ${vis.textColor} hover:opacity-90`
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium mb-3">
            <span className="inline-flex items-center gap-1.5">
              {editingOrder && <GripVertical className="w-3.5 h-3.5 opacity-60 -ml-1" />}
              {icon}
              {label}
            </span>
            {!editingOrder && actionHint}
          </div>
          <p className="font-mono text-2xl md:text-[28px] font-medium leading-none tabular-nums">
            {valueDisplay}
            {unit && <span className="font-sans text-xs ml-1 opacity-75">{unit}</span>}
          </p>
          <p className="mt-2 text-[11px] opacity-75 truncate">{subHint}</p>
        </button>

        {editingOrder && (
          <div className="absolute right-2 top-2 flex items-center gap-1">
            <button
              type="button"
              disabled={isFirst}
              onClick={() => moveCard(type, -1)}
              aria-label={`向左移动${label}`}
              className="p-1 rounded-md bg-[var(--surface)] text-[var(--ink)] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed shadow-sm"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={isLast}
              onClick={() => moveCard(type, 1)}
              aria-label={`向右移动${label}`}
              className="p-1 rounded-md bg-[var(--surface)] text-[var(--ink)] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed shadow-sm"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  }

  const isToday = selectedDate === activeToday;
  const monogram = (props.profile.nickname || '宝').slice(0, 1);
  const todayPhotoCount = useMemo(
    () => props.timeline.filter((entry) => entry.date === activeToday).length,
    [props.timeline, activeToday]
  );
  const hasTodayPhoto = todayPhotoCount > 0;

  return (
    <div className="max-w-[1080px] mx-auto px-4 sm:px-6 md:px-10 pt-5 sm:pt-8 md:pt-14 pb-20 sm:pb-24 space-y-7 md:space-y-10">
      {props.isDemoProfile && props.onStartFreshFromHome && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 no-print">
          <span className="text-[var(--ink-secondary)]">
            当前正在浏览「{props.profile.nickname}」示例档案，随时可以清零记录自家宝宝
          </span>
          <div className="flex items-center gap-3 shrink-0">
            {confirmHomeFresh ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmHomeFresh(false);
                    props.onStartFreshFromHome?.();
                  }}
                  className="font-semibold text-[var(--danger)] underline cursor-pointer"
                >
                  确认清空示例
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmHomeFresh(false)}
                  className="text-[var(--ink-muted)] cursor-pointer"
                >
                  取消
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmHomeFresh(true)}
                  className="font-medium text-[var(--accent)] underline underline-offset-4 cursor-pointer"
                >
                  清空示例，新建自家档案
                </button>
                {props.onDismissDemoHint && (
                  <button
                    type="button"
                    onClick={props.onDismissDemoHint}
                    className="text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    暂不提示
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Grounded, specific daily header with clickable baby profile + daily camera status */}
      <header className="space-y-5 sm:space-y-6 no-print">
        <div className="space-y-2.5 sm:space-y-3">
          <div className="flex items-center justify-between gap-2 flex-nowrap">
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className="group inline-flex items-center gap-2 min-w-0 text-left cursor-pointer rounded-full pr-2 py-0.5 -ml-0.5 hover:bg-[var(--surface-muted)]/70 transition-colors"
              aria-label="编辑宝宝档案"
            >
              <span className="w-7 h-7 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center overflow-hidden shrink-0">
                {props.profile.avatarDataUrl ? (
                  <img
                    src={props.profile.avatarDataUrl}
                    alt={props.profile.nickname}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-serif text-xs font-semibold">{monogram}</span>
                )}
              </span>
              <span className="text-xs text-[var(--ink)] font-medium whitespace-nowrap shrink-0">
                {props.profile.nickname}
              </span>
              <span className="text-xs text-[var(--ink-muted)] tabular-nums truncate">
                第 {ageInfo.actualDays} 天
                <span className="hidden sm:inline">
                  {' '}· 约 {ageInfo.approxMonths} 月 {ageInfo.remainderDays} 天
                  {props.profile.isPremature && ageInfo.correctionDays > 0
                    ? `（矫正 ${ageInfo.correctedMonths} 月）`
                    : ''}
                  {props.profile.bloodType ? ` · ${props.profile.bloodType}型` : ''}
                  {props.profile.birthWeightKg ? ` · 出生 ${props.profile.birthWeightKg}kg` : ''}
                </span>
              </span>
              <PencilLine className="w-3 h-3 text-[var(--ink-muted)] opacity-60 group-hover:opacity-100 transition-opacity shrink-0" />
            </button>

            <div className="flex items-center gap-2 shrink-0">
              {/* Daily photo capture status button (terracotta = not yet taken today, teal = taken today) */}
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                title={
                  hasTodayPhoto
                    ? `今日已拍 ${todayPhotoCount} 张，点击再拍或上传`
                    : '今日尚未拍照，点击立即拍照或上传'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                  hasTodayPhoto
                    ? 'bg-[#2f7565] dark:bg-[#5eb09c] text-white hover:opacity-90'
                    : 'bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/25 hover:opacity-90'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                {hasTodayPhoto ? (
                  <>
                    <Check className="w-3 h-3 -ml-0.5 hidden sm:inline" />
                    <span className="tabular-nums">
                      <span className="hidden sm:inline">今日</span>已拍 {todayPhotoCount}
                    </span>
                  </>
                ) : (
                  <span>
                    <span className="hidden sm:inline">今日</span>未拍
                  </span>
                )}
              </button>
            </div>
          </div>

          <h1 className="font-sans text-[22px] sm:text-2xl md:text-[32px] leading-[1.28] font-semibold tracking-tight text-[var(--ink)] tabular-nums">
            {summary.latestFeed
              ? `${isToday ? '上一顿' : `${selectedDate.slice(5)} 最后一顿`} ${summary.latestFeed.timestamp} · ${summary.latestFeed.summary}`
              : isToday
                ? '今天还没有喂奶记录'
                : `${selectedDate.slice(5)} 无喂奶记录`}
          </h1>

          {/* Live elapsed feed & wake window calm hint */}
          {(elapsedSinceFeedStr || wakeHint.awakeMins !== null) && isToday && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-secondary)] tabular-nums">
              {elapsedSinceFeedStr && (
                <span>
                  距上次喂奶 <strong className="font-medium text-[var(--ink)]">{elapsedSinceFeedStr}</strong>
                </span>
              )}
              {wakeHint.awakeMins !== null && wakeHint.windowStartStr && wakeHint.windowEndStr && (
                <span>
                  醒窗参考：已醒 {wakeHint.awakeMins} 分 · 建议小睡{' '}
                  <strong
                    className={`font-medium ${
                      wakeHint.state === 'sweet-spot'
                        ? 'text-[#2f7565] dark:text-[#5eb09c]'
                        : wakeHint.state === 'overtired'
                          ? 'text-[var(--warn)]'
                          : 'text-[var(--ink)]'
                    }`}
                  >
                    {wakeHint.windowStartStr}–{wakeHint.windowEndStr}
                  </strong>
                  {wakeHint.state === 'sweet-spot'
                    ? '（正当时）'
                    : wakeHint.state === 'overtired'
                      ? '（留意犯困信号）'
                      : ''}
                </span>
              )}
            </div>
          )}

          {/* Calm clickable line for developmental stage window + deterministic fussiness triage + health/doctor */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-0.5 text-xs">
            {activeStages.length > 0 && (
              <button
                type="button"
                onClick={() => setStageExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer transition-colors"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--warn)] shrink-0" />
                <span>当前窗口：{activeStages.map((s) => s.label).join(' / ')}</span>
                {stageExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5 opacity-60" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setTriageOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                triageOpen
                  ? 'text-[var(--accent)] font-medium'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{triageOpen ? '收起哭闹排查卡' : '哭闹排查卡'}</span>
            </button>

            <button
              type="button"
              onClick={() => setHealthOpen(true)}
              className="inline-flex items-center gap-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer transition-colors"
            >
              <Stethoscope className="w-3.5 h-3.5" />
              <span>健康与看诊</span>
            </button>
          </div>
        </div>

        {/* Expandable calm pediatric stage reference */}
        {stageExpanded && activeStages.length > 0 && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-5">
            {activeStages.map((stage) => (
              <div key={stage.id} className="space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="font-serif text-lg text-[var(--ink)]">{stage.label}</h2>
                  <span className="text-xs text-[var(--ink-muted)] whitespace-nowrap">
                    {stage.category} · 第 {stage.minDay}–{stage.maxDay} 天
                  </span>
                </div>
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                  {stage.summary}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-1">
                  <div className="space-y-1.5">
                    <p className="font-medium text-[var(--ink)]">常见表现</p>
                    <ul className="space-y-1 text-[var(--ink-secondary)] list-disc pl-4 leading-relaxed">
                      {stage.signs.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-1.5">
                    <p className="font-medium text-[var(--ink)]">应对做法</p>
                    <ul className="space-y-1 text-[var(--ink-secondary)] list-disc pl-4 leading-relaxed">
                      {stage.actions.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="flex items-start gap-2 pt-2 text-xs text-[var(--danger)] leading-relaxed">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>红线提醒：{stage.redFlags.join('；')}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Deterministic fussiness triage card (replaces baby-cry translator) */}
        {triageOpen && (
          <FussinessTriageCard
            logs={props.careLogs}
            todayStr={activeToday}
            activeStages={activeStages}
            onClose={() => setTriageOpen(false)}
          />
        )}

        {/* 4 Reorderable Color-Coded Quick Action Tiles + slim daily supplement strip */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)] shrink-0 pr-0.5">
                <UserCheck className="w-3 h-3" />
                看护
              </span>
              {CAREGIVER_OPTIONS.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setCaregiver(name)}
                  className={`px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    caregiver === name
                      ? 'bg-[var(--ink)] text-[var(--canvas)] font-medium'
                      : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3 ml-auto shrink-0">
              <button
                type="button"
                onClick={() => {
                  setQuickNote('');
                  setQuickPanel((p) => (p === 'spitup' ? 'none' : 'spitup'));
                }}
                aria-expanded={quickPanel === 'spitup'}
                aria-controls={quickPanel === 'spitup' ? 'quick-panel-detail' : undefined}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs cursor-pointer transition-colors ${
                  quickPanel === 'spitup'
                    ? `${CARE_VISUALS.spitup.dotBg} text-white font-medium`
                    : `${CARE_VISUALS.spitup.softBg} ${CARE_VISUALS.spitup.textColor} hover:opacity-85`
                }`}
              >
                <Wind className="w-3 h-3" />
                <span>吐奶/拍嗝</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingOrder((prev) => !prev);
                  if (!editingOrder) setQuickPanel('none');
                }}
                className={`inline-flex items-center gap-1.5 text-xs cursor-pointer transition-colors ${
                  editingOrder
                    ? 'text-[var(--accent)] font-medium'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>{editingOrder ? '完成排序' : '调整顺序'}</span>
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {cardOrder.map((type, idx) => renderQuickCard(type, idx))}
          </div>
          {editingOrder && (
            <p className="text-[11px] text-[var(--ink-muted)] text-right">
              可拖动卡片或点击左右箭头调整顺序，自动保存至本机
            </p>
          )}

          {selectedDate !== activeToday && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[var(--accent-soft)]/70 border border-[var(--accent)]/25 text-xs">
              <span className="text-[var(--ink-secondary)]">
                当前日历停留在 <strong className="font-mono text-[var(--ink)]">{selectedDate}</strong>（快捷奶量/尿片将记入该日期；实时计时器按实际开始日期保存）
              </span>
              <button
                type="button"
                onClick={() => setSelectedDate(activeToday)}
                className="font-medium text-[var(--accent)] underline underline-offset-4 cursor-pointer shrink-0"
              >
                切回今天
              </button>
            </div>
          )}

          {/* Slim daily supplement checklist bar (AD / D3 / custom) */}
          <SupplementChecklistBar
            selectedDate={selectedDate}
            supplements={props.supplements}
            dayLogs={dayLogs}
            onToggleSupplement={handleToggleSupplement}
            onSaveSupplements={props.onChangeSupplements}
          />
        </div>

        {/* Accidental timer switch guard */}
        {activeTimer && pendingSwitchMode && pendingSwitchMode !== activeTimer.mode && (
          <div
            role="alertdialog"
            aria-label="切换计时提醒"
            className="rounded-xl border border-[var(--warn)]/40 bg-[var(--warn-soft)] px-4 py-3 text-xs space-y-2.5"
          >
            <p className="text-[var(--ink)] font-medium">
              当前正在进行「{activeTimer.mode === 'sleep' ? '睡眠' : '亲喂'}计时」（开始于{' '}
              <span className="font-mono">{formatHHMMFromMs(activeTimer.startedAt)}</span>，已计时{' '}
              <span className="font-mono">{formatTimer(elapsedSec)}</span>），是否先保存再开始「
              {pendingSwitchMode === 'sleep' ? '睡眠' : '亲喂'}」？
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => finishTimerAndSave(activeTimer, createTimerState(pendingSwitchMode))}
                className="px-3.5 py-1.5 rounded-full bg-[var(--ink)] text-[var(--canvas)] font-medium cursor-pointer"
              >
                保存当前并开始{pendingSwitchMode === 'sleep' ? '睡眠' : '亲喂'}
              </button>
              <button
                type="button"
                onClick={() => setPendingSwitchMode(null)}
                className="px-3.5 py-1.5 rounded-full bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] cursor-pointer"
              >
                继续原计时
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTimer(createTimerState(pendingSwitchMode));
                  setPendingSwitchMode(null);
                  flashToast(`已放弃原计时，改为${pendingSwitchMode === 'sleep' ? '睡眠' : '亲喂'}计时`);
                }}
                className="px-3 py-1.5 text-[var(--danger)] hover:underline cursor-pointer"
              >
                放弃原计时直接切换
              </button>
            </div>
          </div>
        )}

        {/* Active breastfeeding bar (synced across devices) */}
        {activeTimer?.mode === 'breast' && (
          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 px-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[var(--ink-muted)] tabular-nums">
                开始于 <strong className="font-mono text-[var(--ink)]">{formatHHMMFromMs(activeTimer.startedAt)}</strong>
                {activeTimer.caregiver ? ` · ${activeTimer.caregiver}` : ''}
              </span>
              {(
                [
                  { id: 'left', label: '左侧' },
                  { id: 'right', label: '右侧' },
                  { id: 'both', label: '双侧' },
                ] as const
              ).map((side) => (
                <button
                  key={side.id}
                  type="button"
                  onClick={() => setActiveTimer((prev) => (prev ? { ...prev, breastSide: side.id } : prev))}
                  className={`px-3 py-1 rounded-full font-medium cursor-pointer transition-colors ${
                    activeTimer.breastSide === side.id
                      ? `${CARE_VISUALS.breast.dotBg} text-white`
                      : `${CARE_VISUALS.breast.softBg} ${CARE_VISUALS.breast.textColor}`
                  }`}
                >
                  {side.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => {
                  const discarded = activeTimer;
                  setActiveTimer(null);
                  flashToast('已取消本次亲喂计时', {
                    label: '恢复',
                    onUndo: () => setActiveTimer(discarded),
                  });
                }}
                className="px-2.5 py-1 rounded-full text-[var(--ink-muted)] hover:text-[var(--danger)] cursor-pointer"
              >
                放弃
              </button>
              <button
                type="button"
                onClick={() => finishTimerAndSave(activeTimer)}
                className={`px-3.5 py-1 rounded-full text-white font-medium cursor-pointer ${CARE_VISUALS.breast.dotBg}`}
              >
                结束并保存 · {formatTimer(elapsedSec)}
              </button>
            </div>
          </div>
        )}

        {/* Active sleep timer bar (synced across devices, survives screen lock) */}
        {activeTimer?.mode === 'sleep' && (
          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 px-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[var(--ink-secondary)] tabular-nums">
              <Moon className="w-3.5 h-3.5 text-[var(--ink)]" />
              <span>
                入睡开始于 <strong className="font-mono text-[var(--ink)]">{formatHHMMFromMs(activeTimer.startedAt)}</strong>
              </span>
              {activeTimer.caregiver && (
                <span className="text-[var(--ink-muted)]">· {activeTimer.caregiver}开启（已云端/本机同步）</span>
              )}
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => {
                  const discarded = activeTimer;
                  setActiveTimer(null);
                  flashToast('已取消本次睡眠计时', {
                    label: '恢复',
                    onUndo: () => setActiveTimer(discarded),
                  });
                }}
                className="px-2.5 py-1 rounded-full text-[var(--ink-muted)] hover:text-[var(--danger)] cursor-pointer"
              >
                放弃
              </button>
              <button
                type="button"
                onClick={() => finishTimerAndSave(activeTimer)}
                className={`px-3.5 py-1 rounded-full text-white font-medium cursor-pointer ${CARE_VISUALS.sleep.dotBg}`}
              >
                醒来并保存 · {formatTimer(elapsedSec)}
              </button>
            </div>
          </div>
        )}

        {/* Inline quick input strip: Formula with custom ml + optional note */}
        {quickPanel === 'formula' && (
          <div
            id="quick-panel-detail"
            ref={quickPanelRef}
            className="scroll-mt-20 space-y-3 py-3.5 px-3.5 sm:px-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ink)]">配方奶实喝量 (ml)</span>
              <button
                type="button"
                onClick={() => setQuickPanel('none')}
                aria-label="收起"
                className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-5 gap-1.5 sm:flex sm:flex-wrap">
              {[60, 90, 120, 150, 180].map((ml) => (
                <button
                  key={ml}
                  type="button"
                  onClick={() => setFormulaMl(ml)}
                  className={`py-2 sm:px-3.5 sm:py-1.5 rounded-full text-xs font-mono tabular-nums cursor-pointer ${
                    formulaMl === ml
                      ? `${CARE_VISUALS.formula.dotBg} text-white`
                      : 'bg-[var(--surface-muted)] text-[var(--ink)] hover:opacity-80'
                  }`}
                >
                  {ml}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={quickNote}
              onChange={(e) => setQuickNote(e.target.value)}
              placeholder="备注（选填，如：冲 150ml 剩 25ml）"
              className="w-full px-3 py-2 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent)]"
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFormulaMl((v) => Math.max(10, v - 10))}
                  className="px-3 py-1.5 rounded-lg bg-[var(--surface-muted)] text-xs font-mono text-[var(--ink)] cursor-pointer"
                  aria-label="减少 10 ml"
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
                  aria-label="自定义奶量毫升数"
                  className="w-20 px-2 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs font-mono tabular-nums text-[var(--ink)] text-center focus:outline-none focus:border-[var(--accent)]"
                />
                <span className="text-xs text-[var(--ink-muted)]">ml</span>
                <button
                  type="button"
                  onClick={() => setFormulaMl((v) => Math.min(500, v + 10))}
                  className="px-3 py-1.5 rounded-lg bg-[var(--surface-muted)] text-xs font-mono text-[var(--ink)] cursor-pointer"
                  aria-label="增加 10 ml"
                >
                  +10
                </button>
              </div>

              <button
                type="button"
                onClick={() => logFormula(formulaMl)}
                className={`w-full sm:w-auto px-5 py-2.5 sm:py-2 rounded-full text-xs font-medium text-white cursor-pointer whitespace-nowrap ${CARE_VISUALS.formula.dotBg}`}
              >
                保存 {formulaMl || 120} ml
              </button>
            </div>
          </div>
        )}

        {/* Inline quick input strip: Diaper type + amount + optional note */}
        {quickPanel === 'diaper' && (
          <div
            id="quick-panel-detail"
            ref={quickPanelRef}
            className="scroll-mt-20 space-y-3 py-3.5 px-3.5 sm:px-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ink)]">换尿片记录</span>
              <button
                type="button"
                onClick={() => setQuickPanel('none')}
                aria-label="收起"
                className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[var(--ink-muted)] w-8 shrink-0">类型</span>
                <div className="grid grid-cols-3 gap-1.5 flex-1 sm:flex sm:flex-none">
                  {(['湿', '大便', '混合'] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setDiaperKind(kind)}
                      className={`px-3.5 py-2 sm:py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                        diaperKind === kind
                          ? `${CARE_VISUALS.diaper.dotBg} text-white`
                          : `${CARE_VISUALS.diaper.softBg} ${CARE_VISUALS.diaper.textColor} hover:opacity-85`
                      }`}
                    >
                      {kind}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[var(--ink-muted)] w-8 shrink-0">量级</span>
                <div className="grid grid-cols-3 gap-1.5 flex-1 sm:flex sm:flex-none">
                  {(['少', '中', '大'] as const).map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setDiaperAmount(amt)}
                      className={`px-3.5 py-2 sm:py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                        diaperAmount === amt
                          ? `${CARE_VISUALS.diaper.dotBg} text-white`
                          : 'bg-[var(--surface-muted)] text-[var(--ink)] hover:opacity-80'
                      }`}
                    >
                      {amt}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {(diaperKind === '大便' || diaperKind === '混合') && (
              <div className="space-y-2.5 pt-2 border-t border-[var(--border)]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[var(--ink-muted)] w-8 shrink-0">颜色</span>
                  {STOOL_COLORS.map((c) => {
                    const active = stoolColor === c.value;
                    return (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => setStoolColor(active ? '' : c.value)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--ink)] text-[var(--canvas)] font-medium'
                            : 'bg-[var(--surface-muted)] text-[var(--ink)] hover:opacity-85'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/10 shrink-0"
                          style={{ backgroundColor: c.swatch }}
                        />
                        <span>{c.value}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[var(--ink-muted)] w-8 shrink-0">性状</span>
                  {STOOL_TEXTURES.map((tex) => {
                    const active = stoolTexture === tex;
                    return (
                      <button
                        key={tex}
                        type="button"
                        onClick={() => setStoolTexture(active ? '' : tex)}
                        className={`px-2.5 py-1 rounded-full text-xs cursor-pointer transition-colors ${
                          active
                            ? `${CARE_VISUALS.diaper.dotBg} text-white font-medium`
                            : 'bg-[var(--surface-muted)] text-[var(--ink)] hover:opacity-85'
                        }`}
                      >
                        {tex}
                      </button>
                    );
                  })}
                </div>
                {(stoolColor === '偏白/灰' || stoolColor === '带血丝') && (
                  <p className="text-[11px] text-[var(--danger)]">
                    提示：异常便色建议拍照留存并及时咨询儿科医生。
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={quickNote}
                onChange={(e) => setQuickNote(e.target.value)}
                placeholder="备注（选填，如：已涂护臀膏、换前哭闹）"
                className="flex-1 px-3 py-2 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => logDiaper(diaperKind, diaperAmount)}
                className={`w-full sm:w-auto px-5 py-2.5 sm:py-2 rounded-full text-xs font-medium text-white cursor-pointer whitespace-nowrap ${CARE_VISUALS.diaper.dotBg}`}
              >
                保存 · {diaperKind}（{diaperAmount}）
              </button>
            </div>
          </div>
        )}

        {/* Inline quick input strip: Spit-up / Burping one-tap chips */}
        {quickPanel === 'spitup' && (
          <div
            id="quick-panel-detail"
            ref={quickPanelRef}
            className="scroll-mt-20 space-y-3 py-3.5 px-3.5 sm:px-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ink)]">吐奶 / 拍嗝快捷记录</span>
              <button
                type="button"
                onClick={() => setQuickPanel('none')}
                aria-label="收起"
                className="min-w-[36px] min-h-[36px] -mr-2 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={quickNote}
              onChange={(e) => setQuickNote(e.target.value)}
              placeholder="备注（选填，如：喂后 10 分钟、量约一口）"
              className="w-full px-3 py-2 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SPITUP_KINDS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => logSpitup(item.value)}
                  className={`px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    item.alert
                      ? 'bg-[var(--danger-soft)] text-[var(--danger)] hover:opacity-90'
                      : `${CARE_VISUALS.spitup.softBg} ${CARE_VISUALS.spitup.textColor} hover:opacity-90`
                  }`}
                >
                  <p className="text-xs font-semibold">{item.value}</p>
                  <p className="text-[11px] opacity-80 mt-0.5">{item.desc}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Single flat underline tab bar */}
        <nav
          className="flex flex-wrap items-center gap-x-5 sm:gap-x-7 gap-y-1 border-b border-[var(--border)] pb-0.5"
          role="tablist"
          aria-label="日常视图"
        >
          {(
            [
              { id: 'care', label: '照护时间线' },
              { id: 'photos', label: '照片时光' },
              { id: 'growth', label: '生长曲线' },
              { id: 'milestones', label: '疫苗与里程碑' },
              { id: 'keepsake', label: '月刊' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`pb-2.5 text-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors border-b-2 ${
                  active
                    ? 'text-[var(--ink)] font-semibold border-[var(--ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="fixed bottom-6 sm:bottom-8 left-1/2 -translate-x-1/2 z-50 px-4 sm:px-5 py-2.5 rounded-full bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium shadow-xl no-print flex items-center gap-3 max-w-[92vw]"
        >
          <span className="truncate">{toast.message}</span>
          {toast.onUndo && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.onUndo;
                setToast(null);
                if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
                fn?.();
              }}
              className="underline underline-offset-2 font-semibold text-[var(--canvas)] bg-[var(--canvas)]/15 px-2.5 py-0.5 rounded-full shrink-0 cursor-pointer hover:bg-[var(--canvas)]/25"
            >
              {toast.undoLabel || '撤销'}
            </button>
          )}
        </div>
      )}

      {activeTab === 'care' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="日常记录视图"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-muted)] text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={careSubView === 'timeline'}
                onClick={() => setCareSubView('timeline')}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                  careSubView === 'timeline'
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                当日时间线
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={careSubView === 'trends'}
                onClick={() => setCareSubView('trends')}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                  careSubView === 'trends'
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>趋势分析</span>
              </button>
            </div>
          </div>

          {careSubView === 'timeline' ? (
            <div className="space-y-8">
              <DateStripCalendar
                selectedDate={selectedDate}
                todayStr={activeToday}
                logs={props.careLogs}
                onSelectDate={setSelectedDate}
              />
              <CareTimeline
                logs={dayLogs}
                canDelete
                onDeleteLog={(id) => {
                  const deleted = props.careLogs.find((l) => l.id === id);
                  props.onDeleteCareLog(id);
                  flashToast(
                    deleted ? `已移入回收站 · ${deleted.summary}` : '已移入 30 天回收站',
                    deleted && props.onRestoreCareLogById
                      ? {
                          label: '撤销',
                          onUndo: () => {
                            props.onRestoreCareLogById?.(id);
                            flashToast(`已恢复 · ${deleted.summary}`);
                          },
                        }
                      : undefined
                  );
                }}
                onEditLog={(item) => setEditorState({ open: true, item })}
                onBackfill={() => setEditorState({ open: true, item: null, defaultType: 'formula' })}
              />
            </div>
          ) : (
            <CareTrendsView logs={props.careLogs} todayStr={activeToday} />
          )}
        </div>
      )}

      {activeTab === 'photos' && (
        <TimelineSandbox
          entries={props.timeline}
          totalCount={props.timelinePagination?.totalCount}
          monthCounts={props.timelinePagination?.monthCounts}
          hasMore={props.timelinePagination?.hasMore}
          loadingMore={props.timelinePagination?.loadingMore}
          onLoadMore={props.timelinePagination?.onLoadMore}
          onLoadMonth={props.timelinePagination?.onLoadMonth}
          defaultAgeDays={ageInfo.actualDays}
          birthDate={props.profile.birthDate}
          canWrite
          canDelete
          onAddEntry={(entry) => {
            props.onAddTimeline(entry);
            flashToast(`已收藏 · ${entry.title}`);
          }}
          onUpdateEntry={
            props.onUpdateTimeline
              ? (updated) => {
                  props.onUpdateTimeline?.(updated);
                  flashToast(`已更新 · ${updated.title}`);
                }
              : undefined
          }
          onToggleHeart={props.onToggleHeart}
          onDeleteEntry={(id) => {
            const deleted = props.timeline.find((e) => e.id === id);
            props.onDeleteTimeline(id);
            flashToast(
              deleted ? `已移入回收站 · ${deleted.title}` : '已移入 30 天回收站',
              deleted && props.onRestoreTimelineById
                ? {
                    label: '撤销',
                    onUndo: () => {
                      props.onRestoreTimelineById?.(id);
                      flashToast(`已恢复 · ${deleted.title}`);
                    },
                  }
                : undefined
            );
          }}
        />
      )}

      {activeTab === 'growth' && (
        <Suspense
          fallback={
            <div className="py-12 text-center text-xs text-[var(--ink-muted)]">
              正在加载生长曲线…
            </div>
          }
        >
          <GrowthCurveSandbox
            profile={props.profile}
            records={props.growthRecords}
            canWrite
            canDelete
            onAddRecord={(rec) => {
              props.onAddGrowth(rec);
              flashToast('已保存本次体检记录');
            }}
            onUpdateRecord={
              props.onUpdateGrowth
                ? (rec) => {
                    props.onUpdateGrowth?.(rec);
                    flashToast('已更新体检记录');
                  }
                : undefined
            }
            onDeleteRecord={(id) => {
              props.onDeleteGrowth(id);
              flashToast('已移入 30 天回收站');
            }}
          />
        </Suspense>
      )}

      {activeTab === 'milestones' && (
        <Suspense
          fallback={
            <div className="py-12 text-center text-xs text-[var(--ink-muted)]">
              正在加载疫苗与发育日程…
            </div>
          }
        >
          <VaccineMilestoneSandbox
            profile={props.profile}
            vaccines={props.vaccines}
            milestones={props.milestones}
            solids={props.solids}
            canWrite
            onToggleVaccine={props.onToggleVaccine}
            onToggleMilestone={props.onToggleMilestone}
            onSaveVaccine={
              props.onSaveVaccine
                ? (item, isNew) => {
                    props.onSaveVaccine?.(item, isNew);
                    flashToast(isNew ? `已添加 ${item.name}` : `已保存 ${item.name}`);
                  }
                : undefined
            }
            onDeleteVaccine={
              props.onDeleteVaccine
                ? (id) => {
                    const deleted = props.vaccines.find((v) => v.id === id);
                    props.onDeleteVaccine?.(id);
                    flashToast(
                      deleted ? `已删除「${deleted.name}」` : '已删除该疫苗记录',
                      deleted && props.onSaveVaccine
                        ? {
                            label: '撤销',
                            onUndo: () => {
                              props.onSaveVaccine?.(deleted, true);
                              flashToast(`已恢复「${deleted.name}」`);
                            },
                          }
                        : undefined
                    );
                  }
                : undefined
            }
            onSaveMilestone={
              props.onSaveMilestone
                ? (item, isNew) => {
                    props.onSaveMilestone?.(item, isNew);
                    flashToast(isNew ? `已添加「${item.title}」` : `已保存「${item.title}」`);
                  }
                : undefined
            }
            onDeleteMilestone={
              props.onDeleteMilestone
                ? (id) => {
                    const deleted = props.milestones.find((m) => m.id === id);
                    props.onDeleteMilestone?.(id);
                    flashToast(
                      deleted ? `已删除「${deleted.title}」` : '已删除该里程碑',
                      deleted && props.onSaveMilestone
                        ? {
                            label: '撤销',
                            onUndo: () => {
                              props.onSaveMilestone?.(deleted, true);
                              flashToast(`已恢复「${deleted.title}」`);
                            },
                          }
                        : undefined
                    );
                  }
                : undefined
            }
            onChangeSolids={props.onChangeSolids}
          />
        </Suspense>
      )}

      {activeTab === 'keepsake' && (
        <Suspense
          fallback={
            <div className="py-12 text-center text-xs text-[var(--ink-muted)]">
              正在生成月度成长手账…
            </div>
          }
        >
          <MonthlyKeepsakeView
            profile={props.profile}
            todayStr={activeToday}
            timeline={props.timeline}
            careLogs={props.careLogs}
            growthRecords={props.growthRecords}
            milestones={props.milestones}
          />
        </Suspense>
      )}

      <div className="pt-8 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--ink-muted)] no-print">
        <span>本地存储 · 不上传云端</span>
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => {
              const url = `${window.location.origin}/?view=elder`;
              if (navigator.clipboard?.writeText) {
                navigator.clipboard
                  .writeText(url)
                  .then(() => flashToast('已复制长辈专属链接（打开直达长辈相册）'))
                  .catch(() => flashToast(`长辈链接：${url}`));
              } else {
                flashToast(`长辈链接：${url}`);
              }
            }}
            className="hover:text-[var(--ink)] underline underline-offset-4 cursor-pointer"
          >
            复制长辈专属链接
          </button>
          <PWAInstallButton />
          <button
            type="button"
            onClick={props.onOpenAdmin}
            className="hover:text-[var(--ink)] underline underline-offset-4 cursor-pointer"
          >
            安全控制台
          </button>
        </div>
      </div>

      {profileOpen && (
        <BabyProfileSheet
          profile={props.profile}
          onSave={(next) => {
            props.onChangeProfile(next);
            flashToast(`已更新「${next.nickname}」档案`);
          }}
          onClose={() => setProfileOpen(false)}
        />
      )}

      {editorState.open && (
        <CareLogEditorSheet
          initial={editorState.item}
          defaultDate={selectedDate}
          defaultType={editorState.defaultType}
          defaultCaregiver={caregiver}
          supplements={props.supplements}
          onSave={(saved, isEdit) => {
            if (isEdit) {
              props.onUpdateCareLog(saved);
              flashToast(`已修订 · ${saved.summary}`);
            } else {
              props.onAddCareLog(saved);
              flashToast(`已补记 · ${saved.summary}`);
            }
          }}
          onDelete={(id) => {
            const deleted = props.careLogs.find((l) => l.id === id);
            props.onDeleteCareLog(id);
            flashToast(
              deleted ? `已移入回收站 · ${deleted.summary}` : '已移入 30 天回收站',
              deleted && props.onRestoreCareLogById
                ? {
                    label: '撤销',
                    onUndo: () => {
                      props.onRestoreCareLogById?.(id);
                      flashToast(`已恢复 · ${deleted.summary}`);
                    },
                  }
                : undefined
            );
          }}
          onClose={() => setEditorState({ open: false, item: null })}
        />
      )}

      {healthOpen && (
        <HealthAndSummarySheet
          profile={props.profile}
          careLogs={props.careLogs}
          healthLogs={props.healthLogs}
          onAddHealthLog={(h) => {
            props.onAddHealthLog(h);
            flashToast('已保存健康记录');
          }}
          onDeleteHealthLog={(id) => {
            props.onDeleteHealthLog(id);
            flashToast('已删除健康记录');
          }}
          onClose={() => setHealthOpen(false)}
        />
      )}

      {cameraOpen && (
        <QuickPhotoCaptureSheet
          ageDays={ageInfo.actualDays}
          birthDate={props.profile.birthDate}
          todayStr={activeToday}
          todayCount={todayPhotoCount}
          existingEntries={props.timeline}
          onSave={(entry) => {
            props.onAddTimeline(entry);
            const isToday = entry.date === activeToday;
            flashToast(
              entry.mediaType === 'video'
                ? isToday
                  ? '已保存今日视频到家庭相册'
                  : `已将 ${entry.date} 视频归入时间线`
                : entry.exifStripped
                  ? isToday
                    ? '已保存今日照片 · EXIF 已本地抹除'
                    : `已将 ${entry.date} 照片归入时间线 · EXIF 已抹除`
                  : isToday
                    ? '已将高清原图保存至家庭相册'
                    : `已将 ${entry.date} 高清原图归入时间线`
            );
          }}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </div>
  );
}
