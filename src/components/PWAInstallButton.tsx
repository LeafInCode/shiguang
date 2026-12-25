import { useEffect, useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { useDialogA11y } from '../utils/useDialogA11y';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-full bg-[var(--warn)] text-white px-3.5 py-1.5 text-xs font-medium shadow-lg no-print"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>当前离线 · 已启用本地缓存</span>
    </div>
  );
}

function IOSInstallGuideDialog({ onClose }: { onClose: () => void }) {
  useDialogA11y(onClose);
  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="添加到主屏幕"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-serif text-lg text-[var(--ink)]">添加到 iPhone 主屏幕</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="min-w-[40px] min-h-[40px] -mr-2 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <ol className="text-sm text-[var(--ink-secondary)] leading-relaxed list-decimal pl-5 space-y-1.5">
          <li>点击 Safari 底部的「分享」按钮。</li>
          <li>向上滑找到并点击「添加到主屏幕」。</li>
          <li>确认名称为「拾光档案」，即可像独立应用一样打开并离线访问。</li>
        </ol>
        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-full bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium cursor-pointer"
        >
          知道了
        </button>
      </div>
    </div>
  );
}

export function PWAInstallButton() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (isInstalled) return null;

  if (deferredPrompt) {
    return (
      <button
        type="button"
        onClick={async () => {
          await deferredPrompt.prompt();
          const { outcome } = await deferredPrompt.userChoice;
          if (outcome === 'accepted') {
            setIsInstalled(true);
            setDeferredPrompt(null);
          }
        }}
        className="inline-flex items-center gap-1 hover:text-[var(--ink)] underline underline-offset-4 cursor-pointer"
      >
        <Download className="w-3 h-3" />
        <span>添加到桌面</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="hover:text-[var(--ink)] underline underline-offset-4 cursor-pointer"
        >
          添加到主屏幕
        </button>
        {showIOSGuide && <IOSInstallGuideDialog onClose={() => setShowIOSGuide(false)} />}
      </>
    );
  }

  return null;
}
