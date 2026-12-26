import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { OfflineIndicator } from './components/PWAInstallButton';
import {
  AuditLogEntry,
  BabyProfile,
  DEFAULT_BABY_PROFILE,
  TrashItem,
} from './data/domainTypes';
import {
  ActiveTimerState,
  CareLogItem,
  DEFAULT_SUPPLEMENTS,
  GrowthRecord,
  HealthLogItem,
  MilestoneItem,
  SEED_CARE_LOGS,
  SEED_GROWTH_RECORDS,
  SEED_HEALTH_LOGS,
  SEED_MILESTONES,
  SEED_TIMELINE,
  SEED_VACCINES,
  SupplementItem,
  TimelineEntry,
  VaccineItem,
} from './data/sandboxSeed';
import { DEFAULT_SOLIDS, SolidFoodItem } from './data/solidsData';
import {
  compareTimelineEntriesDesc,
  computeBabyAgeTag,
  formatMonthKey,
  formatMonthLabel,
  getTodayLocalStr,
  nowHHMM,
} from './utils/dateLocal';
import {
  deleteMediaRef,
  isIdbMediaRef,
  loadMediaBlobForUpload,
  saveMediaDataUrl,
  saveMediaFile,
} from './utils/mediaStore';
import {
  LanSessionRole,
  ServerStats,
  TimelineCursor,
  TimelineMonthCount,
  deleteServerItem,
  extractServerMediaId,
  fetchMediaRange,
  fetchServerState,
  fetchServerVersions,
  fetchTimelinePage,
  isServerMediaRef,
  loginWithPasscode,
  logoutLanSession,
  probeLanServer,
  pushCollection,
  resolveMediaPlayUrl,
  sendElderInteractOnServer,
  setupFamilyPasscode,
  subscribeServerEvents,
  updateElderPasscodeOnServer,
  uploadMediaThumbToServer,
  upsertServerItem,
} from './utils/lanSync';
import {
  parseJpegExifTimestamp,
  parseMp4CreationTimestampFromReader,
} from './utils/mediaMetadata';
import { createVideoPosterBlob, prepareImageInBackground } from './utils/mediaThumb';
import { computeFastFileHashFromParts, computeImageDHash } from './utils/vaultCrypto';
import { loadLocalState, saveLocalState } from './utils/storage';
import { LanConnectionState } from './components/LanServerPanel';

import { ParentSanctuary } from './components/ParentSanctuary';

const loadElderGalleryView = () =>
  import('./components/ElderGalleryView').then((m) => ({ default: m.ElderGalleryView }));
const loadAdminConsoleView = () =>
  import('./components/AdminConsoleView').then((m) => ({ default: m.AdminConsoleView }));

const ElderGalleryView = lazy(loadElderGalleryView);
const AdminConsoleView = lazy(loadAdminConsoleView);

type AppMode = 'parent' | 'elder' | 'admin';

const TIMELINE_PAGE_SIZE = 60;
const NON_TIMELINE_KEYS = [
  'profile',
  'careLogs',
  'supplements',
  'healthLogs',
  'growthRecords',
  'vaccines',
  'milestones',
  'solids',
  'trashItems',
  'auditLogs',
  'tombstones',
  'activeTimer',
];

const STORAGE_KEYS = {
  theme: 'shiguang:theme',
  profile: 'shiguang:profile',
  timeline: 'shiguang:timeline',
  careLogs: 'shiguang:careLogs:v4',
  supplements: 'shiguang:supplements',
  healthLogs: 'shiguang:healthLogs',
  growth: 'shiguang:growth',
  vaccines: 'shiguang:vaccines',
  milestones: 'shiguang:milestones',
  solids: 'shiguang:solids',
  trash: 'shiguang:trash',
  audit: 'shiguang:audit',
  checklist: 'shiguang:checklist',
  pendingOfflineKeys: 'shiguang:pendingOfflineKeys',
  tombstones: 'shiguang:tombstones',
  activeTimer: 'shiguang:activeTimer',
  demoHintDismissed: 'shiguang:demoHintDismissed',
};

interface DeletionTombstone {
  id: string;
  deletedAt: number;
}

function normalizeActiveTimer(raw: unknown): ActiveTimerState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ActiveTimerState>;
  if ((obj.mode !== 'breast' && obj.mode !== 'sleep') || typeof obj.startedAt !== 'number') {
    return null;
  }
  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `tm-${obj.startedAt}`,
    mode: obj.mode,
    startedAt: obj.startedAt,
    breastSide: obj.breastSide,
    caregiver: typeof obj.caregiver === 'string' ? obj.caregiver : undefined,
  };
}

function nowTimeStr(): string {
  return nowHHMM();
}

function getInitialViewParam(): 'parent' | 'elder' | 'admin' | null {
  if (typeof window === 'undefined') return null;
  const v = new URLSearchParams(window.location.search).get('view');
  if (v === 'elder' || v === 'parent' || v === 'admin') return v;
  return null;
}

