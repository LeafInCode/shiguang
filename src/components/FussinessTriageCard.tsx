import { useMemo, useState } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import { DevelopmentStage } from '../data/developmentStages';
import { CareLogItem } from '../data/sandboxSeed';
import { getMinutesSinceEvent, getTodayLocalStr } from '../utils/dateLocal';

interface FussinessTriageCardProps {
  logs: CareLogItem[];
  todayStr?: string;
  activeStages: DevelopmentStage[];
  onClose: () => void;
}

interface CheckStep {
  id: string;
  priority: '高优先' | '常规排查';
  title: string;
  evidence: string;
  action: string;
  sortWeight: number;
}

function getSleepWakeStamp(
  log: CareLogItem,
  fallbackDate: string
): { date: string; time: string } {
  if (log.endTimestamp) {
    return {
      date: log.endDate || log.date || fallbackDate,
      time: log.endTimestamp,
    };
  }
  if (typeof log.valueNum === 'number' && log.valueNum > 0) {
    const [y, mo, d] = (log.date || fallbackDate).split('-').map(Number);
    const [h, m] = log.timestamp.split(':').map(Number);
    const end = new Date(y, (mo || 1) - 1, d || 1, h || 0, m || 0, 0).getTime() + log.valueNum * 60000;
    const ed = new Date(end);
    return {
      date: `${ed.getFullYear()}-${String(ed.getMonth() + 1).padStart(2, '0')}-${String(ed.getDate()).padStart(2, '0')}`,
      time: `${String(ed.getHours()).padStart(2, '0')}:${String(ed.getMinutes()).padStart(2, '0')}`,
    };
  }
  return { date: log.date || fallbackDate, time: log.timestamp };
}

