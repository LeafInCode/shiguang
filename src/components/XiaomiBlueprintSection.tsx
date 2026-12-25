import { useState } from 'react';
import { ArrowDown, Check, Copy } from 'lucide-react';
import { INITIAL_IMAGES } from '../data/sandboxSeed';
import { ARCHITECTURE_LAYERS, XIAOMI_CHECKLIST } from '../data/securityData';
import { SafeImage } from './SafeImage';

interface XiaomiBlueprintSectionProps {
  checkedIds: string[];
  onToggleCheck: (id: string) => void;
}

export function XiaomiBlueprintSection({
  checkedIds,
  onToggleCheck,
}: XiaomiBlueprintSectionProps) {
  const [selectedLayerId, setSelectedLayerId] = useState(ARCHITECTURE_LAYERS[1].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const selectedLayer =
    ARCHITECTURE_LAYERS.find((l) => l.id === selectedLayerId) ?? ARCHITECTURE_LAYERS[0];

  const allItemIds = new Set(XIAOMI_CHECKLIST.flatMap((g) => g.items.map((i) => i.id)));
  const totalItems = allItemIds.size;
  const doneCount = checkedIds.filter((id) => allItemIds.has(id)).length;
  const pct = totalItems > 0 ? Math.round((doneCount / totalItems) * 100) : 0;

  async function handleCopy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  }

  return (
    <section
      id="blueprint"
      className="max-w-[1200px] mx-auto px-4 sm:px-6 md:px-10 pt-6 sm:pt-8 space-y-8 scroll-mt-20"
    >
      <div className="max-w-2xl space-y-2">
        <p className="text-xs text-[var(--ink-muted)] tracking-wider">
          小米 10 Pro（Termux + Ubuntu）部署指引
        </p>
        <h2 className="font-serif text-2xl sm:text-3xl leading-tight text-[var(--ink)]">
          一键脚本启停、Tailscale HTTPS 与防杀保活
        </h2>
        <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
          所有安装命令已收口到项目 <code className="font-mono text-xs bg-[var(--surface-muted)] px-1.5 py-0.5 rounded">deploy/</code> 目录的一键脚本中，配合宿主 Tailscale 与后台保活即可长期稳定运行。
        </p>
      </div>

      {/* Hardware visual + interactive 4-layer architecture diagram */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-stretch">
        <div className="lg:col-span-5 flex flex-col">
          <div className="relative flex-1 min-h-[220px] rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)]">
            <SafeImage
              src={INITIAL_IMAGES.xiaomiNode}
              alt="置于胡桃木桌面支架上的闲置手机节点静物照"
              className="w-full h-full object-cover"
              fallbackTitle="闲置小米 10 Pro 桌面低功耗节点"
            />
          </div>
          <p className="text-xs text-[var(--ink-muted)] font-serif italic mt-2.5">
            建议配合散热良好的桌面支架与智能定时插座，将长期运行电量控制在 50%–70%。
          </p>
        </div>

        <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-2">
            <p className="text-xs text-[var(--ink-muted)]">
              点击任意运行层查看职责边界与部署要点
            </p>
            <div className="space-y-2">
              {ARCHITECTURE_LAYERS.map((layer, index) => {
                const active = layer.id === selectedLayerId;
                return (
                  <div key={layer.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedLayerId(layer.id)}
                      className={`w-full text-left px-4 py-3 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--ink)]'
                          : 'bg-[var(--surface-muted)]/45 border-[var(--border)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-sm font-semibold text-[var(--ink)]">
                          {layer.name}
                        </span>
                        <span className="text-xs font-mono text-[var(--ink-muted)] tabular-nums">
                          0{index + 1}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-muted)] mt-0.5">{layer.role}</p>
                    </button>
                    {index < ARCHITECTURE_LAYERS.length - 1 && (
                      <div className="flex justify-center py-0.5 text-[var(--ink-muted)] opacity-50">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--border)] space-y-1.5">
            <p className="text-xs font-medium text-[var(--accent)]">
              当前层说明 · {selectedLayer.name}
            </p>
            <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
              {selectedLayer.details}
            </p>
            <p className="text-xs text-[var(--ink-muted)]">{selectedLayer.riskNote}</p>
          </div>
        </div>
      </div>

      {/* Persistent Deployment & Keep-Alive Checklist */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 sm:p-6 md:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border)]">
          <div className="space-y-1">
            <h3 className="font-serif text-xl sm:text-2xl text-[var(--ink)]">
              部署命令与防杀保活自检清单
            </h3>
            <p className="text-xs text-[var(--ink-muted)]">
              勾选进度保存在当前浏览器；初次安装完成后，日常几乎无需再打开此页。
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="font-mono text-lg text-[var(--ink)] tabular-nums">
              {doneCount} / {totalItems} <span className="text-xs text-[var(--ink-muted)]">({pct}%)</span>
            </p>
            <div className="w-40 h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden mt-1.5">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="space-y-8">
          {XIAOMI_CHECKLIST.map((group) => (
            <div key={group.id} className="space-y-3">
              <div className="space-y-1">
                <h4 className="font-serif text-lg text-[var(--ink)]">{group.title}</h4>
                <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                  {group.subtitle}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {group.items.map((item) => {
                  const checked = checkedIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      className="rounded-lg border border-[var(--border)] bg-[var(--canvas)]/60 p-4 flex flex-col justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleCheck(item.id)}
                        className="w-full flex items-start gap-3 text-left cursor-pointer"
                      >
                        <span
                          className={`mt-0.5 w-5 h-5 rounded flex items-center justify-center border shrink-0 transition-colors ${
                            checked
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-ink)]'
                              : 'border-[var(--border-strong)] bg-[var(--surface)]'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </span>
                        <div className="space-y-1 min-w-0">
                          <p
                            className={`text-sm font-medium leading-snug ${
                              checked
                                ? 'text-[var(--ink-muted)] line-through'
                                : 'text-[var(--ink)]'
                            }`}
                          >
                            {item.title}
                            {item.critical && !checked && (
                              <span className="ml-2 text-xs font-normal text-[var(--warn)]">
                                必做
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                            {item.detail}
                          </p>
                        </div>
                      </button>

                      {item.command && (
                        <div className="relative rounded-md bg-[var(--surface-muted)] border border-[var(--border)] p-3 pr-10 overflow-x-auto">
                          <pre className="font-mono text-[11px] leading-relaxed text-[var(--ink-secondary)] whitespace-pre">
                            {item.command}
                          </pre>
                          <button
                            type="button"
                            onClick={() => handleCopy(item.id, item.command!)}
                            aria-label={`复制 ${item.title} 命令`}
                            className="absolute top-2 right-2 p-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                          >
                            {copiedId === item.id ? (
                              <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
