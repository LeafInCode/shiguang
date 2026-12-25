export interface DevelopmentStage {
  id: string;
  label: string;
  minDay: number;
  maxDay: number;
  category: '猛涨期' | '肠胃适应' | '睡眠变化' | '发育跃迁';
  summary: string;
  signs: string[];
  actions: string[];
  redFlags: string[];
}

/**
 * Pure static pediatric developmental reference windows (zero AI / zero external calls).
 * Calculated against actual or corrected age in days.
 */
export const DEVELOPMENT_STAGES: DevelopmentStage[] = [
  {
    id: 'growth-spurt-1w',
    label: '7–10 天猛涨期',
    minDay: 6,
    maxDay: 11,
    category: '猛涨期',
    summary: '出生后第一次明显追奶与体格猛涨窗口，通常会持续 2–3 天。',
    signs: ['频繁要求吃奶（甚至每 1 小时一次）', '比前两天更黏人、放下易醒', '黄昏到夜里烦躁哭闹增多'],
    actions: ['按需喂养，不卡表硬扛间隔', '亲喂妈妈多补充温水和休息', '观察每日湿尿片 ≥6 片即说明摄入充足'],
    redFlags: ['单次连续嗜睡超过 4–5 小时叫不醒', '24 小时湿尿片少于 4 片', '黄疸明显加深至四肢手心'],
  },
  {
    id: 'growth-spurt-3w',
    label: '2–3 周猛涨期',
    minDay: 14,
    maxDay: 24,
    category: '猛涨期',
    summary: '吃奶需求突然上升，宝宝同时开始更长时间保持清醒观察环境。',
    signs: ['单顿奶量或频次突然上升', '夜醒次数临时增加', '吃奶时偶尔扯拉显得焦躁'],
    actions: ['顺应宝宝节奏加顿或少量增奶', '喂完务必竖抱拍嗝 5–10 分钟', '减少过度环境刺激，白天适当拉帘午睡'],
    redFlags: ['喷射状呕吐或吐出黄绿色液体', '体温 ≥38.0℃（3 个月内务必急诊评估）'],
  },
  {
    id: 'colic-2m',
    label: '二月龄肠胀气高发期',
    minDay: 25,
    maxDay: 85,
    category: '肠胃适应',
    summary: '宝宝肠道菌群与神经调节尚未成熟，常见傍晚或夜间蹬腿憋气、脸涨红哭闹（俗称“二月闹”）。',
    signs: ['吃奶时拧身、蹬腿或放屁明显增多', '腹部摸起来偏鼓但柔软', '固定在傍晚 18:00–22:00 无缘由大哭'],
    actions: ['每次喂奶中间与结束后轻拍嗝', '两顿之间做「顺时针揉肚 + 蹬自行车排气操」', '哭闹时采用「飞机抱」或白噪音/裹襁褓安抚', '不要一哭就喂，防止吞入更多空气形成恶性循环'],
    redFlags: ['腹部发硬按压剧烈尖叫', '便血（果酱样便）或持续呕吐', '伴随发热 ≥38.0℃ 或体重不增'],
  },
  {
    id: 'growth-spurt-6w',
    label: '4–6 周猛涨期',
    minDay: 28,
    maxDay: 45,
    category: '猛涨期',
    summary: '与二月闹常有重叠的生长高峰，常见睡眠碎裂与奶量跃升。',
    signs: ['连续几天频繁讨奶', '白天小睡变短、落地醒', '突然学会更专注盯住人脸'],
    actions: ['保持平稳情绪，熬过这 3–5 天通常自行回落', '轮流由伴侣接手安抚，防止熬夜透支'],
    redFlags: ['拒奶超过 6 小时或尿量骤减', '哭声尖锐高亢无法安抚超过 2 小时'],
  },
  {
    id: 'growth-spurt-3m',
    label: '3 月龄猛涨期',
    minDay: 86,
    maxDay: 112,
    category: '猛涨期',
    summary: '食量与大运动同步抬头期，也是“二月闹”逐渐收尾、进入稳定期的转折点。',
    signs: ['单顿配方奶常见增至 120–150 ml', '对周围声音、窗光极好奇，吃奶容易分心', '俯卧抬头越来越稳'],
    actions: ['喂奶时尽量保持环境安静昏暗', '清醒时增加趴卧抬头练习，帮助排气并锻炼颈背', '观察最近 1 周连续奶量与体重趋势，对照 WHO 曲线'],
    redFlags: ['持续 2 周体重几乎无增长', '呼吸急促、口唇发青或反复咳嗽'],
  },
  {
    id: 'sleep-reg-4m',
    label: '4 月龄睡眠倒退',
    minDay: 113,
    maxDay: 145,
    category: '睡眠变化',
    summary: '睡眠结构向成人周期成熟转化，并非真的“学坏了”，而是浅睡期变明显。',
    signs: ['原本睡整觉突然开始 1–2 小时一醒', '白天小睡常停留在 30–45 分钟', '翻身欲望强，容易在睡梦中练翻身醒来'],
    actions: ['建立简短固定的睡前仪式（洗澡→拉帘→轻拍）', '醒来先等待观察 1 分钟再轻拍接觉，不必立刻抱摇', '白天多留清醒趴玩与翻身练习时间'],
    redFlags: ['持续高热、抓耳朵哭闹（警惕中耳炎）', '呼吸时明显喘鸣或鼻翼扇动'],
  },
  {
    id: 'growth-spurt-6m',
    label: '6 月龄猛涨与辅食准备',
    minDay: 165,
    maxDay: 200,
    category: '发育跃迁',
    summary: '体重增速稳健、准备引入含铁辅食的关键窗口。',
    signs: ['能靠坐或独坐稳住头部', '看到大人吃饭会砸嘴、伸手抓', '挺舌反射逐渐减弱'],
    actions: ['准备第一口强化铁米粉，从上午少量尝试', '一次只引入一种新食材并连续观察 3 天过敏反应', '仍以奶为主食（每日保证足够奶量）'],
    redFlags: ['进食后出现风团皮疹、口周红肿或喘息（立即停用并就医）'],
  },
  {
    id: 'leap-8m',
    label: '8–10 月龄分离焦虑与爬行期',
    minDay: 240,
    maxDay: 310,
    category: '发育跃迁',
    summary: '开始建立“客体永久性”，知道妈妈离开视线后还存在，因此更黏人。',
    signs: ['大人一走出房间就大哭找人', '爬行或扶站活跃，夜里也爱坐起来', '对陌生面孔表现出明显警惕'],
    actions: ['离开前轻声告别并说明很快回来，不偷偷溜走', '多玩躲猫猫游戏帮助建立安全感', '提前检查插座、桌角、低处细小物品安全'],
    redFlags: ['9 月龄后仍完全不能靠坐或对呼唤名字毫无反应'],
  },
];

export function getActiveStages(ageDays: number): DevelopmentStage[] {
  return DEVELOPMENT_STAGES.filter((s) => ageDays >= s.minDay && ageDays <= s.maxDay);
}
