export interface TimelineEntry {
  id: string;
  date: string;
  time?: string; // HH:MM capture time
  monthLabel: string;
  ageTag: string;
  title: string;
  note: string;
  imageUrl?: string;
  thumbUrl?: string;
  imageAlt?: string;
  mediaType?: 'image' | 'video';
  mediaMime?: string;
  exifStripped: boolean;
  originalSizeKB: number;
  encryptedSizeKB: number;
  tags: string[];
  pHash?: string;
  fileHash?: string;
  deviceId?: string;
  hearts?: number;
  heartedByElder?: boolean;
  familyNotes?: { id: string; author: string; text: string; time: string }[];
}

export type CareLogType = 'breast' | 'formula' | 'diaper' | 'sleep' | 'supplement' | 'spitup';
export type DiaperAmount = '少' | '中' | '大';
export type BreastSide = 'left' | 'right' | 'both';
export type StoolColor = '金黄' | '浅黄' | '绿色' | '棕色' | '偏白/灰' | '带血丝';
export type StoolTexture = '糊状' | '水样/偏稀' | '软条状' | '颗粒/偏干' | '黏液';
export type SpitupKind = '拍嗝顺利' | '轻微溢奶' | '明显吐奶' | '喷射性吐奶';

export const STOOL_COLORS: { value: StoolColor; swatch: string; alert?: boolean }[] = [
  { value: '金黄', swatch: '#d99a26' },
  { value: '浅黄', swatch: '#e5cb6b' },
  { value: '绿色', swatch: '#65804f' },
  { value: '棕色', swatch: '#7a583b' },
  { value: '偏白/灰', swatch: '#c9c5bd', alert: true },
  { value: '带血丝', swatch: '#b23b32', alert: true },
];

export const STOOL_TEXTURES: StoolTexture[] = ['糊状', '水样/偏稀', '软条状', '颗粒/偏干', '黏液'];

export const SPITUP_KINDS: { value: SpitupKind; desc: string; alert?: boolean }[] = [
  { value: '拍嗝顺利', desc: '打嗝舒适' },
  { value: '轻微溢奶', desc: '嘴角流出' },
  { value: '明显吐奶', desc: '大口吐出' },
  { value: '喷射性吐奶', desc: '需留意频率', alert: true },
];

export const CAREGIVER_OPTIONS = ['妈妈', '爸爸', '外婆', '外公', '奶奶', '爷爷', '阿姨'] as const;

export interface SupplementItem {
  id: string;
  name: string;
  dose: string;
  note?: string;
}

export const DEFAULT_SUPPLEMENTS: SupplementItem[] = [
  { id: 'sup-ad', name: '维生素 AD', dose: '1 粒', note: '建议餐后或早间服用' },
  { id: 'sup-d3', name: '维生素 D3', dose: '400 IU', note: '按儿保医嘱与 AD 隔天或错开' },
];

export interface ActiveTimerState {
  id: string;
  mode: 'breast' | 'sleep';
  startedAt: number; // epoch ms
  breastSide?: BreastSide;
  caregiver?: string;
}

export interface CareLogItem {
  id: string;
  date: string; // YYYY-MM-DD (start date)
  type: CareLogType;
  timestamp: string; // HH:MM (start time)
  endDate?: string; // YYYY-MM-DD (set when crossing midnight)
  endTimestamp?: string; // HH:MM (end time for sleep/breast sessions)
  summary: string;
  detail: string;
  valueNum?: number; // ml for formula, minutes for breast/sleep
  diaperAmount?: DiaperAmount;
  stoolColor?: StoolColor;
  stoolTexture?: StoolTexture;
  spitupKind?: SpitupKind;
  caregiver?: string;
  breastSide?: BreastSide;
  supplementId?: string;
  note?: string;
}

export type HealthLogKind = 'temperature' | 'medicine' | 'symptom';

