import { useEffect, useRef, useState } from 'react';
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
import { getTodayLocalStr, nowHHMM } from './utils/dateLocal';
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
  fetchServerState,
  loginWithPasscode,
  logoutLanSession,
  probeLanServer,
  pushCollection,
  sendElderInteractOnServer,
  setupFamilyPasscode,
  updateElderPasscodeOnServer,
} from './utils/lanSync';
import { loadLocalState, saveLocalState } from './utils/storage';
import { LanConnectionState } from './components/LanServerPanel';
import { ParentSanctuary } from './components/ParentSanctuary';
import { ElderGalleryView } from './components/ElderGalleryView';
import { AdminConsoleView } from './components/AdminConsoleView';

type AppMode = 'parent' | 'elder' | 'admin';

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
  const [lanMessage, setLanMessage] = useState('');
  const [lanHydrated, setLanHydrated] = useState(false);
  const [remoteApplySeq, setRemoteApplySeq] = useState(0);
  const [remoteSyncNotice, setRemoteSyncNotice] = useState<{ seq: number; message: string } | null>(
    null
  );
  const versionsRef = useRef<Record<string, number>>({});
  const lastPushedJsonRef = useRef<Record<string, string>>({});
  const prevLocalJsonRef = useRef<Record<string, string> | null>(null);
  const applyingRemoteRef = useRef(false);
  const silentSyncInFlightRef = useRef(false);
  const flushInFlightRef = useRef(false);
  const flushQueuedRef = useRef(false);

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

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    persist(STORAGE_KEYS.theme, darkMode);
  }, [darkMode]);

  useEffect(() => persist(STORAGE_KEYS.profile, profile), [profile]);
  useEffect(() => persist(STORAGE_KEYS.trash, trashItems), [trashItems]);
  useEffect(() => persist(STORAGE_KEYS.audit, auditLogs), [auditLogs]);
  useEffect(() => persist(STORAGE_KEYS.timeline, timeline), [timeline]);
  useEffect(() => persist(STORAGE_KEYS.careLogs, careLogs), [careLogs]);
  useEffect(() => persist(STORAGE_KEYS.supplements, supplements), [supplements]);
  useEffect(() => persist(STORAGE_KEYS.healthLogs, healthLogs), [healthLogs]);
  useEffect(() => persist(STORAGE_KEYS.growth, growthRecords), [growthRecords]);
  useEffect(() => persist(STORAGE_KEYS.vaccines, vaccines), [vaccines]);
  useEffect(() => persist(STORAGE_KEYS.milestones, milestones), [milestones]);
  useEffect(() => persist(STORAGE_KEYS.solids, solids), [solids]);
  useEffect(() => persist(STORAGE_KEYS.checklist, checkedIds), [checkedIds]);
  useEffect(() => persist(STORAGE_KEYS.tombstones, tombstones), [tombstones]);
  useEffect(() => persist(STORAGE_KEYS.activeTimer, activeTimer), [activeTimer]);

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
    if (!prevLocalJsonRef.current) {
      prevLocalJsonRef.current = {};
    }
    const setIf = <T,>(key: string, setter: (v: T) => void) => {
      const rec = collections[key];
      if (!rec) return;
      const json = JSON.stringify(rec.value);
      versionsRef.current[key] = rec.version;
      lastPushedJsonRef.current[key] = json;
      prevLocalJsonRef.current![key] = json;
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
      const json = JSON.stringify(normalized);
      versionsRef.current.activeTimer = rec.version;
      lastPushedJsonRef.current.activeTimer = json;
      prevLocalJsonRef.current.activeTimer = json;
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

  async function pullAllFromServer(seedMissing = false) {
    setLanBusy(true);
    setLanMessage('');
    try {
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
      setLanStats(res.stats);
      applySessionRole(res.role);
      const isElderSession = res.role === 'elder';
      const pendingKeys = isElderSession
        ? []
        : loadLocalState<string[]>(STORAGE_KEYS.pendingOfflineKeys, []);
      const pendingSet = new Set(pendingKeys);
      const localMapSnapshot = getLocalSyncMap();
      const keys = Object.keys(res.collections);
      let mergedOfflineCount = 0;

      if (keys.length > 0) {
        const resolvedCollections: Record<string, { value: unknown; version: number }> = {
          ...res.collections,
        };
        const remoteTombstones = Array.isArray(res.collections.tombstones?.value)
          ? (res.collections.tombstones.value as DeletionTombstone[])
          : [];
        const deletedIds = getDeletedIdSet(remoteTombstones);
        for (const key of pendingSet) {
          const remoteRec = res.collections[key];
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
          if (!res.collections[k] && (seedMissing || pendingSet.has(k))) {
            const pushed = await pushCollection(k, v, undefined, true);
            if (pushed.status === 'ok') {
              versionsRef.current[k] = pushed.record.version;
              lastPushedJsonRef.current[k] = JSON.stringify(v);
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
      const latestHealth = await probeLanServer();
      if (latestHealth.available) {
        setLanElderPasscodeEnabled(latestHealth.elderPasscodeEnabled);
        if (latestHealth.stats) setLanStats(latestHealth.stats);
      }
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
      const res = await fetchServerState();
      if (!res.ok) {
        if (res.authRequired) {
          setLanStatus('auth-required');
          setLanHydrated(false);
        }
        return;
      }
      const localMap = getLocalSyncMap();
      const updatedCollections: Record<string, { value: unknown; version: number }> = {};
      let hasUpdates = false;
      for (const [k, rec] of Object.entries(res.collections)) {
        const isDirtyLocally =
          lanRole === 'admin' &&
          lastPushedJsonRef.current[k] !== undefined &&
          lastPushedJsonRef.current[k] !== JSON.stringify(localMap[k]);
        if (isDirtyLocally) continue;
        if (versionsRef.current[k] !== rec.version) {
          updatedCollections[k] = rec;
          hasUpdates = true;
        }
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
      setLanStats(res.stats);
    } finally {
      silentSyncInFlightRef.current = false;
    }
  }

  async function pushWithConflictRetry(
    key: string,
    value: unknown,
    force = false,
    keepalive = false
  ): Promise<'ok' | 'auth-required' | 'forbidden' | 'offline'> {
    const result = await pushCollection(key, value, versionsRef.current[key], force, keepalive);
    if (result.status === 'ok') {
      versionsRef.current[key] = result.record.version;
      lastPushedJsonRef.current[key] = JSON.stringify(value);
      return 'ok';
    }
    if (result.status === 'conflict') {
      versionsRef.current[key] = result.latest.version;
      const merged = mergeConflictValue(key, value, result.latest.value);
      if (merged !== null) {
        const retry = await pushCollection(key, merged, result.latest.version, false, keepalive);
        if (retry.status === 'ok') {
          versionsRef.current[key] = retry.record.version;
          lastPushedJsonRef.current[key] = JSON.stringify(merged);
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
      const localMap = getLocalSyncMap();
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

    const dirtyEntries = Object.entries(localMap).filter(
      ([k, v]) => lastPushedJsonRef.current[k] !== JSON.stringify(v)
    );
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

  // Clear post-commit remote apply guard once React finishes applying remote state
  useEffect(() => {
    applyingRemoteRef.current = false;
  }, [remoteApplySeq]);

  // Background silent auto-refresh when returning to foreground or every 25s
  useEffect(() => {
    if (lanStatus !== 'connected' || !lanHydrated) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void silentPullLatest();
      }
    };
    const onFocus = () => void silentPullLatest();
    const timer = window.setInterval(() => {
      void silentPullLatest();
    }, 25000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lanStatus, lanHydrated, lanBusy, lanRole]);

  // Flush pending local edits immediately if user refreshes, closes tab, or backgrounds app
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        void flushDirtyCollections(true);
      }
    };
    const onPageHide = () => {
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

  // Track offline user edits so reconnecting merges instead of overwriting local records
  useEffect(() => {
    const localMap = getLocalSyncMap();
    if (!prevLocalJsonRef.current) {
      const initial: Record<string, string> = {};
      for (const [k, v] of Object.entries(localMap)) {
        initial[k] = JSON.stringify(v);
      }
      prevLocalJsonRef.current = initial;
      return;
    }

    const changedKeys: string[] = [];
    for (const [k, v] of Object.entries(localMap)) {
      const json = JSON.stringify(v);
      if (prevLocalJsonRef.current[k] !== json) {
        prevLocalJsonRef.current[k] = json;
        changedKeys.push(k);
      }
    }
    if (
      changedKeys.length > 0 &&
      !applyingRemoteRef.current &&
      lanRole === 'admin' &&
      (lanStatus !== 'connected' || !lanHydrated)
    ) {
      const existing = loadLocalState<string[]>(STORAGE_KEYS.pendingOfflineKeys, []);
      const next = Array.from(new Set([...existing, ...changedKeys]));
      saveLocalState(STORAGE_KEYS.pendingOfflineKeys, next);
    }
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
            const saved = await saveMediaFile(entry.id, payload);
            if (saved.ref.startsWith('/api/media/')) {
              nextTimeline.push({
                ...entry,
                imageUrl: saved.ref,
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
        if (res.ok && res.timeline) {
          const updated: Record<string, { value: unknown; version: number }> = {
            timeline: res.timeline,
          };
          if (res.auditLogs) updated.auditLogs = res.auditLogs;
          applyRemoteCollections(updated);
        }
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
        if (res.ok && res.timeline) {
          const updated: Record<string, { value: unknown; version: number }> = {
            timeline: res.timeline,
          };
          if (res.auditLogs) updated.auditLogs = res.auditLogs;
          applyRemoteCollections(updated);
        }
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
      setTimeline((prev) => [target.payload as TimelineEntry, ...prev]);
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

  function getVaultSnapshot() {
    return {
      exportedAt: new Date().toISOString(),
      schemaVersion: 3,
      profile,
      timeline,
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
    if (Array.isArray(snap.timeline)) setTimeline(snap.timeline);
    if (Array.isArray(snap.careLogs)) setCareLogs(snap.careLogs);
    if (Array.isArray(snap.supplements)) setSupplements(snap.supplements);
    if (Array.isArray(snap.healthLogs)) setHealthLogs(snap.healthLogs);
    if (Array.isArray(snap.growthRecords)) setGrowthRecords(snap.growthRecords);
    if (Array.isArray(snap.vaccines)) setVaccines(snap.vaccines);
    if (Array.isArray(snap.milestones)) setMilestones(snap.milestones);
    if (Array.isArray(snap.solids)) setSolids(snap.solids);
  }

  function handleResetDemo() {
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
                setInlineAuthError('');
                const res = await loginWithPasscode(inlinePasscode.trim());
                if (!res.ok) {
                  setInlineAuthError(res.error || '口令不正确');
                  return;
                }
                setInlinePasscode('');
                setShowInlinePasscode(false);
                applySessionRole(res.role);
                await pullAllFromServer(true);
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
                  disabled={lanBusy}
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
              onRefreshStatus: refreshLanConnection,
            }}
          />
        )}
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
