import React, { useEffect, useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const isStandalone =
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches) ||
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

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.currentTarget.blur();
          void install();
        }}
        data-testid="pwa-install-btn"
        className={`forge-btn forge-btn-emerald font-pixel flex items-center justify-center gap-2 whitespace-nowrap ${
          compact ? 'text-[10px] px-3.5 py-2' : 'text-xs px-4 py-2.5'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        INSTALLA APP
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            setShowGuide(true);
          }}
          data-testid="pwa-install-ios-btn"
          className={`forge-btn forge-btn-iron font-pixel flex items-center justify-center gap-2 whitespace-nowrap ${
            compact ? 'text-[10px] px-3.5 py-2' : 'text-xs px-4 py-2.5'
          }`}
        >
          <Smartphone className="w-4 h-4 shrink-0 text-[#FFD23F]" />
          INSTALLA SU IPHONE
        </button>

        {showGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#08040C]/88 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="forge-panel w-full max-w-sm p-5 space-y-4 text-left">
              <div className="flex items-center justify-between border-b-2 forge-divider pb-3">
                <h3 id="ios-install-title" className="font-pixel text-sm text-[#FFD23F]">
                  INSTALLA APP SU iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Chiudi guida installazione"
                  className="forge-btn forge-btn-iron w-9 h-9 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2 text-sm font-arcade text-[#EFE5D1] forge-well p-3.5 list-decimal list-inside">
                <li>
                  Tocca il tasto <strong className="text-[#FFD23F]">Condividi</strong> nella barra di Safari.
                </li>
                <li>
                  Scorri e tocca <strong className="text-[#FFD23F]">Aggiungi alla schermata Home</strong>.
                </li>
                <li>
                  Apri <strong className="text-[#FFD23F]">DevilsBall</strong> come app a schermo intero anche offline!
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="forge-btn forge-btn-fire font-pixel text-xs w-full py-3"
              >
                HO CAPITO
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="fixed bottom-3 left-3 z-50 forge-panel-ember px-3 py-2 flex items-center gap-2 text-xs font-arcade font-bold text-[#FFD23F] pointer-events-none"
      role="status"
      aria-live="polite"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Modalità Offline — Bot e Modalità Run pronti!</span>
    </div>
  );
};