export interface HealthLogItem {
  id: string;
  date: string; // YYYY-MM-DD
  timestamp: string; // HH:MM
  kind: HealthLogKind;
  tempC?: number;
  medName?: string;
  medDose?: string;
  cooldownHours?: number; // safety interval e.g. 4-6h for acetaminophen, 6-8h for ibuprofen
  symptomTitle?: string;
  note?: string;
}

export interface GrowthRecord {
  id: string;
  date: string;
  month: number;
  weight?: number;
  height?: number;
  head?: number;
  note?: string;
}

export interface VaccineItem {
  id: string;
  monthDue: number;
  name: string;
  dose: string;
  category: '免疫规划' | '建议自费';
  completed: boolean;
  completedDate?: string;
  scheduledDate?: string;
  clinic?: string;
  site?: string;
  batchNumber?: string;
  note?: string;
  isCustom?: boolean;
}

export interface MilestoneItem {
  id: string;
  monthRange: string;
  title: string;
  hint: string;
  achieved: boolean;
  achievedDate?: string;
  note?: string;
  isCustom?: boolean;
}

export const INITIAL_IMAGES = {
  heroCover: '/src/assets/images/timeline_morning_hands_1798101409438.jpg',
  journalAlbum: '/src/assets/images/hero_journal_cover_1798101411005.jpg',
  firstToys: '/src/assets/images/timeline_first_toys_1798101412097.jpg',
  xiaomiNode: '/src/assets/images/hardware_desk_node_1798101411932.jpg',
};

export const SEED_TIMELINE: TimelineEntry[] = [
  {
    id: 'tl-1',
    date: '2026-12-18',
    monthLabel: '2026 年 12 月',
    ageTag: '第 105 天',
    title: '晨光里第一次紧紧握住食指',
    note: '早上六点半醒来没有哭闹，安静地盯着窗帘透进来的光。把手指放过去时攥得很紧，拍完立刻用本地规则抹掉了 GPS 与设备型号。',
    imageUrl: INITIAL_IMAGES.heroCover,
    imageAlt: '宝宝的小手在晨光下握住父母手指',
    exifStripped: true,
    originalSizeKB: 3180,
    encryptedSizeKB: 3198,
    tags: ['晨光', '日常'],
    hearts: 3,
    heartedByElder: false,
    familyNotes: [
      { id: 'fn-1', author: '外婆', text: '小手指头真修长，看着就暖心。', time: '08:15' },
    ],
  },
  {
    id: 'tl-2',
    date: '2026-12-09',
    monthLabel: '2026 年 12 月',
    ageTag: '第 96 天',
    title: '木头套圈与午后阳光垫',
    note: '俯卧抬头越来越稳了，能自己盯住原木套圈看整整五分钟。没有传到任何商业网盘，只安安静静躺在家里的小米 10 Pro 里。',
    imageUrl: INITIAL_IMAGES.firstToys,
    imageAlt: '阳光洒在原木套圈、纱布巾与编织篮上',
    exifStripped: true,
    originalSizeKB: 2940,
    encryptedSizeKB: 2956,
    tags: ['抬头训练', '百天'],
  },
  {
    id: 'tl-3',
    date: '2026-11-24',
    monthLabel: '2026 年 11 月',
    ageTag: '第 81 天',
    title: '整理第一本纸质与数字双备份手记',
    note: '把满月到两个多月的照片做了一次增量加密冷备，顺便留了几张哑光相片夹在亚麻相册里。以后就算换设备，也不会丢掉这段时光。',
    imageUrl: INITIAL_IMAGES.journalAlbum,
    imageAlt: '木桌上的亚麻封面婴儿成长相册与木质摇铃',
    exifStripped: true,
    originalSizeKB: 3420,
    encryptedSizeKB: 3439,
    tags: ['归档', '备份'],
  },
];