export function FussinessTriageCard({
  logs,
  todayStr,
  activeStages,
  onClose,
}: FussinessTriageCardProps) {
  const [checked, setChecked] = useState<string[]>([]);
  const effectiveToday = todayStr || getTodayLocalStr();

  const steps = useMemo<CheckStep[]>(() => {
    const nowMs = Date.now();
    const todayLogs = logs.filter((l) => (l.date || effectiveToday) === effectiveToday);

    const sortDesc = (a: CareLogItem, b: CareLogItem) => {
      const dc = (b.date || effectiveToday).localeCompare(a.date || effectiveToday);
      return dc !== 0 ? dc : b.timestamp.localeCompare(a.timestamp);
    };

    const lastFeed = [...logs]
      .filter((l) => l.type === 'breast' || l.type === 'formula')
      .sort(sortDesc)[0];
    const lastDiaper = [...logs]
      .filter((l) => l.type === 'diaper')
      .sort(sortDesc)[0];

    const sleepCandidates = logs
      .filter((l) => l.type === 'sleep')
      .map((l) => {
        const wake = getSleepWakeStamp(l, effectiveToday);
        const gap = getMinutesSinceEvent(wake.date, wake.time, nowMs);
        return { log: l, wake, gap };
      })
      .filter((x) => x.gap >= 0 && x.gap <= 18 * 60)
      .sort((a, b) => a.gap - b.gap);
    const latestSleep = sleepCandidates[0];

    const rawFeedGap = lastFeed
      ? getMinutesSinceEvent(lastFeed.date || effectiveToday, lastFeed.timestamp, nowMs)
      : -1;
    const feedGap = rawFeedGap >= 0 && rawFeedGap <= 24 * 60 ? rawFeedGap : 240;

    const rawDiaperGap = lastDiaper
      ? getMinutesSinceEvent(lastDiaper.date || effectiveToday, lastDiaper.timestamp, nowMs)
      : -1;
    const diaperGap = rawDiaperGap >= 0 && rawDiaperGap <= 24 * 60 ? rawDiaperGap : 240;

    const sleepGap = latestSleep ? latestSleep.gap : 180;
    const hasTodayFeed = todayLogs.some((l) => l.type === 'breast' || l.type === 'formula');
    const hasTodayDiaper = todayLogs.some((l) => l.type === 'diaper');

    const list: CheckStep[] = [
      {
        id: 'feed',
        priority: feedGap >= 150 ? '高优先' : '常规排查',
        title: '是否饿了（寻乳反射）',
        evidence:
          lastFeed && rawFeedGap >= 0 && rawFeedGap <= 24 * 60
            ? `距上一顿（${hasTodayFeed ? lastFeed.timestamp : `${lastFeed.date.slice(5)} ${lastFeed.timestamp}`}）约 ${Math.floor(feedGap / 60)}h${feedGap % 60}m`
            : '今天尚未记录喂奶',
        action: '轻触嘴角看是否转头找奶；避免一哭就喂，排除刚吃饱 1 小时内的假性讨奶。',
        sortWeight: feedGap >= 150 ? 1 : 4,
      },
      {
        id: 'diaper',
        priority: diaperGap >= 150 ? '高优先' : '常规排查',
        title: '尿片是否潮湿或闷热',
        evidence:
          lastDiaper && rawDiaperGap >= 0 && rawDiaperGap <= 24 * 60
            ? `距上次更换（${hasTodayDiaper ? lastDiaper.timestamp : `${lastDiaper.date.slice(5)} ${lastDiaper.timestamp}`}）约 ${Math.floor(diaperGap / 60)}h${diaperGap % 60}m`
            : '今天尚未记录换尿片',
        action: '直接摸尿片前沿湿度与后颈体温：后颈温热无汗代表穿衣合适，发烫出汗先减一层。',
        sortWeight: diaperGap >= 150 ? 2 : 5,
      },
      {
        id: 'sleep',
        priority: sleepGap >= 110 ? '高优先' : '常规排查',
        title: '是否过度疲劳闹觉',
        evidence: latestSleep
          ? `距上次醒来（${latestSleep.wake.date === effectiveToday ? latestSleep.wake.time : `${latestSleep.wake.date.slice(5)} ${latestSleep.wake.time}`}）约 ${Math.floor(sleepGap / 60)}h${sleepGap % 60}m`
          : '近期尚未记录睡眠',
        action: '揉眼睛、打哈欠、发呆时立刻拉暗窗帘，竖抱轻拍或轻放白噪音助眠。',
        sortWeight: sleepGap >= 110 ? 3 : 6,
      },
    ];

    const hasColicOrSpurt = activeStages.some(
      (s) => s.id === 'colic-2m' || s.category === '猛涨期'
    );
    if (hasColicOrSpurt) {
      const stageNames = activeStages.map((s) => s.label).join(' / ');
      list.unshift({
        id: 'stage',
        priority: '高优先',
        title: '胀气 / 拍嗝未出 / 猛涨烦躁',
        evidence: `当前正处于：${stageNames}`,
        action: '先竖抱拍嗝，再做顺时针揉肚 + 蹬自行车排气操；若持续蹬腿憋气可尝试飞机抱。',
        sortWeight: 1.5,
      });
    } else {
      list.push({
        id: 'gas',
        priority: '常规排查',
        title: '胀气或没拍出嗝',
        evidence: '常见于喂奶后 30 分钟内蹬腿、扭身',
        action: '竖抱靠肩轻拍上背，或屈膝压腹帮助排气。',
        sortWeight: 7,
      });
    }

    list.push({
      id: 'physical',
      priority: '常规排查',
      title: '隐藏不适检查',
      evidence: '排除衣服线头勒伤与异物',
      action: '解开衣物快速看手指、脚趾、耳后、皮肤褶皱有无红疹或头发丝缠绕。',
      sortWeight: 8,
    });

    return list.sort((a, b) => a.sortWeight - b.sortWeight);
  }, [logs, activeStages, effectiveToday]);

  function toggle(id: string) {
    setChecked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  return (
    <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-5 md:p-6 space-y-5">
      <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] pb-3.5">
        <div className="space-y-1">
          <h3 className="font-serif text-xl text-[var(--ink)]">哭闹排查卡</h3>
          <p className="text-xs text-[var(--ink-muted)]">
            不靠玄学录音翻译，直接结合今天的时间线记录与当前月龄按概率排序
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="收起排查卡"
          className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="divide-y divide-[var(--border)]">
        {steps.map((step) => {
          const done = checked.includes(step.id);
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => toggle(step.id)}
              className="w-full py-3.5 flex items-start gap-3 text-left cursor-pointer"
            >
              <span
                className={`mt-0.5 w-5 h-5 rounded flex items-center justify-center border shrink-0 transition-colors ${
                  done
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-ink)]'
                    : 'border-[var(--border-strong)] bg-[var(--canvas)]'
                }`}
              >
                {done && <Check className="w-3.5 h-3.5" />}
              </span>
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span
                    className={`text-sm font-medium ${
                      done ? 'line-through text-[var(--ink-muted)]' : 'text-[var(--ink)]'
                    }`}
                  >
                    {step.title}
                  </span>
                  <span
                    className={`text-xs ${
                      step.priority === '高优先' ? 'text-[var(--warn)] font-medium' : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {step.priority}
                  </span>
                </div>
                <p className="text-xs text-[var(--ink-muted)]">{step.evidence}</p>
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{step.action}</p>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs leading-relaxed">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          <strong>就医红线：</strong>若出现体温 ≥38.0℃（3 月龄内）、精神萎靡叫不醒、拒奶、频繁喷射吐/便血、腹部发硬或无法安抚的尖叫哭闹超过 2 小时，请立即就医。
        </span>
      </div>
    </div>
  );
}