export default function App() {
  const initialView = getInitialViewParam();
  const [elderLockedView, setElderLockedView] = useState<boolean>(() => initialView === 'elder');
  const [mode, setMode] = useState<AppMode>(() => initialView || 'parent');
  const [inlinePasscode, setInlinePasscode] = useState('');
  const [showInlinePasscode, setShowInlinePasscode] = useState(false);
  const [inlineAuthError, setInlineAuthError] = useState('');
  const [demoHintDismissed, setDemoHintDismissed] = useState<boolean>(() =>
    loadLocalState(STORAGE_KEYS.demoHintDismissed, false)
  );
  const [todayStr, setTodayStr] = useState<string>(getTodayLocalStr);
  const [storageWarning, setStorageWarning] = useState<string>('');
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    loadLocalState(STORAGE_KEYS.theme, false)
  );
  const [profile, setProfile] = useState<BabyProfile>(() =>
    loadLocalState(STORAGE_KEYS.profile, DEFAULT_BABY_PROFILE)
  );
  const [trashItems, setTrashItems] = useState<TrashItem[]>(() =>
    loadLocalState(STORAGE_KEYS.trash, [])
  );
  const trashItemsRef = useRef<TrashItem[]>(trashItems);
  useEffect(() => {
    trashItemsRef.current = trashItems;
  }, [trashItems]);
  const [tombstones, setTombstones] = useState<DeletionTombstone[]>(() =>
    loadLocalState(STORAGE_KEYS.tombstones, [])
  );
  const tombstonesRef = useRef<DeletionTombstone[]>(tombstones);
  useEffect(() => {
    tombstonesRef.current = tombstones;
  }, [tombstones]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() =>
    loadLocalState(STORAGE_KEYS.audit, [
      {
        id: 'audit-init',
        timestamp: nowTimeStr(),
        role: 'admin',
        action: '初始化本地空间',
        detail: '已加载默认家庭手记与安全基线',
      },
    ])
  );

  const [timeline, setTimeline] = useState<TimelineEntry[]>(() =>
    loadLocalState(STORAGE_KEYS.timeline, SEED_TIMELINE)
  );
  const [careLogs, setCareLogs] = useState<CareLogItem[]>(() =>
    loadLocalState(STORAGE_KEYS.careLogs, SEED_CARE_LOGS)
  );
  const [supplements, setSupplements] = useState<SupplementItem[]>(() =>
    loadLocalState(STORAGE_KEYS.supplements, DEFAULT_SUPPLEMENTS)
  );
  const [healthLogs, setHealthLogs] = useState<HealthLogItem[]>(() =>
    loadLocalState(STORAGE_KEYS.healthLogs, SEED_HEALTH_LOGS)
  );
  const [growthRecords, setGrowthRecords] = useState<GrowthRecord[]>(() =>
    loadLocalState(STORAGE_KEYS.growth, SEED_GROWTH_RECORDS)
  );
  const [vaccines, setVaccines] = useState<VaccineItem[]>(() =>
    loadLocalState(STORAGE_KEYS.vaccines, SEED_VACCINES)
  );
  const [milestones, setMilestones] = useState<MilestoneItem[]>(() =>
    loadLocalState(STORAGE_KEYS.milestones, SEED_MILESTONES)
  );
  const [solids, setSolids] = useState<SolidFoodItem[]>(() =>
    loadLocalState(STORAGE_KEYS.solids, DEFAULT_SOLIDS)
  );
  const [checkedIds, setCheckedIds] = useState<string[]>(() =>
    loadLocalState(STORAGE_KEYS.checklist, ['host-tailscale', 'strip-exif'])
  );
  const [activeTimer, setActiveTimer] = useState<ActiveTimerState | null>(() =>
    normalizeActiveTimer(loadLocalState<unknown>(STORAGE_KEYS.activeTimer, null))
  );

  // Local SQLite / LAN server sync state
  const [lanStatus, setLanStatus] = useState<LanConnectionState>('checking');
  const [lanNeedsSetup, setLanNeedsSetup] = useState(false);
  const [lanAuthEnabled, setLanAuthEnabled] = useState(false);
  const [lanElderPasscodeEnabled, setLanElderPasscodeEnabled] = useState(false);
  const [lanEnvPasscode, setLanEnvPasscode] = useState(false);
  const [lanRole, setLanRole] = useState<LanSessionRole>('admin');
  const [lanStats, setLanStats] = useState<ServerStats | null>(null);
  const [lanLastSyncedAt, setLanLastSyncedAt] = useState('');
  const [lanBusy, setLanBusy] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [lanMessage, setLanMessage] = useState('');
  const [lanHydrated, setLanHydrated] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [remoteApplySeq, setRemoteApplySeq] = useState(0);
  const [remoteSyncNotice, setRemoteSyncNotice] = useState<{ seq: number; message: string } | null>(
    null
  );
  // Timeline pagination state (safe progressive loading for large archives)
  const [timelineTotalCount, setTimelineTotalCount] = useState<number | null>(null);
  const [timelineMonthCounts, setTimelineMonthCounts] = useState<TimelineMonthCount[] | null>(
    null
  );
  const [timelineHasMore, setTimelineHasMore] = useState(false);
  const [timelineLoadingMore, setTimelineLoadingMore] = useState(false);
  const timelineFullyLoadedRef = useRef(true);
  const timelineNextCursorRef = useRef<TimelineCursor | null>(null);
  const timelineNextOffsetRef = useRef(0);
  const timelineLoadedMonthsRef = useRef<Set<string>>(new Set());
  const timelineLoadingMoreRef = useRef(false);
  const timelineFullLoadPromiseRef = useRef<Promise<TimelineEntry[]> | null>(null);
  const versionsRef = useRef<Record<string, number>>({});
  const lastPushedValRef = useRef<Record<string, unknown>>({});
  const dirtyKeysRef = useRef<Set<string>>(new Set());
  const lastPersistedRef = useRef<Record<string, unknown> | null>(null);
  const pendingLocalWritesRef = useRef<Map<string, unknown>>(new Map());
  const applyingRemoteRef = useRef(false);
  const silentSyncInFlightRef = useRef(false);
  const flushInFlightRef = useRef(false);
  const flushQueuedRef = useRef(false);
  const timelineRef = useRef<TimelineEntry[]>(timeline);
  timelineRef.current = timeline;
  const lanBusyRef = useRef(lanBusy);
  lanBusyRef.current = lanBusy;

  function applySessionRole(nextRole: LanSessionRole | null | undefined) {
    if (nextRole === 'elder') {
      setLanRole('elder');
      setElderLockedView(true);
      setMode('elder');
    } else if (nextRole === 'admin') {
      setLanRole('admin');
      const urlLocked = getInitialViewParam() === 'elder';
      setElderLockedView(urlLocked);
      if (urlLocked) setMode('elder');
    }
  }

  // Auto-roll todayStr past midnight or when returning to foreground
  useEffect(() => {
    const syncDate = () => {
      const next = getTodayLocalStr();
      setTodayStr((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(syncDate, 60000);
    document.addEventListener('visibilitychange', syncDate);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncDate);
    };
  }, []);

  const persist = <T,>(key: string, value: T) => {
    const ok = saveLocalState(key, value);
    if (!ok) {
      setStorageWarning('本地缓存空间已接近上限，建议前往「安全控制台」导出加密备份并清理旧数据。');
    }
  };

  function flushPendingLocalStorage() {
    if (pendingLocalWritesRef.current.size === 0) return;
    for (const [storageKey, val] of pendingLocalWritesRef.current.entries()) {
      persist(storageKey, val);
    }
    pendingLocalWritesRef.current.clear();
  }

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    persist(STORAGE_KEYS.theme, darkMode);
  }, [darkMode]);

  function getDeletedIdSet(extra?: DeletionTombstone[]): Set<string> {
    const cutoff = Date.now() - 30 * 86400000;
    const set = new Set<string>();
    for (const t of tombstonesRef.current) {
      if (t && t.id && t.deletedAt >= cutoff) set.add(t.id);
    }
    if (extra) {
      for (const t of extra) {
        if (t && t.id && t.deletedAt >= cutoff) set.add(t.id);
      }
    }
    return set;
  }

  function recordTombstone(id: string) {
    if (!id) return;
    const now = Date.now();
    const cutoff = now - 30 * 86400000;
    setTombstones((prev) => [
      { id, deletedAt: now },
      ...prev.filter((t) => t.id !== id && t.deletedAt >= cutoff).slice(0, 199),
    ]);
  }

  function clearTombstone(id: string) {
    if (!id) return;
    setTombstones((prev) => prev.filter((t) => t.id !== id));
  }

  function mergeById<T extends { id: string }>(
    local: T[],
    remote: T[],
    deletedIds: Set<string> = getDeletedIdSet(),
    preferLocalOnSameId = false
  ): T[] {
    const map = new Map<string, T>();
    for (const item of remote) {
      if (!deletedIds.has(item.id)) map.set(item.id, item);
    }
    for (const item of local) {
      if (deletedIds.has(item.id)) continue;
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, item);
      } else if (preferLocalOnSameId) {
        const localRec = item as unknown as Record<string, unknown>;
        const remoteRec = existing as unknown as Record<string, unknown>;
        if (
          Array.isArray(localRec.familyNotes) ||
          Array.isArray(remoteRec.familyNotes) ||
          typeof localRec.hearts === 'number' ||
          typeof remoteRec.hearts === 'number'
        ) {
          const localNotes = Array.isArray(localRec.familyNotes)
            ? (localRec.familyNotes as Array<{ id: string }>)
            : [];
          const remoteNotes = Array.isArray(remoteRec.familyNotes)
            ? (remoteRec.familyNotes as Array<{ id: string }>)
            : [];
          const noteMap = new Map<string, { id: string }>();
          for (const n of remoteNotes) noteMap.set(n.id, n);
          for (const n of localNotes) if (!noteMap.has(n.id)) noteMap.set(n.id, n);
          map.set(item.id, {
            ...existing,
            ...item,
            hearts: Math.max(Number(localRec.hearts || 0), Number(remoteRec.hearts || 0)),
            heartedByElder: Boolean(localRec.heartedByElder || remoteRec.heartedByElder),
            familyNotes: Array.from(noteMap.values()),
          } as T);
        } else {
          map.set(item.id, item);
        }
      }
    }
    return Array.from(map.values());
  }

  function mergeConflictValue(key: string, localVal: unknown, remoteVal: unknown): unknown | null {
    if (key === 'activeTimer') {
      const localTimer = normalizeActiveTimer(localVal);
      const remoteTimer = normalizeActiveTimer(remoteVal);
      if (!localTimer && !remoteTimer) return null;
      if (!localTimer) return null; // Local explicitly stopped/cleared timer
      if (!remoteTimer) return localTimer; // Local started a timer after remote stopped
      return localTimer.startedAt >= remoteTimer.startedAt ? localTimer : remoteTimer;
    }
    if (Array.isArray(localVal) && Array.isArray(remoteVal)) {
      if (key === 'tombstones') {
        return mergeById(
          localVal as DeletionTombstone[],
          remoteVal as DeletionTombstone[],
          new Set(),
          true
        );
      }
      return mergeById(
        localVal as Array<{ id: string }>,
        remoteVal as Array<{ id: string }>,
        getDeletedIdSet(),
        true
      );
    }
    if (
      localVal &&
      typeof localVal === 'object' &&
      !Array.isArray(localVal) &&
      remoteVal &&
      typeof remoteVal === 'object' &&
      !Array.isArray(remoteVal)
    ) {
      return {
        ...(remoteVal as Record<string, unknown>),
        ...(localVal as Record<string, unknown>),
      };
    }
    return null;
  }

  function applyRemoteCollections(collections: Record<string, { value: unknown; version: number }>) {
    applyingRemoteRef.current = true;
    const setIf = <T,>(key: string, setter: (v: T) => void) => {
      const rec = collections[key];
      if (!rec) return;
      versionsRef.current[key] = rec.version;
      lastPushedValRef.current[key] = rec.value;
      dirtyKeysRef.current.delete(key);
      setter(rec.value as T);
    };
    setIf<BabyProfile>('profile', setProfile);
    setIf<CareLogItem[]>('careLogs', setCareLogs);
    setIf<TimelineEntry[]>('timeline', setTimeline);
    setIf<SupplementItem[]>('supplements', setSupplements);
    setIf<HealthLogItem[]>('healthLogs', setHealthLogs);
    setIf<GrowthRecord[]>('growthRecords', setGrowthRecords);
    setIf<VaccineItem[]>('vaccines', setVaccines);
    setIf<MilestoneItem[]>('milestones', setMilestones);
    setIf<SolidFoodItem[]>('solids', setSolids);
    setIf<TrashItem[]>('trashItems', setTrashItems);
    setIf<AuditLogEntry[]>('auditLogs', setAuditLogs);
    setIf<DeletionTombstone[]>('tombstones', setTombstones);
    if (collections.activeTimer) {
      const rec = collections.activeTimer;
      const normalized = normalizeActiveTimer(rec.value);
      versionsRef.current.activeTimer = rec.version;
      lastPushedValRef.current.activeTimer = normalized;
      dirtyKeysRef.current.delete('activeTimer');
      setActiveTimer(normalized);
    }
    setRemoteApplySeq((seq) => seq + 1);
  }

  function getLocalSyncMap(): Record<string, unknown> {
    return {
      profile,
      careLogs,
      timeline,
      supplements,
      healthLogs,
      growthRecords,
      vaccines,
      milestones,
      solids,
      trashItems,
      auditLogs,
      tombstones,
      activeTimer,
    };
  }

  function adjustTimelineMetaForDelta(delta: number, dateStr?: string) {
    if (timelineTotalCount !== null) {
      setTimelineTotalCount((prev) => (prev === null ? null : Math.max(0, prev + delta)));
    }
    const monthKey = dateStr ? formatMonthKey(dateStr) : '';
    if (monthKey && timelineMonthCounts !== null) {
      setTimelineMonthCounts((prev) => {
        if (prev === null) return null;
        const idx = prev.findIndex((m) => m.key === monthKey);
        if (idx === -1) {
          if (delta <= 0) return prev;
          return [...prev, { key: monthKey, count: delta }].sort((a, b) =>
            b.key.localeCompare(a.key)
          );
        }
        const nextCount = prev[idx].count + delta;
        if (nextCount <= 0) return prev.filter((_, i) => i !== idx);
        return prev.map((m, i) => (i === idx ? { ...m, count: nextCount } : m));
      });
    }
  }

  function resetTimelinePaginationFull() {
    timelineFullyLoadedRef.current = true;
    timelineNextCursorRef.current = null;
    timelineNextOffsetRef.current = 0;
    timelineLoadedMonthsRef.current.clear();
    setTimelineHasMore(false);
    setTimelineTotalCount(null);
    setTimelineMonthCounts(null);
  }

  function mergeTimelinePageItems(
    existing: TimelineEntry[],
    incoming: TimelineEntry[],
    deletedIds?: Set<string>
  ): TimelineEntry[] {
    const map = new Map<string, TimelineEntry>();
    for (const item of existing) {
      if (item?.id && !deletedIds?.has(item.id)) map.set(item.id, item);
    }
    for (const item of incoming) {
      if (item?.id && !deletedIds?.has(item.id)) map.set(item.id, item);
    }
    return Array.from(map.values()).sort(compareTimelineEntriesDesc);
  }

  async function pullAllFromServer(seedMissing = false) {
    setLanBusy(true);
    setLanMessage('');
    try {
      const preliminaryPending = loadLocalState<string[]>(STORAGE_KEYS.pendingOfflineKeys, []);
      const hasPendingTimeline = preliminaryPending.includes('timeline');

      let collectionsMap: Record<string, { value: unknown; version: number }> = {};
      let stats: ServerStats;
      let role: LanSessionRole;

      if (hasPendingTimeline) {
        // Offline pending edits to timeline require full fetch for lossless 3-way merge
        const res = await fetchServerState();
        if (!res.ok) {
          if (res.authRequired) {
            setLanStatus('auth-required');
            setLanHydrated(false);
          } else {
            setLanStatus('offline');
            setLanHydrated(false);
          }
          return;
        }
        collectionsMap = { ...res.collections };
        stats = res.stats;
        role = res.role;
        resetTimelinePaginationFull();
      } else {
        // Fast paginated startup: pull small collections + first page of timeline in parallel
        const [stateRes, pageRes] = await Promise.all([
          fetchServerState(NON_TIMELINE_KEYS),
          fetchTimelinePage<TimelineEntry>({
            limit: TIMELINE_PAGE_SIZE,
            offset: 0,
            includeMonths: true,
          }),
        ]);
        if (!stateRes.ok || !pageRes.ok) {
          const authRequired =
            (!stateRes.ok && stateRes.authRequired) || (!pageRes.ok && pageRes.authRequired);
          if (authRequired) {
            setLanStatus('auth-required');
            setLanHydrated(false);
          } else {
            setLanStatus('offline');
            setLanHydrated(false);
          }
          return;
        }
        collectionsMap = { ...stateRes.collections };
        stats = stateRes.stats;
        role = stateRes.role;
        timelineLoadedMonthsRef.current.clear();

        if (pageRes.exists || pageRes.total > 0 || pageRes.version > 0) {
          collectionsMap.timeline = {
            value: pageRes.items,
            version: pageRes.version,
          };
          timelineFullyLoadedRef.current = !pageRes.hasMore;
          timelineNextCursorRef.current = pageRes.nextCursor;
          timelineNextOffsetRef.current = pageRes.nextOffset;
          setTimelineHasMore(pageRes.hasMore);
          setTimelineTotalCount(pageRes.total);
          setTimelineMonthCounts(pageRes.months ?? null);
        } else {
          resetTimelinePaginationFull();
        }
      }

      setLanStats(stats);
      applySessionRole(role);
      const isElderSession = role === 'elder';
      const pendingKeys = isElderSession ? [] : preliminaryPending;
      const pendingSet = new Set(pendingKeys);
      const localMapSnapshot = getLocalSyncMap();
      const keys = Object.keys(collectionsMap);
      let mergedOfflineCount = 0;

      if (keys.length > 0) {
        const resolvedCollections: Record<string, { value: unknown; version: number }> = {
          ...collectionsMap,
        };
        const remoteTombstones = Array.isArray(collectionsMap.tombstones?.value)
          ? (collectionsMap.tombstones.value as DeletionTombstone[])
          : [];
        const deletedIds = getDeletedIdSet(remoteTombstones);
        for (const key of pendingSet) {
          const remoteRec = collectionsMap[key];
          if (!remoteRec) continue;
          const localVal = localMapSnapshot[key];
          if (Array.isArray(localVal) && Array.isArray(remoteRec.value)) {
            const merged =
              key === 'tombstones'
                ? mergeById(
                    localVal as DeletionTombstone[],
                    remoteRec.value as DeletionTombstone[],
                    new Set()
                  )
                : mergeById(
                    localVal as Array<{ id: string }>,
                    remoteRec.value as Array<{ id: string }>,
                    deletedIds
                  );
            const pushed = await pushCollection(key, merged, remoteRec.version);
            if (pushed.status === 'ok') {
              resolvedCollections[key] = pushed.record;
            } else {
              resolvedCollections[key] = { value: merged, version: remoteRec.version };
            }
            mergedOfflineCount += 1;
          } else if (key === 'profile' && localVal) {
            const pushed = await pushCollection(key, localVal, remoteRec.version);
            if (pushed.status === 'ok') {
              resolvedCollections[key] = pushed.record;
            } else {
              resolvedCollections[key] = { value: localVal, version: remoteRec.version };
            }
            mergedOfflineCount += 1;
          } else if (key === 'activeTimer') {
            const mergedTimer = mergeConflictValue('activeTimer', localVal, remoteRec.value);
            const pushed = await pushCollection(key, mergedTimer, remoteRec.version);
            if (pushed.status === 'ok') {
              resolvedCollections[key] = pushed.record;
            } else {
              resolvedCollections[key] = { value: mergedTimer, version: remoteRec.version };
            }
            mergedOfflineCount += 1;
          }
        }
        applyRemoteCollections(resolvedCollections);
      }

      if (!isElderSession) {
        for (const [k, v] of Object.entries(localMapSnapshot)) {
          if (!collectionsMap[k] && (seedMissing || pendingSet.has(k))) {
            const pushed = await pushCollection(k, v, undefined, true);
            if (pushed.status === 'ok') {
              versionsRef.current[k] = pushed.record.version;
              lastPushedValRef.current[k] = v;
              dirtyKeysRef.current.delete(k);
              if (k === 'timeline') {
                resetTimelinePaginationFull();
              }
              if (pendingSet.has(k)) mergedOfflineCount += 1;
            }
          }
        }
      }

      if (pendingSet.size > 0) {
        saveLocalState(STORAGE_KEYS.pendingOfflineKeys, []);
      }

      setLanStatus('connected');
      setLanHydrated(true);
      setLanLastSyncedAt(nowTimeStr());
      setLanMessage(
        isElderSession
          ? '已通过长辈只读口令连接（仅看相册、送红心与暖心留言）。'
          : mergedOfflineCount > 0
            ? `已合并离线期间新增的 ${mergedOfflineCount} 项改动，并同步小米家庭主机最新记录。`
            : keys.length > 0
              ? '已从小米家庭主机同步最新记录。'
              : '已将当前数据写入小米家庭主机。'
      );
    } finally {
      setLanBusy(false);
    }
  }

  async function loadMoreTimeline() {
    if (
      lanStatus !== 'connected' ||
      !lanHydrated ||
      timelineFullyLoadedRef.current ||
      timelineLoadingMoreRef.current
    ) {
      return;
    }
    timelineLoadingMoreRef.current = true;
    setTimelineLoadingMore(true);
    try {
      const res = await fetchTimelinePage<TimelineEntry>({
        limit: TIMELINE_PAGE_SIZE,
        before: timelineNextCursorRef.current,
        offset: timelineNextCursorRef.current ? undefined : timelineNextOffsetRef.current,
      });
      if (!res.ok) {
        if (res.authRequired) {
          setLanStatus('auth-required');
          setLanHydrated(false);
        }
        return;
      }
      const deletedIds = getDeletedIdSet();
      const merged = mergeTimelinePageItems(timelineRef.current, res.items, deletedIds);
      timelineNextCursorRef.current = res.nextCursor;
      timelineNextOffsetRef.current = res.nextOffset;
      timelineFullyLoadedRef.current = !res.hasMore;
      setTimelineHasMore(res.hasMore);
      setTimelineTotalCount(res.total);

      if (!dirtyKeysRef.current.has('timeline')) {
        applyingRemoteRef.current = true;
        versionsRef.current.timeline = Math.max(versionsRef.current.timeline ?? 0, res.version);
        lastPushedValRef.current.timeline = merged;
        setTimeline(merged);
        setRemoteApplySeq((seq) => seq + 1);
      } else {
        setTimeline(merged);
      }
    } finally {
      timelineLoadingMoreRef.current = false;
      setTimelineLoadingMore(false);
    }
  }

  async function loadTimelineMonth(monthKey: string) {
    if (
      !/^\d{4}-\d{2}$/.test(monthKey) ||
      lanStatus !== 'connected' ||
      !lanHydrated ||
      timelineFullyLoadedRef.current ||
      timelineLoadedMonthsRef.current.has(monthKey)
    ) {
      return;
    }
    setTimelineLoadingMore(true);
    try {
      let before: TimelineCursor | null = null;
      let offset = 0;
      const collected: TimelineEntry[] = [];
      let latestVersion = versionsRef.current.timeline ?? 0;

      for (let pageIdx = 0; pageIdx < 30; pageIdx++) {
        const res: Awaited<ReturnType<typeof fetchTimelinePage<TimelineEntry>>> =
          await fetchTimelinePage<TimelineEntry>({
            limit: 100,
            month: monthKey,
            before,
            offset: before ? undefined : offset,
          });
        if (!res.ok) {
          if (res.authRequired) {
            setLanStatus('auth-required');
            setLanHydrated(false);
          }
          return;
        }
        latestVersion = Math.max(latestVersion, res.version);
        collected.push(...res.items);
        if (!res.hasMore) break;
        before = res.nextCursor;
        offset = res.nextOffset;
        if (!before && offset === 0) break;
      }

      timelineLoadedMonthsRef.current.add(monthKey);
      if (collected.length > 0) {
        const deletedIds = getDeletedIdSet();
        const merged = mergeTimelinePageItems(timelineRef.current, collected, deletedIds);
        if (!dirtyKeysRef.current.has('timeline')) {
          applyingRemoteRef.current = true;
          versionsRef.current.timeline = latestVersion;
          lastPushedValRef.current.timeline = merged;
          setTimeline(merged);
          setRemoteApplySeq((seq) => seq + 1);
        } else {
          setTimeline(merged);
        }
      }
    } finally {
      setTimelineLoadingMore(false);
    }
  }

  async function ensureFullTimelineLoaded(): Promise<TimelineEntry[]> {
    if (lanStatus !== 'connected' || !lanHydrated || timelineFullyLoadedRef.current) {
      return timelineRef.current;
    }
    if (timelineFullLoadPromiseRef.current) {
      return timelineFullLoadPromiseRef.current;
    }
    const promise = (async () => {
      setTimelineLoadingMore(true);
      try {
        const res = await fetchServerState(['timeline']);
        if (!res.ok || !res.collections.timeline) {
          return timelineRef.current;
        }
        const remoteVal = Array.isArray(res.collections.timeline.value)
          ? (res.collections.timeline.value as TimelineEntry[])
          : [];
        const remoteVer = res.collections.timeline.version;
        const deletedIds = getDeletedIdSet();
        const isDirty = lanRole === 'admin' && dirtyKeysRef.current.has('timeline');
        const nextList = isDirty
          ? mergeTimelinePageItems(remoteVal, timelineRef.current, deletedIds)
          : remoteVal;

        timelineFullyLoadedRef.current = true;
        timelineNextCursorRef.current = null;
        timelineNextOffsetRef.current = nextList.length;
        setTimelineHasMore(false);
        setTimelineTotalCount(nextList.length);

        if (!isDirty) {
          applyingRemoteRef.current = true;
          versionsRef.current.timeline = remoteVer;
          lastPushedValRef.current.timeline = nextList;
          setTimeline(nextList);
          setRemoteApplySeq((seq) => seq + 1);
        } else {
          versionsRef.current.timeline = remoteVer;
          setTimeline(nextList);
        }
        return nextList;
      } finally {
        setTimelineLoadingMore(false);
        timelineFullLoadPromiseRef.current = null;
      }
    })();
    timelineFullLoadPromiseRef.current = promise;
    return promise;
  }

  async function silentPullLatest() {
    if (
      lanStatus !== 'connected' ||
      !lanHydrated ||
      lanBusy ||
      applyingRemoteRef.current ||
      silentSyncInFlightRef.current
    ) {
      return;
    }
    silentSyncInFlightRef.current = true;
    try {
      const verRes = await fetchServerVersions();
      if (!verRes.ok) {
        if (verRes.authRequired) {
          setLanStatus('auth-required');
          setLanHydrated(false);
        }
        return;
      }
      setLanStats(verRes.stats);

      const changedKeys: string[] = [];
      for (const [k, remoteVer] of Object.entries(verRes.versions)) {
        if (versionsRef.current[k] === remoteVer) continue;
        const isDirtyLocally = lanRole === 'admin' && dirtyKeysRef.current.has(k);
        if (!isDirtyLocally) {
          changedKeys.push(k);
        }
      }

      if (changedKeys.length === 0) return;

      const needsPartialTimelineHead =
        changedKeys.includes('timeline') && !timelineFullyLoadedRef.current;
      const stateKeys = needsPartialTimelineHead
        ? changedKeys.filter((k) => k !== 'timeline')
        : changedKeys;

      const updatedCollections: Record<string, { value: unknown; version: number }> = {};
      let hasUpdates = false;
      let latestStats = verRes.stats;

      const [stateRes, pageRes] = await Promise.all([
        stateKeys.length > 0 ? fetchServerState(stateKeys) : Promise.resolve(null),
        needsPartialTimelineHead
          ? fetchTimelinePage<TimelineEntry>({
              limit: TIMELINE_PAGE_SIZE,
              offset: 0,
              includeMonths: true,
            })
          : Promise.resolve(null),
      ]);

      if (stateRes && !stateRes.ok) {
        if (stateRes.authRequired) {
          setLanStatus('auth-required');
          setLanHydrated(false);
        }
        return;
      }
      if (pageRes && !pageRes.ok) {
        if (pageRes.authRequired) {
          setLanStatus('auth-required');
          setLanHydrated(false);
        }
        return;
      }

      if (stateRes && stateRes.ok) {
        latestStats = stateRes.stats;
        for (const [k, rec] of Object.entries(stateRes.collections)) {
          if (versionsRef.current[k] !== rec.version) {
            updatedCollections[k] = rec;
            hasUpdates = true;
          }
        }
      }

      if (pageRes && pageRes.ok && versionsRef.current.timeline !== pageRes.version) {
        const remoteTombstones = Array.isArray(updatedCollections.tombstones?.value)
          ? (updatedCollections.tombstones.value as DeletionTombstone[])
          : [];
        const deletedIds = getDeletedIdSet(remoteTombstones);
        const merged = mergeTimelinePageItems(timelineRef.current, pageRes.items, deletedIds);
        updatedCollections.timeline = { value: merged, version: pageRes.version };
        setTimelineTotalCount(pageRes.total);
        setTimelineMonthCounts(pageRes.months ?? null);
        setTimelineHasMore(pageRes.hasMore || merged.length < pageRes.total);
        if (!pageRes.hasMore && merged.length >= pageRes.total) {
          timelineFullyLoadedRef.current = true;
        }
        hasUpdates = true;
      }

      if (hasUpdates) {
        applyRemoteCollections(updatedCollections);
        setLanLastSyncedAt(nowTimeStr());
        const notableKeys = Object.keys(updatedCollections).filter(
          (k) =>
            k === 'careLogs' ||
            k === 'timeline' ||
            k === 'activeTimer' ||
            k === 'healthLogs' ||
            k === 'growthRecords'
        );
        if (notableKeys.length > 0) {
          setRemoteSyncNotice((prev) => ({
            seq: (prev?.seq ?? 0) + 1,
            message: updatedCollections.activeTimer
              ? '已同步家人端最新计时与照护记录'
              : '已同步家人最新记录',
          }));
        }
      }
      setLanStats(latestStats);
    } finally {
      silentSyncInFlightRef.current = false;
    }
  }

  function detectSingleArrayDelta(
    prevArr: unknown,
    nextArr: unknown
  ):
    | { op: 'upsert'; item: { id: string } & Record<string, unknown> }
    | { op: 'delete'; id: string }
    | null {
    if (!Array.isArray(prevArr) || !Array.isArray(nextArr)) return null;
    if (Math.abs(prevArr.length - nextArr.length) > 1) return null;

    const prevMap = new Map<string, unknown>();
    for (const x of prevArr) {
      if (!x || typeof x !== 'object' || typeof (x as { id?: unknown }).id !== 'string') return null;
      prevMap.set((x as { id: string }).id, x);
    }
    const nextMap = new Map<string, unknown>();
    for (const x of nextArr) {
      if (!x || typeof x !== 'object' || typeof (x as { id?: unknown }).id !== 'string') return null;
      nextMap.set((x as { id: string }).id, x);
    }

    let addedOrChanged: ({ id: string } & Record<string, unknown>) | null = null;
    let removedId: string | null = null;

    for (const [id, nextItem] of nextMap) {
      const prevItem = prevMap.get(id);
      if (
        prevItem === undefined ||
        (!Object.is(prevItem, nextItem) && JSON.stringify(prevItem) !== JSON.stringify(nextItem))
      ) {
        if (addedOrChanged) return null;
        addedOrChanged = nextItem as { id: string } & Record<string, unknown>;
      }
    }
    for (const id of prevMap.keys()) {
      if (!nextMap.has(id)) {
        if (removedId) return null;
        removedId = id;
      }
    }

    if (addedOrChanged && !removedId) {
      return { op: 'upsert', item: addedOrChanged };
    }
    if (removedId && !addedOrChanged) {
      return { op: 'delete', id: removedId };
    }
    return null;
  }

  async function pushWithConflictRetry(
    key: string,
    value: unknown,
    force = false,
    keepalive = false
  ): Promise<'ok' | 'auth-required' | 'forbidden' | 'offline'> {
    if (!force && (key === 'timeline' || key === 'careLogs')) {
      const delta = detectSingleArrayDelta(lastPushedValRef.current[key], value);
      if (delta) {
        const deltaRes =
          delta.op === 'upsert'
            ? await upsertServerItem(key, delta.item, versionsRef.current[key], false, keepalive)
            : await deleteServerItem(key, delta.id, versionsRef.current[key], false, keepalive);
        if (deltaRes.status === 'ok') {
          versionsRef.current[key] = deltaRes.version;
          lastPushedValRef.current[key] = value;
          if (Object.is(syncContextRef.current.localMap[key], value)) {
            dirtyKeysRef.current.delete(key);
          }
          return 'ok';
        }
        if (deltaRes.status === 'auth-required') return 'auth-required';
        if (deltaRes.status === 'forbidden') return 'forbidden';
        if (deltaRes.status === 'offline') return 'offline';
        // On conflict, fall through cleanly to full merge + retry
      }
    }

    // CRITICAL zero-data-loss guard: never send a full PUT /api/state/timeline while only a page is loaded!
    if (key === 'timeline' && !timelineFullyLoadedRef.current) {
      const prevArr = Array.isArray(lastPushedValRef.current.timeline)
        ? (lastPushedValRef.current.timeline as TimelineEntry[])
        : [];
      const nextArr = Array.isArray(value) ? (value as TimelineEntry[]) : [];
      const prevMap = new Map<string, TimelineEntry>();
      for (const x of prevArr) prevMap.set(x.id, x);
      const nextMap = new Map<string, TimelineEntry>();
      for (const x of nextArr) nextMap.set(x.id, x);

      let latestVer = versionsRef.current.timeline;
      let hitConflict = false;
      for (const [id, nextItem] of nextMap) {
        const prevItem = prevMap.get(id);
        if (
          !prevItem ||
          (!Object.is(prevItem, nextItem) && JSON.stringify(prevItem) !== JSON.stringify(nextItem))
        ) {
          const r = await upsertServerItem(
            'timeline',
            nextItem as unknown as { id: string } & Record<string, unknown>,
            latestVer,
            force,
            keepalive
          );
          if (r.status === 'ok') {
            latestVer = r.version;
          } else if (r.status === 'conflict') {
            hitConflict = true;
            break;
          } else {
            return r.status;
          }
        }
      }
      if (!hitConflict) {
        for (const id of prevMap.keys()) {
          if (!nextMap.has(id)) {
            const r = await deleteServerItem('timeline', id, latestVer, force, keepalive);
            if (r.status === 'ok') {
              latestVer = r.version;
            } else if (r.status === 'conflict') {
              hitConflict = true;
              break;
            } else {
              return r.status;
            }
          }
        }
      }
      if (!hitConflict) {
        if (typeof latestVer === 'number') versionsRef.current.timeline = latestVer;
        lastPushedValRef.current.timeline = value;
        if (Object.is(syncContextRef.current.localMap.timeline, value)) {
          dirtyKeysRef.current.delete('timeline');
        }
        return 'ok';
      }
      // Conflict encountered while partially loaded: load full timeline from server before merging
      const fullMerged = await ensureFullTimelineLoaded();
      if (!timelineFullyLoadedRef.current) return 'offline';
      value = fullMerged;
    }

    const result = await pushCollection(key, value, versionsRef.current[key], force, keepalive);
    if (result.status === 'ok') {
      versionsRef.current[key] = result.record.version;
      lastPushedValRef.current[key] = value;
      if (Object.is(syncContextRef.current.localMap[key], value)) {
        dirtyKeysRef.current.delete(key);
      }
      return 'ok';
    }
    if (result.status === 'conflict') {
      versionsRef.current[key] = result.latest.version;
      const merged = mergeConflictValue(key, value, result.latest.value);
      if (merged !== null) {
        const retry = await pushCollection(key, merged, result.latest.version, false, keepalive);
        if (retry.status === 'ok') {
          versionsRef.current[key] = retry.record.version;
          lastPushedValRef.current[key] = merged;
          dirtyKeysRef.current.delete(key);
          applyRemoteCollections({ [key]: { value: merged, version: retry.record.version } });
          return 'ok';
        }
        if (retry.status === 'auth-required') return 'auth-required';
        if (retry.status === 'forbidden') return 'forbidden';
      }
      return 'offline';
    }
    if (result.status === 'auth-required') return 'auth-required';
    if (result.status === 'forbidden') return 'forbidden';
    return 'offline';
  }

  async function pushAllToServer(force = false) {
    setLanBusy(true);
    setLanMessage('');
    try {
      const fullTimeline = !timelineFullyLoadedRef.current
        ? await ensureFullTimelineLoaded()
        : null;
      const localMap = getLocalSyncMap();
      if (fullTimeline) {
        localMap.timeline = fullTimeline;
      }
      let updatedCount = 0;
      for (const [key, value] of Object.entries(localMap)) {
        const outcome = await pushWithConflictRetry(key, value, force);
        if (outcome === 'ok') {
          updatedCount += 1;
        } else if (outcome === 'auth-required') {
          setLanStatus('auth-required');
          setLanHydrated(false);
          return;
        } else if (outcome === 'forbidden') {
          const msg = '主机拒绝了写入请求（权限校验未通过），请退出后重新输入家庭口令解锁。';
          setLanMessage(msg);
          setStorageWarning(msg);
          return;
        } else {
          setLanStatus('offline');
          return;
        }
      }
      saveLocalState(STORAGE_KEYS.pendingOfflineKeys, []);
      const health = await probeLanServer();
      if (health.available && health.stats) setLanStats(health.stats);
      setLanLastSyncedAt(nowTimeStr());
      setLanMessage(`已将 ${updatedCount} 项记录上传到小米家庭主机。`);
    } finally {
      setLanBusy(false);
    }
  }

  const syncContextRef = useRef({
    lanStatus,
    lanHydrated,
    lanRole,
    localMap: getLocalSyncMap(),
  });
  syncContextRef.current = {
    lanStatus,
    lanHydrated,
    lanRole,
    localMap: getLocalSyncMap(),
  };

  async function flushDirtyCollections(keepalive = false) {
    const { lanStatus: status, lanHydrated: hydrated, lanRole: role, localMap } =
      syncContextRef.current;
    if (status !== 'connected' || !hydrated || role !== 'admin') return;

    const dirtyEntries = Object.entries(localMap).filter(([k, v]) => {
      if (Object.is(lastPushedValRef.current[k], v)) {
        dirtyKeysRef.current.delete(k);
        return false;
      }
      return dirtyKeysRef.current.has(k);
    });
    if (dirtyEntries.length === 0) return;

    if (flushInFlightRef.current) {
      flushQueuedRef.current = true;
      return;
    }

    flushInFlightRef.current = true;
    try {
      let changed = false;
      const pushedKeys: string[] = [];
      for (const [key, value] of dirtyEntries) {
        const outcome = await pushWithConflictRetry(key, value, false, keepalive);
        if (outcome === 'ok') {
          pushedKeys.push(key);
          changed = true;
        } else if (outcome === 'auth-required') {
          setLanStatus('auth-required');
          setLanHydrated(false);
          return;
        } else if (outcome === 'forbidden') {
          const msg = '改动尚未写入家庭主机（权限校验未通过），请重新输入口令解锁或检查登录状态。';
          setLanMessage(msg);
          setStorageWarning(msg);
          return;
        } else {
          return;
        }
      }
      if (pushedKeys.length > 0) {
        const existing = loadLocalState<string[]>(STORAGE_KEYS.pendingOfflineKeys, []);
        if (existing.length > 0) {
          const remaining = existing.filter((k) => !pushedKeys.includes(k));
          saveLocalState(STORAGE_KEYS.pendingOfflineKeys, remaining);
        }
      }
      if (changed) {
        setLanLastSyncedAt(nowTimeStr());
      }
    } finally {
      flushInFlightRef.current = false;
      if (flushQueuedRef.current) {
        flushQueuedRef.current = false;
        void flushDirtyCollections(keepalive);
      }
    }
  }

  async function refreshLanConnection() {
    setLanStatus('checking');
    const info = await probeLanServer();
    if (!info.available) {
      setLanStatus('offline');
      setLanAuthEnabled(false);
      setLanElderPasscodeEnabled(false);
      setLanNeedsSetup(false);
      setLanEnvPasscode(false);
      setLanStats(null);
      setLanHydrated(false);
      return;
    }
    setLanAuthEnabled(info.authEnabled);
    setLanElderPasscodeEnabled(info.elderPasscodeEnabled);
    setLanNeedsSetup(info.needsSetup);
    setLanEnvPasscode(info.envPasscode);
    setLanStats(info.stats || null);
    if (!info.authenticated) {
      setLanStatus('auth-required');
      setLanHydrated(false);
      return;
    }
    applySessionRole(info.role);
    await pullAllFromServer(true);
  }

  useEffect(() => {
    void refreshLanConnection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Warm secondary view chunks during browser idle time so mode switches feel instant
  useEffect(() => {
    const prefetch = () => {
      void loadElderGalleryView().catch(() => {});
      void loadAdminConsoleView().catch(() => {});
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const timer = window.setTimeout(() => {
        w.requestIdleCallback?.(prefetch, { timeout: 3000 });
      }, 6000);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(prefetch, 6000);
    return () => window.clearTimeout(timer);
  }, []);

  // Clear post-commit remote apply guard once React finishes applying remote state
  useEffect(() => {
    applyingRemoteRef.current = false;
  }, [remoteApplySeq]);

  // Real-time SSE push subscription + foreground resume + adaptive fallback heartbeat
  const silentPullRef = useRef(silentPullLatest);
  silentPullRef.current = silentPullLatest;

  useEffect(() => {
    if (lanStatus !== 'connected' || !lanHydrated) {
      setSseConnected(false);
      return;
    }
    let coalesceTimer: number | null = null;
    const unsubscribe = subscribeServerEvents({
      onStateChange: ({ key, version, op, item, itemId }) => {
        if (versionsRef.current[key] === version) return;

        // Instant zero-roundtrip SSE patch when exactly 1 row changed sequentially and local has no unsynced edits
        if (
          (key === 'timeline' || key === 'careLogs') &&
          versionsRef.current[key] === version - 1 &&
          !applyingRemoteRef.current &&
          op
        ) {
          const currentLocal = syncContextRef.current.localMap[key];
          const isDirtyLocally = lanRole === 'admin' && dirtyKeysRef.current.has(key);

          if (!isDirtyLocally && Array.isArray(currentLocal)) {
            if (op === 'upsert' && item && typeof item.id === 'string') {
              const typedItem = item as { id: string; date?: string };
              const prevArr = currentLocal as Array<{ id: string }>;
              const exists = prevArr.some((x) => x.id === typedItem.id);
              const nextArr = exists
                ? prevArr.map((x) => (x.id === typedItem.id ? typedItem : x))
                : [typedItem, ...prevArr];
              if (key === 'timeline' && !exists) {
                adjustTimelineMetaForDelta(1, typedItem.date);
              }
              applyRemoteCollections({ [key]: { value: nextArr, version } });
              setLanLastSyncedAt(nowTimeStr());
              setRemoteSyncNotice((prev) => ({
                seq: (prev?.seq ?? 0) + 1,
                message: '已同步家人最新记录',
              }));
              return;
            }
            if (op === 'delete' && itemId) {
              const prevArr = currentLocal as Array<{ id: string; date?: string }>;
              const removedItem = prevArr.find((x) => x.id === itemId);
              const nextArr = prevArr.filter((x) => x.id !== itemId);
              if (key === 'timeline' && removedItem) {
                adjustTimelineMetaForDelta(-1, removedItem.date);
              }
              applyRemoteCollections({ [key]: { value: nextArr, version } });
              setLanLastSyncedAt(nowTimeStr());
              setRemoteSyncNotice((prev) => ({
                seq: (prev?.seq ?? 0) + 1,
                message: '已同步家人最新记录',
              }));
              return;
            }
          }
        }

        if (coalesceTimer !== null) window.clearTimeout(coalesceTimer);
        coalesceTimer = window.setTimeout(() => {
          coalesceTimer = null;
          void silentPullRef.current();
        }, 90);
      },
      onConnectionChange: (ok) => setSseConnected(ok),
      onAuthRequired: () => {
        setSseConnected(false);
        setLanStatus('auth-required');
        setLanHydrated(false);
      },
    });

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void silentPullRef.current();
      }
    };
    const onFocus = () => void silentPullRef.current();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      unsubscribe();
      if (coalesceTimer !== null) window.clearTimeout(coalesceTimer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [lanStatus, lanHydrated, lanRole]);

  // Adaptive safety fallback polling: 120s quiet keepalive when SSE is active, 25s while reconnecting
  useEffect(() => {
    if (lanStatus !== 'connected' || !lanHydrated) return;
    const intervalMs = sseConnected ? 120000 : 25000;
    const timer = window.setInterval(() => {
      void silentPullRef.current();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [lanStatus, lanHydrated, sseConnected]);

  // Flush pending local writes + dirty remote edits immediately if user refreshes, closes tab, or backgrounds app
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingLocalStorage();
        void flushDirtyCollections(true);
      }
    };
    const onPageHide = () => {
      flushPendingLocalStorage();
      void flushDirtyCollections(true);
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Unified O(1) reference-checked debounced localStorage persistence + offline dirty tracker
  useEffect(() => {
    const tracked: Array<[string, unknown, string, boolean]> = [
      ['profile', profile, STORAGE_KEYS.profile, true],
      ['careLogs', careLogs, STORAGE_KEYS.careLogs, true],
      ['timeline', timeline, STORAGE_KEYS.timeline, true],
      ['supplements', supplements, STORAGE_KEYS.supplements, true],
      ['healthLogs', healthLogs, STORAGE_KEYS.healthLogs, true],
      ['growthRecords', growthRecords, STORAGE_KEYS.growth, true],
      ['vaccines', vaccines, STORAGE_KEYS.vaccines, true],
      ['milestones', milestones, STORAGE_KEYS.milestones, true],
      ['solids', solids, STORAGE_KEYS.solids, true],
      ['trashItems', trashItems, STORAGE_KEYS.trash, true],
      ['auditLogs', auditLogs, STORAGE_KEYS.audit, true],
      ['tombstones', tombstones, STORAGE_KEYS.tombstones, true],
      ['activeTimer', activeTimer, STORAGE_KEYS.activeTimer, true],
      ['checklist', checkedIds, STORAGE_KEYS.checklist, false],
    ];

    if (!lastPersistedRef.current) {
      const initial: Record<string, unknown> = {};
      for (const [k, val] of tracked) initial[k] = val;
      lastPersistedRef.current = initial;
      return;
    }

    const changedOfflineKeys: string[] = [];
    for (const [k, val, storageKey, syncable] of tracked) {
      if (!Object.is(lastPersistedRef.current[k], val)) {
        lastPersistedRef.current[k] = val;
        pendingLocalWritesRef.current.set(storageKey, val);
        if (syncable) {
          changedOfflineKeys.push(k);
          if (!applyingRemoteRef.current && !Object.is(lastPushedValRef.current[k], val)) {
            dirtyKeysRef.current.add(k);
          }
        }
      }
    }

    if (
      changedOfflineKeys.length > 0 &&
      !applyingRemoteRef.current &&
      lanRole === 'admin' &&
      (lanStatus !== 'connected' || !lanHydrated)
    ) {
      const existing = loadLocalState<string[]>(STORAGE_KEYS.pendingOfflineKeys, []);
      const next = Array.from(new Set([...existing, ...changedOfflineKeys]));
      saveLocalState(STORAGE_KEYS.pendingOfflineKeys, next);
    }

    if (pendingLocalWritesRef.current.size === 0) return;
    const persistTimer = window.setTimeout(() => {
      flushPendingLocalStorage();
    }, 400);
    return () => window.clearTimeout(persistTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    lanStatus,
    lanHydrated,
    lanRole,
    profile,
    careLogs,
    timeline,
    supplements,
    healthLogs,
    growthRecords,
    vaccines,
    milestones,
    solids,
    trashItems,
    auditLogs,
    tombstones,
    activeTimer,
    checkedIds,
  ]);

  // Debounced auto-sync to local SQLite server when connected and hydrated (admin role only)
  useEffect(() => {
    if (lanStatus !== 'connected' || !lanHydrated || lanRole !== 'admin') {
      return;
    }
    const timer = window.setTimeout(() => {
      void flushDirtyCollections(false);
    }, 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    lanStatus,
    lanHydrated,
    lanRole,
    profile,
    careLogs,
    timeline,
    supplements,
    healthLogs,
    growthRecords,
    vaccines,
    milestones,
    solids,
    trashItems,
    auditLogs,
    tombstones,
    activeTimer,
  ]);

  const pendingLocalPhotoCount = timeline.filter(
    (e) =>
      isIdbMediaRef(e.imageUrl) ||
      (e.imageUrl && (e.imageUrl.startsWith('data:image/') || e.imageUrl.startsWith('data:video/')))
  ).length;

  // Idle 1-by-1 background thumbnail & perceptual hash backfill for existing server photos & videos.
  // Runs via a single non-restarting loop reading timelineRef.current and offloads image decode to Web Worker.
  const thumbBackfillTriedRef = useRef<Set<string>>(new Set());
  const thumbBackfillRunningRef = useRef(false);
  const thumbBackfillCancelledRef = useRef(true);
  const thumbBackfillTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const active = lanStatus === 'connected' && lanHydrated && lanRole === 'admin';
    thumbBackfillCancelledRef.current = !active;
    return () => {
      thumbBackfillCancelledRef.current = true;
      if (thumbBackfillTimerRef.current !== null) {
        window.clearTimeout(thumbBackfillTimerRef.current);
        thumbBackfillTimerRef.current = null;
      }
    };
  }, [lanStatus, lanHydrated, lanRole]);

  useEffect(() => {
    if (lanStatus !== 'connected' || !lanHydrated || lanRole !== 'admin') return;
    if (thumbBackfillRunningRef.current || thumbBackfillTimerRef.current !== null) return;

    const hasCandidate = timelineRef.current.some((e) => {
      if (!e.imageUrl || !isServerMediaRef(e.imageUrl)) return false;
      if (thumbBackfillTriedRef.current.has(e.id)) return false;
      const isVid = e.mediaType === 'video' || e.imageUrl.startsWith('/api/media/vid_');
      return !e.thumbUrl || (!isVid && !e.pHash);
    });
    if (!hasCandidate) return;

    const runBackfill = async () => {
      if (thumbBackfillRunningRef.current || thumbBackfillCancelledRef.current) return;
      thumbBackfillRunningRef.current = true;
      try {
        while (!thumbBackfillCancelledRef.current) {
          if (document.visibilityState === 'hidden' || lanBusyRef.current) {
            await new Promise((r) => window.setTimeout(r, 2000));
            continue;
          }
          const entry = timelineRef.current.find((e) => {
            if (!e.imageUrl || !isServerMediaRef(e.imageUrl)) return false;
            if (thumbBackfillTriedRef.current.has(e.id)) return false;
            const isVid = e.mediaType === 'video' || e.imageUrl.startsWith('/api/media/vid_');
            return !e.thumbUrl || (!isVid && !e.pHash);
          });
          if (!entry) break;

          thumbBackfillTriedRef.current.add(entry.id);
          const rawUrl = entry.imageUrl!;
          const mediaId = extractServerMediaId(rawUrl);
          const playUrl = resolveMediaPlayUrl(rawUrl);
          if (!mediaId || !playUrl) continue;

          try {
            const isVideo = entry.mediaType === 'video' || rawUrl.startsWith('/api/media/vid_');
            let nextThumbUrl = entry.thumbUrl;
            let nextPHash = entry.pHash;

            if (!nextThumbUrl) {
              // Fast check: if the server already has a thumbnail generated by another device, link it without downloading the 15-30MB original!
              const existingThumbRef = `/api/media/${encodeURIComponent(mediaId)}/thumb`;
              const existingThumbPlayUrl = resolveMediaPlayUrl(existingThumbRef);
              if (existingThumbPlayUrl) {
                try {
                  const headRes = await fetch(existingThumbPlayUrl, {
                    method: 'HEAD',
                    credentials: 'same-origin',
                  });
                  if (headRes.ok) {
                    nextThumbUrl = existingThumbRef;
                  }
                } catch {
                  // Ignore HEAD probe error and fall through to generation
                }
              }
            }

            if (!nextThumbUrl) {
              const navConn = (navigator as Navigator & { connection?: { saveData?: boolean } })
                .connection;
              if (navConn?.saveData) continue;

              let thumbBlob: Blob | null = null;
              if (isVideo) {
                thumbBlob = await createVideoPosterBlob(playUrl, 720, 0.8);
              } else {
                const ctrl = new AbortController();
                const timeout = window.setTimeout(() => ctrl.abort(), 20000);
                try {
                  const resImg = await fetch(playUrl, {
                    signal: ctrl.signal,
                    credentials: 'same-origin',
                  });
                  if (resImg.ok) {
                    const srcBlob = await resImg.blob();
                    const prepared = await prepareImageInBackground(srcBlob, 720, 0.82, !nextPHash);
                    if (prepared) {
                      thumbBlob = prepared.blob;
                      if (!nextPHash && prepared.pHash) nextPHash = prepared.pHash;
                    }
                  }
                } finally {
                  window.clearTimeout(timeout);
                }
              }
              if (thumbBackfillCancelledRef.current || !thumbBlob) continue;
              if (!isVideo && !nextPHash) {
                const objUrl = URL.createObjectURL(thumbBlob);
                try {
                  nextPHash = await computeImageDHash(objUrl);
                } catch {
                  // Keep empty if browser cannot decode
                } finally {
                  URL.revokeObjectURL(objUrl);
                }
              }
              const res = await uploadMediaThumbToServer(mediaId, thumbBlob);
              if (res.ok) {
                nextThumbUrl = res.url;
              }
            } else if (!isVideo && !nextPHash) {
              const thumbPlayUrl = resolveMediaPlayUrl(nextThumbUrl);
              if (thumbPlayUrl) {
                try {
                  nextPHash = await computeImageDHash(thumbPlayUrl);
                } catch {
                  // Skip failed pHash computation silently
                }
              }
            }

            if (
              !thumbBackfillCancelledRef.current &&
              (nextThumbUrl !== entry.thumbUrl || nextPHash !== entry.pHash)
            ) {
              setTimeline((prev) =>
                prev.map((item) =>
                  item.id === entry.id
                    ? {
                        ...item,
                        thumbUrl: item.thumbUrl || nextThumbUrl,
                        pHash: item.pHash || nextPHash,
                      }
                    : item
                )
              );
            }
          } catch {
            // Skip failed item quietly
          }
          await new Promise((r) => window.setTimeout(r, 2000));
        }
      } finally {
        thumbBackfillRunningRef.current = false;
      }
    };

    thumbBackfillTimerRef.current = window.setTimeout(() => {
      thumbBackfillTimerRef.current = null;
      void runBackfill();
    }, 8500);
  }, [lanStatus, lanHydrated, lanRole, timeline.length]);

  async function handleCalibrateLegacyMedia() {
    if (lanStatus !== 'connected' || lanRole !== 'admin') return;
    setLanBusy(true);
    setLanMessage('');
    let scannedCount = 0;
    let calibratedTimeCount = 0;
    let hashBackfilledCount = 0;

    try {
      const updates = new Map<string, Partial<TimelineEntry>>();

      for (const entry of timeline) {
        if (!entry.imageUrl || !isServerMediaRef(entry.imageUrl)) continue;
        const rawUrl = entry.imageUrl;
        const isVideo = entry.mediaType === 'video' || rawUrl.startsWith('/api/media/vid_');
        const canCheckTime = isVideo || entry.exifStripped === false;
        const needsFileHash = !entry.fileHash;
        if (!canCheckTime && !needsFileHash) continue;

        scannedCount += 1;
        setLanMessage(`正在校验第 ${scannedCount} 项老原图/视频头部信息…`);

        const headRange = await fetchMediaRange(rawUrl, 0, 131071);
        if (!headRange) continue;

        const totalSize = headRange.totalSize;
        const patch: Partial<TimelineEntry> = {};

        if (canCheckTime) {
          let parsed: { date: string; time: string } | null = null;
          if (isVideo) {
            parsed = await parseMp4CreationTimestampFromReader({
              size: totalSize,
              readSlice: async (start, end) => {
                if (end <= headRange.buffer.byteLength) {
                  return headRange.buffer.slice(start, end);
                }
                const ranged = await fetchMediaRange(rawUrl, start, Math.min(totalSize - 1, end - 1));
                return ranged ? ranged.buffer : new ArrayBuffer(0);
              },
            }).catch(() => null);
          } else {
            parsed = parseJpegExifTimestamp(headRange.buffer);
          }

          if (parsed && (entry.date !== parsed.date || (entry.time || '') !== parsed.time)) {
            patch.date = parsed.date;
            patch.time = parsed.time;
            patch.monthLabel = formatMonthLabel(parsed.date);
            patch.ageTag = profile.birthDate
              ? computeBabyAgeTag(profile.birthDate, parsed.date)
              : entry.ageTag;
            calibratedTimeCount += 1;
          }
        }

        if (needsFileHash && totalSize > 0) {
          const chunk = 65536;
          if (totalSize <= chunk * 3) {
            if (headRange.buffer.byteLength >= totalSize) {
              patch.fileHash = computeFastFileHashFromParts(totalSize, [
                new Uint8Array(headRange.buffer, 0, totalSize),
              ]);
              hashBackfilledCount += 1;
            } else {
              const tailRange = await fetchMediaRange(
                rawUrl,
                headRange.buffer.byteLength,
                totalSize - 1
              );
              if (tailRange) {
                patch.fileHash = computeFastFileHashFromParts(totalSize, [
                  new Uint8Array(headRange.buffer),
                  new Uint8Array(tailRange.buffer),
                ]);
                hashBackfilledCount += 1;
              }
            }
          } else {
            const headPart = new Uint8Array(headRange.buffer, 0, chunk);
            const midStart = Math.max(0, Math.floor(totalSize / 2) - Math.floor(chunk / 2));
            const tailStart = Math.max(0, totalSize - chunk);
            const [midRange, tailRange] = await Promise.all([
              fetchMediaRange(rawUrl, midStart, midStart + chunk - 1),
              fetchMediaRange(rawUrl, tailStart, totalSize - 1),
            ]);
            if (midRange && tailRange) {
              patch.fileHash = computeFastFileHashFromParts(totalSize, [
                headPart,
                new Uint8Array(midRange.buffer),
                new Uint8Array(tailRange.buffer),
              ]);
              hashBackfilledCount += 1;
            }
          }
        }

        if (Object.keys(patch).length > 0) {
          updates.set(entry.id, patch);
        }
      }

      if (updates.size > 0) {
        setTimeline((prev) =>
          prev.map((item) => {
            const patch = updates.get(item.id);
            return patch ? { ...item, ...patch } : item;
          })
        );
        addAudit(
          '校准老影像时间与指纹',
          `检查 ${scannedCount} 项：修正 ${calibratedTimeCount} 条拍摄时间，补充 ${hashBackfilledCount} 条文件指纹`
        );
        setLanMessage(
          `已完成扫描 ${scannedCount} 项：校准 ${calibratedTimeCount} 条拍摄时间，补充 ${hashBackfilledCount} 条去重文件指纹。`
        );
      } else {
        setLanMessage(
          scannedCount > 0
            ? `已检查 ${scannedCount} 项，所有原图与视频的时间及指纹均已一致。`
            : '当前相册中暂无需要校验的主机老影像。'
        );
      }
    } finally {
      setLanBusy(false);
    }
  }

  async function handleMigrateLocalPhotos() {
    if (lanStatus !== 'connected' || lanRole !== 'admin') return;
    setLanBusy(true);
    setLanMessage('');
    let migrated = 0;
    try {
      const nextTimeline: TimelineEntry[] = [];
      for (const entry of timeline) {
        if (
          isIdbMediaRef(entry.imageUrl) ||
          (entry.imageUrl && (entry.imageUrl.startsWith('data:image/') || entry.imageUrl.startsWith('data:video/')))
        ) {
          const payload = await loadMediaBlobForUpload(entry.imageUrl);
          if (payload instanceof Blob) {
            const isVid = payload.type.startsWith('video/') || entry.mediaType === 'video';
            const thumbBlob = isVid
              ? await createVideoPosterBlob(payload, 720, 0.82)
              : (await prepareImageInBackground(payload, 720, 0.82, false))?.blob ?? null;
            const saved = await saveMediaFile(entry.id, payload, undefined, thumbBlob);
            if (saved.ref.startsWith('/api/media/')) {
              nextTimeline.push({
                ...entry,
                imageUrl: saved.ref,
                thumbUrl: saved.thumbRef,
                mediaType: saved.mediaKind,
                mediaMime: saved.mime,
              });
              migrated += 1;
              continue;
            }
          } else if (typeof payload === 'string' && payload.startsWith('data:image/')) {
            const uploadedRef = await saveMediaDataUrl(entry.id, payload);
            if (uploadedRef.startsWith('/api/media/')) {
              nextTimeline.push({ ...entry, imageUrl: uploadedRef });
              migrated += 1;
              continue;
            }
          }
        }
        nextTimeline.push(entry);
      }
      if (migrated > 0) {
        setTimeline(nextTimeline);
      }
      const health = await probeLanServer();
      if (health.available && health.stats) setLanStats(health.stats);
      setLanMessage(migrated > 0 ? `已将 ${migrated} 份离线影像存进主机硬盘。` : '没有待迁移的离线影像。');
    } finally {
      setLanBusy(false);
    }
  }

  function addAudit(action: string, detail: string) {
    setAuditLogs((prev) => [
      {
        id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: nowTimeStr(),
        role: mode === 'elder' ? 'grandparent' : mode === 'admin' ? 'admin' : 'parent',
        action,
        detail,
      },
      ...prev.slice(0, 49),
    ]);
  }

  function switchMode(next: AppMode) {
    if ((elderLockedView || lanRole === 'elder') && next !== 'elder') return;
    setMode(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (next === 'parent') {
        url.searchParams.delete('view');
      } else if (next === 'admin') {
        url.searchParams.set('view', 'admin');
      } else {
        url.searchParams.delete('view');
      }
      window.history.replaceState({}, '', url.toString());
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  useEffect(() => {
    const onPopState = () => {
      if (lanRole === 'elder') {
        setElderLockedView(true);
        setMode('elder');
        return;
      }
      const v = getInitialViewParam();
      setElderLockedView(v === 'elder');
      setMode(v || 'parent');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [lanRole]);

  function handleAddTimeline(entry: TimelineEntry) {
    setTimeline((prev) => [entry, ...prev]);
    adjustTimelineMetaForDelta(1, entry.date);
    addAudit(
      entry.mediaType === 'video' ? '新增成长视频' : '新增成长瞬影',
      `${entry.title}${entry.exifStripped ? '（已剥离 EXIF）' : ''}`
    );
  }

  function handleUpdateTimeline(updated: TimelineEntry) {
    setTimeline((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    addAudit(
      '编辑成长瞬影',
      `${updated.date}${updated.time ? ` ${updated.time}` : ''} · ${updated.title}`
    );
  }

  function handleDeleteTimeline(id: string) {
    const target = timeline.find((i) => i.id === id);
    if (!target) return;
    recordTombstone(id);
    setTimeline((prev) => prev.filter((i) => i.id !== id));
    adjustTimelineMetaForDelta(-1, target.date);
    setTrashItems((prev) => [
      {
        id: `trash-${Date.now()}`,
        itemType: 'timeline',
        title: target.title,
        deletedAt: nowTimeStr(),
        deletedByRole: 'parent',
        expiresInDays: 30,
        payload: target,
      },
      ...prev,
    ]);
    addAudit('软删除移入回收站', `瞬影：${target.title}`);
  }

  function handleToggleHeart(id: string) {
    setTimeline((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const already = Boolean(item.heartedByElder);
        return {
          ...item,
          heartedByElder: !already,
          hearts: Math.max(0, (item.hearts ?? 0) + (already ? -1 : 1)),
        };
      })
    );
    if (lanRole === 'elder' && lanStatus === 'connected') {
      void sendElderInteractOnServer({ entryId: id, action: 'heart' }).then((res) => {
        if (!res.ok) return;
        const updated: Record<string, { value: unknown; version: number }> = {};
        if (res.item && typeof res.version === 'number') {
          if (res.version >= (versionsRef.current.timeline ?? 0)) {
            const patchedItem = res.item as unknown as TimelineEntry;
            updated.timeline = {
              value: timelineRef.current.map((t) => (t.id === patchedItem.id ? patchedItem : t)),
              version: res.version,
            };
          }
        } else if (res.timeline && res.timeline.version >= (versionsRef.current.timeline ?? 0)) {
          updated.timeline = res.timeline;
        }
        if (res.auditLogs && res.auditLogs.version >= (versionsRef.current.auditLogs ?? 0)) {
          updated.auditLogs = res.auditLogs;
        }
        if (Object.keys(updated).length > 0) applyRemoteCollections(updated);
      });
    }
  }

  function handleAddFamilyNote(entryId: string, author: string, text: string) {
    setTimeline((prev) =>
      prev.map((item) => {
        if (item.id !== entryId) return item;
        const notes = item.familyNotes ?? [];
        return {
          ...item,
          familyNotes: [
            ...notes,
            { id: `fn-${Date.now()}`, author, text, time: nowTimeStr() },
          ],
        };
      })
    );
    if (lanRole === 'elder' && lanStatus === 'connected') {
      void sendElderInteractOnServer({ entryId, action: 'note', author, text }).then((res) => {
        if (!res.ok) return;
        const updated: Record<string, { value: unknown; version: number }> = {};
        if (res.item && typeof res.version === 'number') {
          if (res.version >= (versionsRef.current.timeline ?? 0)) {
            const patchedItem = res.item as unknown as TimelineEntry;
            updated.timeline = {
              value: timelineRef.current.map((t) => (t.id === patchedItem.id ? patchedItem : t)),
              version: res.version,
            };
          }
        } else if (res.timeline && res.timeline.version >= (versionsRef.current.timeline ?? 0)) {
          updated.timeline = res.timeline;
        }
        if (res.auditLogs && res.auditLogs.version >= (versionsRef.current.auditLogs ?? 0)) {
          updated.auditLogs = res.auditLogs;
        }
        if (Object.keys(updated).length > 0) applyRemoteCollections(updated);
      });
      return;
    }
    addAudit('亲友留言', `${author}：${text}`);
  }

  function handleAddCareLog(entry: CareLogItem) {
    setCareLogs((prev) => [entry, ...prev]);
    addAudit('记录照护流水', entry.summary);
  }

  function handleUpdateCareLog(updated: CareLogItem) {
    setCareLogs((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    addAudit('修订照护记录', updated.summary);
  }

  function handleAddHealthLog(entry: HealthLogItem) {
    setHealthLogs((prev) => [entry, ...prev]);
    const label =
      entry.kind === 'temperature'
        ? `体温 ${entry.tempC?.toFixed(1)}℃`
        : entry.kind === 'medicine'
          ? `用药 ${entry.medName || ''}`
          : `症状 ${entry.symptomTitle || ''}`;
    addAudit('记录健康日志', label);
  }

  function handleDeleteHealthLog(id: string) {
    const target = healthLogs.find((i) => i.id === id);
    if (!target) return;
    recordTombstone(id);
    setHealthLogs((prev) => prev.filter((item) => item.id !== id));
    const title =
      target.kind === 'temperature'
        ? `体温 ${target.tempC?.toFixed(1)}℃`
        : target.kind === 'medicine'
          ? `用药 ${target.medName || ''}`
          : `症状 ${target.symptomTitle || ''}`;
    setTrashItems((prev) => [
      {
        id: `trash-${Date.now()}`,
        itemType: 'health',
        title,
        deletedAt: nowTimeStr(),
        deletedByRole: 'parent',
        expiresInDays: 30,
        payload: target,
      },
      ...prev,
    ]);
    addAudit('软删除移入回收站', `健康：${title}`);
  }

  function handleChangeProfile(next: BabyProfile) {
    setProfile(next);
    addAudit(
      '更新宝宝档案',
      `${next.nickname} · ${next.isPremature ? `早产 ${next.gestationalWeeks} 周` : '足月'}`
    );
  }

  function handleDeleteCareLog(id: string) {
    const target = careLogs.find((i) => i.id === id);
    if (!target) return;
    recordTombstone(id);
    setCareLogs((prev) => prev.filter((i) => i.id !== id));
    setTrashItems((prev) => [
      {
        id: `trash-${Date.now()}`,
        itemType: 'care',
        title: target.summary,
        deletedAt: nowTimeStr(),
        deletedByRole: 'parent',
        expiresInDays: 30,
        payload: target,
      },
      ...prev,
    ]);
    addAudit('软删除移入回收站', `照护：${target.summary}`);
  }

  function handleAddGrowth(entry: GrowthRecord) {
    setGrowthRecords((prev) => [...prev, entry]);
    const label = `${entry.month} 月龄体检`;
    addAudit('新增生长记录', label);
  }

  function handleUpdateGrowth(entry: GrowthRecord) {
    setGrowthRecords((prev) => prev.map((item) => (item.id === entry.id ? entry : item)));
    const label = `${entry.month} 月龄体检（${entry.date}）`;
    addAudit('更新生长记录', label);
  }

  function handleDeleteGrowth(id: string) {
    const target = growthRecords.find((i) => i.id === id);
    if (!target) return;
    recordTombstone(id);
    setGrowthRecords((prev) => prev.filter((i) => i.id !== id));
    setTrashItems((prev) => [
      {
        id: `trash-${Date.now()}`,
        itemType: 'growth',
        title: `${target.month} 月龄生长数据`,
        deletedAt: nowTimeStr(),
        deletedByRole: 'parent',
        expiresInDays: 30,
        payload: target,
      },
      ...prev,
    ]);
    addAudit('软删除移入回收站', `${target.month} 月龄生长数据`);
  }

  function handleRestoreTrash(trashId: string) {
    const target = trashItems.find((t) => t.id === trashId);
    if (!target) return;
    const payloadId = (target.payload as { id?: string } | undefined)?.id;
    if (payloadId) clearTombstone(payloadId);
    if (target.itemType === 'timeline') {
      const restored = target.payload as TimelineEntry;
      setTimeline((prev) => [restored, ...prev]);
      adjustTimelineMetaForDelta(1, restored.date);
    } else if (target.itemType === 'care') {
      setCareLogs((prev) => [target.payload as CareLogItem, ...prev]);
    } else if (target.itemType === 'growth') {
      setGrowthRecords((prev) => [...prev, target.payload as GrowthRecord]);
    } else if (target.itemType === 'health') {
      setHealthLogs((prev) => [target.payload as HealthLogItem, ...prev]);
    }
    setTrashItems((prev) => prev.filter((t) => t.id !== trashId));
    addAudit('从回收站恢复', target.title);
  }

  function handleRestoreCareLogById(itemId: string) {
    const target = trashItemsRef.current.find(
      (t) => t.itemType === 'care' && (t.payload as CareLogItem | undefined)?.id === itemId
    );
    if (!target) return;
    clearTombstone(itemId);
    const restored = target.payload as CareLogItem;
    setCareLogs((logs) => (logs.some((l) => l.id === restored.id) ? logs : [restored, ...logs]));
    setTrashItems((prev) => prev.filter((t) => t.id !== target.id));
    addAudit('撤销删除照护记录', restored.summary);
  }

  function handleRestoreTimelineById(itemId: string) {
    const target = trashItemsRef.current.find(
      (t) => t.itemType === 'timeline' && (t.payload as TimelineEntry | undefined)?.id === itemId
    );
    if (!target) return;
    clearTombstone(itemId);
    const restored = target.payload as TimelineEntry;
    setTimeline((entries) =>
      entries.some((e) => e.id === restored.id) ? entries : [restored, ...entries]
    );
    adjustTimelineMetaForDelta(1, restored.date);
    setTrashItems((prev) => prev.filter((t) => t.id !== target.id));
    addAudit('撤销删除照片瞬影', restored.title);
  }

  function handlePurgeTrash(trashId: string) {
    const target = trashItems.find((t) => t.id === trashId);
    const payloadId = (target?.payload as { id?: string } | undefined)?.id;
    if (payloadId) recordTombstone(payloadId);
    if (target?.itemType === 'timeline') {
      const entry = target.payload as TimelineEntry | undefined;
      if (entry?.imageUrl) deleteMediaRef(entry.imageUrl).catch(() => {});
    }
    setTrashItems((prev) => prev.filter((t) => t.id !== trashId));
    if (target) addAudit('彻底清除记录', target.title);
  }

  function handleToggleVaccine(id: string) {
    const today = getTodayLocalStr();
    setVaccines((prev) =>
      prev.map((v) =>
        v.id === id
          ? {
              ...v,
              completed: !v.completed,
              completedDate: !v.completed ? today : undefined,
            }
          : v
      )
    );
    const v = vaccines.find((x) => x.id === id);
    if (v) {
      addAudit('更新疫苗状态', `${v.name}（${v.dose}）`);
    }
  }

  function handleToggleMilestone(id: string) {
    const today = getTodayLocalStr();
    setMilestones((prev) =>
      prev.map((m) =>
        m.id === id
          ? {
              ...m,
              achieved: !m.achieved,
              achievedDate: !m.achieved ? today : undefined,
            }
          : m
      )
    );
    const m = milestones.find((x) => x.id === id);
    if (m) {
      addAudit('更新里程碑', m.title);
    }
  }

  function handleSaveVaccine(item: VaccineItem, isNew: boolean) {
    clearTombstone(item.id);
    setVaccines((prev) => {
      if (isNew) {
        return [...prev, item].sort((a, b) => a.monthDue - b.monthDue);
      }
      return prev
        .map((v) => (v.id === item.id ? item : v))
        .sort((a, b) => a.monthDue - b.monthDue);
    });
    const detail = `${item.name}（${item.dose}）`;
    addAudit(isNew ? '新增疫苗计划' : '编辑接种记录', detail);
  }

  function handleDeleteVaccine(id: string) {
    const target = vaccines.find((v) => v.id === id);
    recordTombstone(id);
    setVaccines((prev) => prev.filter((v) => v.id !== id));
    if (target) {
      const detail = `${target.name}（${target.dose}）`;
      addAudit('删除疫苗记录', detail);
    }
  }

  function handleSaveMilestone(item: MilestoneItem, isNew: boolean) {
    clearTombstone(item.id);
    setMilestones((prev) => (isNew ? [...prev, item] : prev.map((m) => (m.id === item.id ? item : m))));
    addAudit(isNew ? '新增里程碑' : '编辑里程碑', item.title);
  }

  function handleDeleteMilestone(id: string) {
    const target = milestones.find((m) => m.id === id);
    recordTombstone(id);
    setMilestones((prev) => prev.filter((m) => m.id !== id));
    if (target) {
      addAudit('删除里程碑', target.title);
    }
  }

  async function getVaultSnapshot() {
    const fullTimeline = !timelineFullyLoadedRef.current
      ? await ensureFullTimelineLoaded()
      : timeline;
    return {
      exportedAt: new Date().toISOString(),
      schemaVersion: 3,
      profile,
      timeline: fullTimeline,
      careLogs,
      supplements,
      healthLogs,
      growthRecords,
      vaccines,
      milestones,
      solids,
    };
  }

  function handleRestoreSnapshot(raw: unknown) {
    if (!raw || typeof raw !== 'object') return;
    const snap = raw as Partial<{
      profile: BabyProfile;
      timeline: TimelineEntry[];
      careLogs: CareLogItem[];
      supplements: SupplementItem[];
      healthLogs: HealthLogItem[];
      growthRecords: GrowthRecord[];
      vaccines: VaccineItem[];
      milestones: MilestoneItem[];
      solids: SolidFoodItem[];
    }>;
    if (snap.profile) setProfile(snap.profile);
    if (Array.isArray(snap.timeline)) {
      resetTimelinePaginationFull();
      setTimeline(snap.timeline);
    }
    if (Array.isArray(snap.careLogs)) setCareLogs(snap.careLogs);
    if (Array.isArray(snap.supplements)) setSupplements(snap.supplements);
    if (Array.isArray(snap.healthLogs)) setHealthLogs(snap.healthLogs);
    if (Array.isArray(snap.growthRecords)) setGrowthRecords(snap.growthRecords);
    if (Array.isArray(snap.vaccines)) setVaccines(snap.vaccines);
    if (Array.isArray(snap.milestones)) setMilestones(snap.milestones);
    if (Array.isArray(snap.solids)) setSolids(snap.solids);
  }

  function handleResetDemo() {
    resetTimelinePaginationFull();
    setProfile(DEFAULT_BABY_PROFILE);
    setTimeline(SEED_TIMELINE);
    setCareLogs(SEED_CARE_LOGS);
    setSupplements(DEFAULT_SUPPLEMENTS);
    setHealthLogs(SEED_HEALTH_LOGS);
    setGrowthRecords(SEED_GROWTH_RECORDS);
    setVaccines(SEED_VACCINES);
    setMilestones(SEED_MILESTONES);
    setSolids(DEFAULT_SOLIDS);
    setTrashItems([]);
    setTombstones([]);
    setActiveTimer(null);
    setDemoHintDismissed(false);
    saveLocalState(STORAGE_KEYS.demoHintDismissed, false);
    setStorageWarning('');
    addAudit('恢复示例数据', '已重置为初始家庭手记示例');
  }

  function handleStartFresh() {
    resetTimelinePaginationFull();
    setProfile({
      nickname: '宝宝',
      fullName: '',
      birthDate: todayStr,
      sex: 'boy',
      isPremature: false,
      gestationalWeeks: 40,
    });
    setTimeline([]);
    setCareLogs([]);
    setSupplements(DEFAULT_SUPPLEMENTS);
    setHealthLogs([]);
    setGrowthRecords([]);
    setVaccines(
      SEED_VACCINES.map((v) => ({
        ...v,
        completed: false,
        completedDate: undefined,
        clinic: undefined,
        site: undefined,
        batchNumber: undefined,
        note: undefined,
      }))
    );
    setMilestones(
      SEED_MILESTONES.map((m) => ({
        ...m,
        achieved: false,
        achievedDate: undefined,
        note: undefined,
      }))
    );
    setSolids(
      DEFAULT_SOLIDS.map((s) => ({
        ...s,
        status: 'untested',
        firstTriedDate: undefined,
      }))
    );
    setTrashItems([]);
    setTombstones([]);
    setActiveTimer(null);
    setDemoHintDismissed(true);
    saveLocalState(STORAGE_KEYS.demoHintDismissed, true);
    setStorageWarning('');
    addAudit('清空示例档案', '已初始化为空白家庭空间，准备记录自家宝宝');
    switchMode('parent');
  }

  const isDemoProfile =
    !demoHintDismissed &&
    profile.nickname === DEFAULT_BABY_PROFILE.nickname &&
    profile.birthDate === DEFAULT_BABY_PROFILE.birthDate;

  const isElderUnlockUI = elderLockedView || mode === 'elder';

  const navItems: { id: AppMode; label: string }[] = elderLockedView
    ? []
    : mode === 'admin'
      ? [
          { id: 'parent', label: '父母日常' },
          { id: 'elder', label: '长辈相册' },
          { id: 'admin', label: '安全控制台' },
        ]
      : [
          { id: 'parent', label: '父母日常' },
          { id: 'elder', label: '长辈相册' },
        ];

  return (
    <div className="min-h-screen bg-[var(--canvas)] text-[var(--ink)] flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-[var(--canvas)]/92 backdrop-blur-md border-b border-[var(--border)]/70">
        <div className="max-w-[1120px] mx-auto px-4 sm:px-6 md:px-10 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <div className="flex items-baseline gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => switchMode(elderLockedView ? 'elder' : 'parent')}
              className="font-serif text-lg sm:text-xl font-semibold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              拾光档案
            </button>
            {elderLockedView && (
              <span className="text-xs text-[var(--ink-muted)] whitespace-nowrap">
                · 长辈相册
              </span>
            )}
          </div>

          {/* Zone 2: Concise sanctuary links (hidden in locked elder mode; Admin stays out of main nav unless active) */}
          {navItems.length > 0 && (
            <nav className="hidden sm:flex items-center gap-8 text-sm" aria-label="视图切换">
              {navItems.map((item) => {
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => switchMode(item.id)}
                    className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'text-[var(--ink)] font-semibold'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          )}

          {/* Zone 3: 1 quiet theme action */}
          <button
            type="button"
            onClick={() => setDarkMode((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink)] hover:opacity-80 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            aria-label={darkMode ? '切换为日间纸感模式' : '切换为夜间护眼模式'}
          >
            {darkMode ? (
              <>
                <Sun className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>日间</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>夜间</span>
              </>
            )}
          </button>
        </div>

        {/* Compact mobile mode bar (only < 640px and not in elder-locked view) */}
        {navItems.length > 0 && (
          <div className="sm:hidden flex items-center justify-around border-t border-[var(--border)]/60 h-10 px-2 text-xs">
            {navItems.map((item) => {
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => switchMode(item.id)}
                  className={`h-full whitespace-nowrap px-3 inline-flex items-center border-b-2 -mb-px transition-colors cursor-pointer ${
                    active
                      ? 'text-[var(--ink)] font-semibold border-[var(--accent)]'
                      : 'text-[var(--ink-muted)] border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        )}
      </header>

      <main className="flex-1">
        {lanStatus === 'auth-required' && mode !== 'admin' && (
          <div className="max-w-[1120px] mx-auto px-4 sm:px-6 md:px-10 pt-4 no-print">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (authSubmitting) return;
                setInlineAuthError('');
                setAuthSubmitting(true);
                try {
                  const res = await loginWithPasscode(inlinePasscode.trim());
                  if (!res.ok) {
                    setInlineAuthError(res.error || '口令不正确');
                    return;
                  }
                  setInlinePasscode('');
                  setShowInlinePasscode(false);
                  applySessionRole(res.role);
                  await pullAllFromServer(true);
                } finally {
                  setAuthSubmitting(false);
                }
              }}
              className={`rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm flex flex-col ${
                isElderUnlockUI
                  ? 'p-5 sm:p-6 gap-4'
                  : 'px-4 py-3 text-xs sm:flex-row sm:items-center justify-between gap-3'
              }`}
            >
              <div className="space-y-1">
                <p
                  className={`font-medium text-[var(--ink)] ${
                    isElderUnlockUI ? 'text-base sm:text-lg font-serif' : 'text-xs'
                  }`}
                >
                  {isElderUnlockUI
                    ? '请爷爷奶奶输入家人告知的「长辈口令」查看宝宝相册'
                    : '输入家庭访问口令后即可查看最新照片并自动同步'}
                </p>
                {isElderUnlockUI && (
                  <p className="text-xs sm:text-sm text-[var(--ink-muted)]">
                    不确定可以点右侧小眼睛看清数字再解锁
                  </p>
                )}
                {inlineAuthError && (
                  <p className={`${isElderUnlockUI ? 'text-sm' : 'text-xs'} text-[var(--danger)]`}>
                    {inlineAuthError}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="relative flex-1 sm:flex-initial">
                  <input
                    type={showInlinePasscode ? 'text' : 'password'}
                    value={inlinePasscode}
                    onChange={(e) => setInlinePasscode(e.target.value)}
                    placeholder={isElderUnlockUI ? '点这里输入长辈口令' : '家庭口令'}
                    autoComplete="current-password"
                    className={`w-full pr-10 rounded-xl bg-[var(--canvas)] border border-[var(--border)] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)] ${
                      isElderUnlockUI
                        ? 'sm:w-64 px-4 py-3 text-base sm:text-lg tracking-wider'
                        : 'sm:w-44 px-3 py-1.5 text-base sm:text-xs'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowInlinePasscode((v) => !v)}
                    aria-label={showInlinePasscode ? '隐藏口令' : '显示口令'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    {showInlinePasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={authSubmitting}
                  className={`rounded-full bg-[var(--ink)] text-[var(--canvas)] font-medium whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                    isElderUnlockUI ? 'min-h-[48px] px-6 text-base' : 'px-4 py-1.5 text-xs'
                  }`}
                >
                  {isElderUnlockUI ? '打开相册' : '解锁'}
                </button>
              </div>
            </form>
          </div>
        )}
        {storageWarning && (
          <div className="max-w-[1120px] mx-auto px-4 sm:px-6 md:px-10 pt-3 no-print">
            <div className="rounded-xl bg-[var(--warn-soft)] text-[var(--warn)] px-4 py-2.5 text-xs flex items-center justify-between gap-3">
              <span>{storageWarning}</span>
              <button
                type="button"
                onClick={() => setStorageWarning('')}
                className="underline shrink-0 cursor-pointer"
              >
                知道了
              </button>
            </div>
          </div>
        )}

        <Suspense
          fallback={
            <div className="max-w-[1120px] mx-auto px-4 sm:px-6 md:px-10 py-16 text-center text-xs text-[var(--ink-muted)]">
              正在加载空间视图…
            </div>
          }
        >
          {mode === 'parent' && (
            <ParentSanctuary
              profile={profile}
              todayStr={todayStr}
              activeTimer={activeTimer}
              onChangeActiveTimer={setActiveTimer}
              remoteSyncNotice={remoteSyncNotice}
              isDemoProfile={isDemoProfile}
              onStartFreshFromHome={handleStartFresh}
              onDismissDemoHint={() => {
                setDemoHintDismissed(true);
                saveLocalState(STORAGE_KEYS.demoHintDismissed, true);
              }}
              timeline={timeline}
              timelinePagination={{
                totalCount: timelineTotalCount ?? timeline.length,
                monthCounts: timelineMonthCounts,
                hasMore: timelineHasMore,
                loadingMore: timelineLoadingMore,
                onLoadMore: loadMoreTimeline,
                onLoadMonth: loadTimelineMonth,
                onEnsureAll: ensureFullTimelineLoaded,
              }}
              careLogs={careLogs}
              supplements={supplements}
              healthLogs={healthLogs}
              growthRecords={growthRecords}
              vaccines={vaccines}
              milestones={milestones}
              solids={solids}
              onChangeProfile={handleChangeProfile}
              onChangeSupplements={setSupplements}
              onChangeSolids={setSolids}
              onAddHealthLog={handleAddHealthLog}
              onDeleteHealthLog={handleDeleteHealthLog}
              onAddTimeline={handleAddTimeline}
              onUpdateTimeline={handleUpdateTimeline}
              onToggleHeart={handleToggleHeart}
              onDeleteTimeline={handleDeleteTimeline}
              onRestoreTimelineById={handleRestoreTimelineById}
              onAddCareLog={handleAddCareLog}
              onUpdateCareLog={handleUpdateCareLog}
              onDeleteCareLog={handleDeleteCareLog}
              onRestoreCareLogById={handleRestoreCareLogById}
              onAddGrowth={handleAddGrowth}
              onUpdateGrowth={handleUpdateGrowth}
              onDeleteGrowth={handleDeleteGrowth}
              onToggleVaccine={handleToggleVaccine}
              onToggleMilestone={handleToggleMilestone}
              onSaveVaccine={handleSaveVaccine}
              onDeleteVaccine={handleDeleteVaccine}
              onSaveMilestone={handleSaveMilestone}
              onDeleteMilestone={handleDeleteMilestone}
              onOpenAdmin={() => switchMode('admin')}
            />
          )}

          {mode === 'elder' && (
            <ElderGalleryView
              profile={profile}
              timeline={timeline}
              growthRecords={growthRecords}
              onToggleHeart={handleToggleHeart}
              onAddFamilyNote={handleAddFamilyNote}
              totalCount={timelineTotalCount ?? timeline.length}
              monthCounts={timelineMonthCounts}
              hasMore={timelineHasMore}
              loadingMore={timelineLoadingMore}
              onLoadMore={loadMoreTimeline}
              onLoadMonth={loadTimelineMonth}
            />
          )}

          {mode === 'admin' && (
            <AdminConsoleView
              profile={profile}
              onChangeProfile={handleChangeProfile}
              trashItems={trashItems}
              onRestoreTrash={handleRestoreTrash}
              onPurgeTrash={handlePurgeTrash}
              auditLogs={auditLogs}
              getVaultSnapshot={getVaultSnapshot}
              onRestoreSnapshot={handleRestoreSnapshot}
              onAudit={(action, detail) => addAudit(action, detail)}
              checkedIds={checkedIds}
              onToggleCheck={(id) =>
                setCheckedIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                )
              }
              onResetAllDemo={handleResetDemo}
              onStartFresh={handleStartFresh}
              lanServer={{
                status: lanStatus,
                needsSetup: lanNeedsSetup,
                authEnabled: lanAuthEnabled,
                elderPasscodeEnabled: lanElderPasscodeEnabled,
                envPasscode: lanEnvPasscode,
                stats: lanStats,
                lastSyncedAt: lanLastSyncedAt,
                busy: lanBusy,
                statusMessage: lanMessage,
                pendingLocalPhotoCount,
                onSetupPasscode: async (passcode) => {
                  const res = await setupFamilyPasscode(passcode);
                  if (res.ok) {
                    setLanAuthEnabled(true);
                    setLanNeedsSetup(false);
                    setLanStatus('connected');
                    applySessionRole(res.role);
                    await pullAllFromServer(true);
                  }
                  return res;
                },
                onUpdateElderPasscode: async (passcode) => {
                  const res = await updateElderPasscodeOnServer(passcode);
                  if (res.ok) {
                    setLanElderPasscodeEnabled(res.enabled);
                  }
                  return res;
                },
                onLogin: async (passcode) => {
                  const res = await loginWithPasscode(passcode);
                  if (res.ok) {
                    applySessionRole(res.role);
                    await pullAllFromServer(true);
                  }
                  return res;
                },
                onLogout: async () => {
                  await logoutLanSession();
                  setLanHydrated(false);
                  setLanRole('admin');
                  const urlLocked = getInitialViewParam() === 'elder';
                  setElderLockedView(urlLocked);
                  if (!urlLocked) {
                    setMode('parent');
                  }
                  await refreshLanConnection();
                },
                onPushAll: () => pushAllToServer(true),
                onPullAll: () => pullAllFromServer(false),
                onMigratePhotos: handleMigrateLocalPhotos,
                onCalibrateLegacyMedia: handleCalibrateLegacyMedia,
                onRefreshStatus: refreshLanConnection,
              }}
            />
          )}
        </Suspense>
      </main>

      <footer className="border-t border-[var(--border)] bg-[var(--surface-muted)]/35">
        <div className="max-w-[1120px] mx-auto px-4 sm:px-6 md:px-10 py-6 sm:py-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[var(--ink-muted)] pb-safe">
          <p className="font-serif text-sm text-[var(--ink)]">
            拾光档案 · 把孩子的成长安心留在家里
          </p>
          <p>
            {elderLockedView || lanRole === 'elder'
              ? '仅家庭内部浏览 · 只读陪伴相册'
              : '密钥、备份与部署能力均收纳于页脚「安全控制台」'}
          </p>
        </div>
      </footer>
      <OfflineIndicator />
    </div>
  );
}