function offsetDateStr(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const TODAY_STR = offsetDateStr(0);

export const SEED_CARE_LOGS: CareLogItem[] = [
  {
    id: 'care-10',
    date: offsetDateStr(0),
    type: 'formula',
    timestamp: '14:20',
    summary: '配方奶 130 ml',
    detail: '拍嗝顺畅',
    valueNum: 130,
  },
  {
    id: 'care-9',
    date: offsetDateStr(0),
    type: 'diaper',
    timestamp: '13:55',
    summary: '换尿片 · 混合 · 大量',
    detail: '金黄糊状，无红臀',
    diaperAmount: '大',
  },
  {
    id: 'care-8',
    date: offsetDateStr(0),
    type: 'sleep',
    timestamp: '11:40',
    summary: '午睡 2 小时 10 分',
    detail: '拉半帘自然光小睡',
    valueNum: 130,
  },
  {
    id: 'care-7',
    date: offsetDateStr(0),
    type: 'breast',
    timestamp: '10:35',
    summary: '亲喂 · 右侧 14 分钟',
    detail: '衔乳稳，后半程犯困',
    valueNum: 14,
    breastSide: 'right',
    note: '后半程迷糊吸吮，拍嗝后小睡',
  },
  {
    id: 'care-sup-0',
    date: offsetDateStr(0),
    type: 'supplement',
    timestamp: '09:30',
    summary: '维生素 AD · 1 粒',
    detail: '每日营养打卡',
    supplementId: 'sup-ad',
  },
  {
    id: 'care-6',
    date: offsetDateStr(0),
    type: 'diaper',
    timestamp: '09:10',
    summary: '换尿片 · 湿 · 中等',
    detail: '分量正常',
    diaperAmount: '中',
  },
  {
    id: 'care-5',
    date: offsetDateStr(0),
    type: 'sleep',
    timestamp: '07:10',
    summary: '回笼觉 1 小时 45 分',
    detail: '安稳入睡',
    valueNum: 105,
  },
  {
    id: 'care-1',
    date: offsetDateStr(0),
    type: 'formula',
    timestamp: '06:40',
    summary: '配方奶 120 ml',
    detail: '一次性喝完',
    valueNum: 120,
  },
  {
    id: 'care-2',
    date: offsetDateStr(0),
    type: 'diaper',
    timestamp: '06:20',
    summary: '换尿片 · 湿 · 大量',
    detail: '起床先换，尿量充足',
    diaperAmount: '大',
  },
  {
    id: 'care-3',
    date: offsetDateStr(0),
    type: 'sleep',
    timestamp: '03:15',
    summary: '夜觉 3 小时 05 分',
    detail: '起夜未开大灯',
    valueNum: 185,
  },
  {
    id: 'care-4',
    date: offsetDateStr(0),
    type: 'breast',
    timestamp: '02:55',
    summary: '亲喂 · 左侧 12 分钟',
    detail: '吃饱马上睡回',
    valueNum: 12,
    breastSide: 'left',
  },
  {
    id: 'care-0',
    date: offsetDateStr(0),
    type: 'diaper',
    timestamp: '00:50',
    summary: '换尿片 · 湿 · 少量',
    detail: '夜里轻换',
    diaperAmount: '少',
  },
  // Yesterday (day 1)
  {
    id: 'care-y1',
    date: offsetDateStr(1),
    type: 'formula',
    timestamp: '20:30',
    summary: '配方奶 140 ml',
    detail: '睡前奶喝完安稳',
    valueNum: 140,
  },
  {
    id: 'care-y2',
    date: offsetDateStr(1),
    type: 'diaper',
    timestamp: '18:10',
    summary: '换尿片 · 大便 · 中等',
    detail: '性状正常',
    diaperAmount: '中',
  },
  {
    id: 'care-y3',
    date: offsetDateStr(1),
    type: 'sleep',
    timestamp: '15:00',
    summary: '下午小睡 1 小时 30 分',
    detail: '醒来精神好',
    valueNum: 90,
  },
  {
    id: 'care-y-f1',
    date: offsetDateStr(1),
    type: 'formula',
    timestamp: '13:30',
    summary: '配方奶 130 ml',
    detail: '喝奶顺利',
    valueNum: 130,
  },
  {
    id: 'care-y4',
    date: offsetDateStr(1),
    type: 'breast',
    timestamp: '11:20',
    summary: '亲喂 · 左侧 15 分钟',
    detail: '规律吸吮',
    valueNum: 15,
    breastSide: 'left',
  },
  {
    id: 'care-y-sup',
    date: offsetDateStr(1),
    type: 'supplement',
    timestamp: '09:20',
    summary: '维生素 AD · 1 粒',
    detail: '每日营养打卡',
    supplementId: 'sup-ad',
  },
  {
    id: 'care-y-s1',
    date: offsetDateStr(1),
    type: 'sleep',
    timestamp: '01:20',
    summary: '夜觉 4 小时 10 分',
    detail: '连续夜觉',
    valueNum: 250,
  },
  {
    id: 'care-y-d2',
    date: offsetDateStr(1),
    type: 'diaper',
    timestamp: '08:00',
    summary: '换尿片 · 湿 · 大量',
    detail: '晨起第一片',
    diaperAmount: '大',
  },
  // 2 days ago
  {
    id: 'care-d2-1',
    date: offsetDateStr(2),
    type: 'formula',
    timestamp: '19:40',
    summary: '配方奶 135 ml',
    detail: '喝奶专心',
    valueNum: 135,
  },
  {
    id: 'care-d2-f2',
    date: offsetDateStr(2),
    type: 'formula',
    timestamp: '11:00',
    summary: '配方奶 120 ml',
    detail: '瓶喂记录',
    valueNum: 120,
  },
  {
    id: 'care-d2-b1',
    date: offsetDateStr(2),
    type: 'breast',
    timestamp: '07:25',
    summary: '亲喂 · 右侧 13 分钟',
    detail: '清晨亲喂',
    valueNum: 13,
    breastSide: 'right',
  },
  {
    id: 'care-d2-2',
    date: offsetDateStr(2),
    type: 'diaper',
    timestamp: '12:40',
    summary: '换尿片 · 湿 · 中等',
    detail: '无红臀',
    diaperAmount: '中',
  },
  {
    id: 'care-d2-3',
    date: offsetDateStr(2),
    type: 'diaper',
    timestamp: '17:50',
    summary: '换尿片 · 混合 · 大量',
    detail: '金黄糊状',
    diaperAmount: '大',
  },
  {
    id: 'care-d2-s1',
    date: offsetDateStr(2),
    type: 'sleep',
    timestamp: '01:00',
    summary: '夜觉 4 小时 40 分',
    detail: '睡得很沉',
    valueNum: 280,
  },
  {
    id: 'care-d2-s2',
    date: offsetDateStr(2),
    type: 'sleep',
    timestamp: '13:30',
    summary: '午睡 1 小时 50 分',
    detail: '自然醒',
    valueNum: 110,
  },
  {
    id: 'care-d2-sup',
    date: offsetDateStr(2),
    type: 'supplement',
    timestamp: '09:10',
    summary: '维生素 D3 · 400 IU',
    detail: '每日营养打卡',
    supplementId: 'sup-d3',
  },
  // 3 days ago
  {
    id: 'care-d3-f1',
    date: offsetDateStr(3),
    type: 'formula',
    timestamp: '09:00',
    summary: '配方奶 110 ml',
    detail: '瓶喂记录',
    valueNum: 110,
  },
  {
    id: 'care-d3-f2',
    date: offsetDateStr(3),
    type: 'formula',
    timestamp: '15:20',
    summary: '配方奶 125 ml',
    detail: '瓶喂记录',
    valueNum: 125,
  },
  {
    id: 'care-d3-b1',
    date: offsetDateStr(3),
    type: 'breast',
    timestamp: '05:40',
    summary: '亲喂 · 左侧 12 分钟',
    detail: '夜奶',
    valueNum: 12,
    breastSide: 'left',
  },
  {
    id: 'care-d3-s1',
    date: offsetDateStr(3),
    type: 'sleep',
    timestamp: '00:40',
    summary: '夜觉 4 小时 30 分',
    detail: '夜间安稳',
    valueNum: 270,
  },
  {
    id: 'care-d3-s2',
    date: offsetDateStr(3),
    type: 'sleep',
    timestamp: '11:45',
    summary: '午睡 1 小时 30 分',
    detail: '自然光小睡',
    valueNum: 90,
  },
  {
    id: 'care-d3-d1',
    date: offsetDateStr(3),
    type: 'diaper',
    timestamp: '08:20',
    summary: '换尿片 · 湿 · 中等',
    detail: '正常',
    diaperAmount: '中',
  },
  {
    id: 'care-d3-d2',
    date: offsetDateStr(3),
    type: 'diaper',
    timestamp: '14:10',
    summary: '换尿片 · 湿 · 大量',
    detail: '正常',
    diaperAmount: '大',
  },
  {
    id: 'care-d3-d3',
    date: offsetDateStr(3),
    type: 'diaper',
    timestamp: '19:30',
    summary: '换尿片 · 大便 · 中等',
    detail: '金黄糊状',
    diaperAmount: '中',
  },
  {
    id: 'care-d3-sup',
    date: offsetDateStr(3),
    type: 'supplement',
    timestamp: '09:30',
    summary: '维生素 AD · 1 粒',
    detail: '每日营养打卡',
    supplementId: 'sup-ad',
  },
  // 4 days ago
  {
    id: 'care-d4-1',
    date: offsetDateStr(4),
    type: 'sleep',
    timestamp: '13:10',
    summary: '午睡 2 小时',
    detail: '难得长觉',
    valueNum: 120,
  },
  {
    id: 'care-d4-s2',
    date: offsetDateStr(4),
    type: 'sleep',
    timestamp: '01:30',
    summary: '夜觉 3 小时 50 分',
    detail: '夜间安稳',
    valueNum: 230,
  },
  {
    id: 'care-d4-f1',
    date: offsetDateStr(4),
    type: 'formula',
    timestamp: '10:30',
    summary: '配方奶 120 ml',
    detail: '喝完拍嗝',
    valueNum: 120,
  },
  {
    id: 'care-d4-b1',
    date: offsetDateStr(4),
    type: 'breast',
    timestamp: '06:00',
    summary: '亲喂 · 右侧 14 分钟',
    detail: '晨奶',
    valueNum: 14,
    breastSide: 'right',
  },
  {
    id: 'care-d4-d1',
    date: offsetDateStr(4),
    type: 'diaper',
    timestamp: '09:00',
    summary: '换尿片 · 湿 · 中等',
    detail: '正常',
    diaperAmount: '中',
  },
  {
    id: 'care-d4-d2',
    date: offsetDateStr(4),
    type: 'diaper',
    timestamp: '16:40',
    summary: '换尿片 · 湿 · 少量',
    detail: '正常',
    diaperAmount: '少',
  },
  // 5 days ago
  {
    id: 'care-d5-f1',
    date: offsetDateStr(5),
    type: 'formula',
    timestamp: '14:00',
    summary: '配方奶 115 ml',
    detail: '瓶喂记录',
    valueNum: 115,
  },
  {
    id: 'care-d5-f2',
    date: offsetDateStr(5),
    type: 'formula',
    timestamp: '19:00',
    summary: '配方奶 130 ml',
    detail: '睡前奶',
    valueNum: 130,
  },
  {
    id: 'care-d5-b1',
    date: offsetDateStr(5),
    type: 'breast',
    timestamp: '08:10',
    summary: '亲喂 · 左侧 11 分钟',
    detail: '清晨亲喂',
    valueNum: 11,
    breastSide: 'left',
  },
  {
    id: 'care-d5-s1',
    date: offsetDateStr(5),
    type: 'sleep',
    timestamp: '01:00',
    summary: '夜觉 4 小时 15 分',
    detail: '夜觉',
    valueNum: 255,
  },
  {
    id: 'care-d5-d1',
    date: offsetDateStr(5),
    type: 'diaper',
    timestamp: '10:00',
    summary: '换尿片 · 湿 · 大量',
    detail: '正常',
    diaperAmount: '大',
  },
  {
    id: 'care-d5-d2',
    date: offsetDateStr(5),
    type: 'diaper',
    timestamp: '17:00',
    summary: '换尿片 · 混合 · 中等',
    detail: '正常',
    diaperAmount: '中',
  },
  {
    id: 'care-d5-sup',
    date: offsetDateStr(5),
    type: 'supplement',
    timestamp: '09:05',
    summary: '维生素 AD · 1 粒',
    detail: '每日营养打卡',
    supplementId: 'sup-ad',
  },
  // 6 days ago
  {
    id: 'care-d6-f1',
    date: offsetDateStr(6),
    type: 'formula',
    timestamp: '12:30',
    summary: '配方奶 120 ml',
    detail: '瓶喂记录',
    valueNum: 120,
  },
  {
    id: 'care-d6-b1',
    date: offsetDateStr(6),
    type: 'breast',
    timestamp: '06:50',
    summary: '亲喂 · 右侧 13 分钟',
    detail: '晨奶',
    valueNum: 13,
    breastSide: 'right',
  },
  {
    id: 'care-d6-s1',
    date: offsetDateStr(6),
    type: 'sleep',
    timestamp: '00:50',
    summary: '夜觉 4 小时',
    detail: '夜觉',
    valueNum: 240,
  },
  {
    id: 'care-d6-s2',
    date: offsetDateStr(6),
    type: 'sleep',
    timestamp: '14:20',
    summary: '午睡 1 小时 40 分',
    detail: '小睡',
    valueNum: 100,
  },
  {
    id: 'care-d6-d1',
    date: offsetDateStr(6),
    type: 'diaper',
    timestamp: '09:15',
    summary: '换尿片 · 湿 · 中等',
    detail: '正常',
    diaperAmount: '中',
  },
  {
    id: 'care-d6-d2',
    date: offsetDateStr(6),
    type: 'diaper',
    timestamp: '15:30',
    summary: '换尿片 · 湿 · 中等',
    detail: '正常',
    diaperAmount: '中',
  },
  {
    id: 'care-d6-sup',
    date: offsetDateStr(6),
    type: 'supplement',
    timestamp: '09:40',
    summary: '维生素 AD · 1 粒',
    detail: '每日营养打卡',
    supplementId: 'sup-ad',
  },
];

export const SEED_HEALTH_LOGS: HealthLogItem[] = [
  {
    id: 'hl-1',
    date: offsetDateStr(0),
    timestamp: '08:15',
    kind: 'temperature',
    tempC: 36.7,
    note: '晨起耳温测量，精神状态良好',
  },
  {
    id: 'hl-2',
    date: offsetDateStr(2),
    timestamp: '20:10',
    kind: 'symptom',
    symptomTitle: '轻微吐奶',
    note: '吃奶后躺下太快溢奶一口，竖抱拍嗝 10 分钟后缓解',
  },
];

export const SEED_GROWTH_RECORDS: GrowthRecord[] = [
  { id: 'gr-0', date: '2026-09-04', month: 0, weight: 3.3, height: 50.0, head: 34.4 },
  { id: 'gr-1', date: '2026-10-05', month: 1, weight: 4.4, height: 54.5, head: 37.1 },
  { id: 'gr-2', date: '2026-11-06', month: 2, weight: 5.5, height: 58.2, head: 39.0 },
  { id: 'gr-3', date: '2026-12-08', month: 3, weight: 6.5, height: 61.8, head: 40.6 },
];

export const SEED_VACCINES: VaccineItem[] = [
  { id: 'vac-1', monthDue: 0, name: '乙肝疫苗', dose: '第 1 剂', category: '免疫规划', completed: true, completedDate: '2026-09-04' },
  { id: 'vac-2', monthDue: 0, name: '卡介苗', dose: '第 1 剂', category: '免疫规划', completed: true, completedDate: '2026-09-04' },
  { id: 'vac-3', monthDue: 1, name: '乙肝疫苗', dose: '第 2 剂', category: '免疫规划', completed: true, completedDate: '2026-10-06' },
  { id: 'vac-4', monthDue: 2, name: '脊灰灭活疫苗（IPV）', dose: '第 1 剂', category: '免疫规划', completed: true, completedDate: '2026-11-08' },
  { id: 'vac-5', monthDue: 2, name: '13 价肺炎疫苗', dose: '第 1 剂', category: '建议自费', completed: true, completedDate: '2026-11-15' },
  { id: 'vac-6', monthDue: 3, name: '脊灰灭活疫苗（IPV）', dose: '第 2 剂', category: '免疫规划', completed: false },
  { id: 'vac-7', monthDue: 3, name: '百白破疫苗', dose: '第 1 剂', category: '免疫规划', completed: false },
  { id: 'vac-8', monthDue: 4, name: '脊灰减毒活疫苗（bOPV）', dose: '第 3 剂', category: '免疫规划', completed: false },
  { id: 'vac-9', monthDue: 4, name: '百白破疫苗', dose: '第 2 剂', category: '免疫规划', completed: false },
  { id: 'vac-10', monthDue: 6, name: '乙肝疫苗', dose: '第 3 剂', category: '免疫规划', completed: false },
  { id: 'vac-11', monthDue: 6, name: 'A 群流脑多糖疫苗', dose: '第 1 剂', category: '免疫规划', completed: false },
  { id: 'vac-12', monthDue: 8, name: '麻腮风疫苗', dose: '第 1 剂', category: '免疫规划', completed: false },
];

export const SEED_MILESTONES: MilestoneItem[] = [
  { id: 'ms-1', monthRange: '0–1 个月', title: '听到熟悉声音安静下来', hint: '能短暂注视近处父母的脸庞', achieved: true, achievedDate: '2026-09-25' },
  { id: 'ms-2', monthRange: '1–2 个月', title: '出现第一次社交性微笑', hint: '逗笑时会弯起嘴角回应', achieved: true, achievedDate: '2026-10-19' },
  { id: 'ms-3', monthRange: '2–3 个月', title: '俯卧能抬头 45°–90°', hint: '趴着时能稳定张望前方玩具', achieved: true, achievedDate: '2026-11-28' },
  { id: 'ms-4', monthRange: '3–4 个月', title: '发出咿咿呀呀的元音', hint: '乐于用小嗓音和父母对话', achieved: false },
  { id: 'ms-5', monthRange: '4–5 个月', title: '从仰卧尝试翻身', hint: '可以先用侧躺轻推引导', achieved: false },
  { id: 'ms-6', monthRange: '6–7 个月', title: '靠坐稳定、主动抓握换手', hint: '对辅食与勺子产生明显好奇', achieved: false },
  { id: 'ms-7', monthRange: '8–10 个月', title: '独坐并开始匍匐爬行', hint: '把低处插座与锐角收纳妥当', achieved: false },
  { id: 'ms-8', monthRange: '11–12 个月', title: '扶站迈步或含糊叫爸妈', hint: '每个宝宝节奏不同，保持耐心', achieved: false },
];
