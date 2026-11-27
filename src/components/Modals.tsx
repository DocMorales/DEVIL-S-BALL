import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Trophy, RotateCcw, Home, Play, X, Download, Upload, Trash2 } from 'lucide-react';
import { CHARACTER_PRESETS } from '../config/gameConfig';
import type { MatchSummary, UserSettings } from '../game/types';
import { getGameAssets } from '../theme/assetLoader';
import { getSpriteBank } from '../theme/pixelSprites';
import { PWAInstallButton } from './PWAInstallButton';

interface PauseModalProps {
  isOnline?: boolean;
  isRunMode?: boolean;
  onResume: () => void;
  onRestart: () => void;
  onOpenSettings: () => void;
  onExitToTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  isOnline = false,
  isRunMode = false,
  onResume,
  onRestart,
  onOpenSettings,
  onExitToTitle,
}) => (
  <div
    className="fixed inset-0 z-30 flex items-center justify-center bg-[#08040C]/85 backdrop-blur-[2px] p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="pause-title"
  >
    <div className="forge-panel w-full max-w-sm p-6 text-center space-y-4">
      <div className="border-b-2 forge-divider pb-3">
        <h2 id="pause-title" className="font-pixel text-lg sm:text-xl text-[#FFD23F] forge-title-glow">
          {isOnline ? 'MENU ONLINE' : 'PAUSA'}
        </h2>
        <p className="text-sm text-[#D6C7B5] mt-2">
          {isOnline
            ? 'La partita online continua in tempo reale. Torna subito in arena!'
            : isRunMode
            ? 'La Run è in pausa. Se esci, il girone resta salvato sulla mappa.'
            : 'La partita è sospesa. Riprendi quando sei pronto.'}
        </p>
      </div>

      <div className="flex flex-col gap-3 pt-1">
        <button
          type="button"
          onClick={onResume}
          className="forge-btn forge-btn-emerald font-pixel text-xs py-3.5 px-5 flex items-center justify-center gap-2 whitespace-nowrap"
        >
          <Play className="w-4 h-4 shrink-0" /> RIPRENDI
        </button>
        {!isOnline && !isRunMode && (
          <button
            type="button"
            onClick={onRestart}
            className="forge-btn forge-btn-fire font-pixel text-xs py-3 px-5 flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4 shrink-0" /> RICOMINCIA
          </button>
        )}
        <button
          type="button"
          onClick={onOpenSettings}
          className="forge-btn forge-btn-iron font-pixel text-xs py-3 px-5 whitespace-nowrap"
        >
          IMPOSTAZIONI
        </button>
        <button
          type="button"
          onClick={onExitToTitle}
          className="forge-btn forge-btn-iron text-[#E3D4C0]/85 font-pixel text-xs py-3 px-5 flex items-center justify-center gap-2 whitespace-nowrap"
        >
          <Home className="w-4 h-4 shrink-0" />{' '}
          {isOnline ? 'ESCI DALLA STANZA' : isRunMode ? 'SALVA E TORNA AL MENU' : 'TORNA AL MENU'}
        </button>
      </div>
    </div>
  </div>
);

interface EndMatchModalProps {
  summary: MatchSummary;
  isOnline?: boolean;
  isOnlineHost?: boolean;
  localPlayerId?: string | null;
  onRematch: () => void;
  onReturnToOnlineLobby?: () => void;
  onExitToTitle: () => void;
}

export const EndMatchModal: React.FC<EndMatchModalProps> = ({
  summary,
  isOnline = false,
  isOnlineHost = false,
  localPlayerId = null,
  onRematch,
  onReturnToOnlineLobby,
  onExitToTitle,
}) => {
  const [assetVer, setAssetVer] = useState(0);

  useEffect(() => {
    return getGameAssets().subscribe(() => setAssetVer((v) => v + 1));
  }, []);

  const portraits = useMemo(() => {
    void assetVer;
    const bank = getSpriteBank();
    return CHARACTER_PRESETS.map((p) => bank.getPortraitDataUrl(p.id, 'win'));
  }, [assetVer]);

  const podium = summary.standings.slice(0, 3);

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#08040C]/88 backdrop-blur-[2px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="endmatch-title"
    >
      <div className="forge-panel w-full max-w-xl p-5 sm:p-6 my-auto">
        <div className="text-center border-b-2 forge-divider pb-4 mb-5">
          <div className="flex items-center justify-center gap-2.5 mb-2">
            <Trophy className="w-6 h-6 text-[#FFD23F]" />
            <h2
              id="endmatch-title"
              className={`font-pixel text-lg sm:text-xl forge-title-glow ${
                summary.humanWon ? 'text-[#49E88C]' : 'text-[#FF7A29]'
              }`}
            >
              {summary.humanWon ? 'VITTORIA!' : 'FINE PARTITA'}
            </h2>
          </div>
          <p className="font-arcade text-sm sm:text-base text-[#E7D8C3]">
            Campione dell&apos;arena:{' '}
            <strong className="text-[#FFD23F] font-pixel text-xs ml-1">{summary.winnerName}</strong>
          </p>
        </div>

        {/* Podio top 3 con sprite 16-bit */}
        <div className="grid grid-cols-3 gap-2.5 items-end mb-5 forge-well p-3">
          {[podium[1], podium[0], podium[2]].map((entry, slotIdx) => {
            if (!entry) return <div key={slotIdx} />;
            const isFirst = entry.rank === 1;
            return (
              <div
                key={entry.id}
                className={`flex flex-col items-center p-2.5 ${
                  isFirst ? 'forge-tile-active -translate-y-1' : 'forge-tile'
                }`}
              >
                <span
                  className={`font-pixel text-xs mb-1 ${
                    isFirst ? 'text-[#FFD23F]' : 'text-[#F0B94B]'
                  }`}
                >
                  #{entry.rank}
                </span>
                <img
                  src={portraits[entry.presetId % portraits.length]}
                  alt={entry.name}
                  className="w-12 h-14 object-contain pixel-art"
                />
                <span className="font-pixel text-[9px] text-[#F5EEDC] mt-1 truncate max-w-full">
                  {entry.name}
                </span>
              </div>
            );
          })}
        </div>

        {/* 3 metriche chiave tabular-nums */}
        <div className="grid grid-cols-3 gap-2.5 mb-5 text-center tabular-nums">
          <div className="forge-well p-2.5">
            <div className="font-pixel text-[8px] text-[#C8B8A4]">MAX SCAMBI</div>
            <div className="font-pixel text-base text-[#FF9B3D] mt-1.5">{summary.maxRally}</div>
          </div>
          <div className="forge-well p-2.5">
            <div className="font-pixel text-[8px] text-[#C8B8A4]">PERFETTI</div>
            <div className="font-pixel text-base text-[#49E88C] mt-1.5">
              {summary.humanPerfectHits}
            </div>
          </div>
          <div className="forge-well p-2.5">
            <div className="font-pixel text-[8px] text-[#C8B8A4]">DURATA</div>
            <div className="font-pixel text-base text-[#FFD23F] mt-1.5">
              {summary.durationSec}s
            </div>
          </div>
        </div>

        {/* Classifica completa di eliminazione */}
        {summary.standings.length > 3 && (
          <div className="mb-5 max-h-32 overflow-y-auto forge-well divide-y divide-[#31262D]">
            {summary.standings.slice(3).map((st) => (
              <div
                key={st.id}
                className="flex items-center justify-between px-3 py-1.5 text-xs font-arcade tabular-nums"
              >
                <span>
                  <strong className="font-pixel text-[9px] text-[#F0B94B] mr-2">
                    #{st.rank}
                  </strong>
                  {st.name}{' '}
                  {localPlayerId ? (st.id === localPlayerId ? '(TU)' : '') : st.isHuman ? '(TU)' : ''}
                </span>
                <span className="text-[#C8B8A4]">Perfetti: {st.perfectHits}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          {(!isOnline || isOnlineHost) && (
            <button
              type="button"
              data-start="true"
              onClick={onRematch}
              className="forge-btn forge-btn-fire font-pixel text-xs sm:text-sm px-6 py-3.5 flex items-center gap-2 whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4 shrink-0" /> RIVINCITA
            </button>
          )}
          {isOnline && isOnlineHost && onReturnToOnlineLobby && (
            <button
              type="button"
              onClick={onReturnToOnlineLobby}
              className="forge-btn forge-btn-gold font-pixel text-xs px-5 py-3.5 whitespace-nowrap"
            >
              LOBBY STANZA
            </button>
          )}
          {isOnline && !isOnlineHost && (
            <div className="w-full text-center text-xs text-[#F0B94B] mb-1">
              In attesa che l&apos;Host avvii la rivincita o torni in lobby...
            </div>
          )}
          <button
            type="button"
            onClick={onExitToTitle}
            className="forge-btn forge-btn-iron font-pixel text-xs px-5 py-3.5 flex items-center gap-2 whitespace-nowrap"
          >
            <Home className="w-4 h-4 shrink-0" /> {isOnline ? 'ESCI DALLA STANZA' : 'ESCI'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface SettingsModalProps {
  settings: UserSettings;
  onChange: (next: UserSettings) => void;
  onClose: () => void;
  careerAnime?: number;
  onExportRunProgress?: () => void;
  onImportRunProgress?: (rawJson: string) => { ok: boolean; error?: string };
  onResetRunProgress?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onChange,
  onClose,
  careerAnime = 0,
  onExportRunProgress,
  onImportRunProgress,
  onResetRunProgress,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);
  const [statusNote, setStatusNote] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportRunProgress) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const res = onImportRunProgress(content);
      if (res.ok) {
        setStatusNote({ ok: true, text: 'Progressi della Modalità Run importati con successo!' });
      } else {
        setStatusNote({ ok: false, text: res.error ?? 'Importazione fallita.' });
      }
    };
    reader.onerror = () => {
      setStatusNote({ ok: false, text: 'Errore nella lettura del file selezionato.' });
    };
    reader.readAsText(file);
  };

  return (
  <div
    className="fixed inset-0 z-40 flex items-center justify-center bg-[#08040C]/88 backdrop-blur-[2px] p-4 overflow-y-auto"
    role="dialog"
    aria-modal="true"
    aria-labelledby="settings-title"
  >
    <div className="forge-panel w-full max-w-md p-5 sm:p-6 my-auto space-y-4 max-h-[92vh] overflow-y-auto">
      <div className="flex items-center justify-between border-b-2 forge-divider pb-3">
        <h2 id="settings-title" className="font-pixel text-base text-[#FFD23F] forge-title-glow">
          IMPOSTAZIONI
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Chiudi impostazioni"
          className="forge-btn forge-btn-iron w-9 h-9 flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-3">
        <label className="flex items-center justify-between forge-well px-3.5 py-2.5 cursor-pointer">
          <span className="font-pixel text-[10px] text-[#F5EEDC]">AUDIO DISATTIVATO (MUTO)</span>
          <input
            type="checkbox"
            checked={settings.muted}
            onChange={(e) => onChange({ ...settings, muted: e.target.checked })}
            className="w-5 h-5 accent-[#E8551B] cursor-pointer"
          />
        </label>

        <div className="forge-well px-3.5 py-3 space-y-2.5">
          <div className="flex justify-between font-pixel text-[9px] text-[#F0B94B] tabular-nums">
            <label htmlFor="sfx-vol">VOLUME EFFETTI ARCADE</label>
            <span className="text-[#FFD23F]">{Math.round(settings.sfxVolume * 100)}%</span>
          </div>
          <input
            id="sfx-vol"
            type="range"
            min={0}
            max={100}
            value={Math.round(settings.sfxVolume * 100)}
            onChange={(e) => onChange({ ...settings, sfxVolume: Number(e.target.value) / 100 })}
            className="w-full accent-[#E8551B] cursor-pointer"
          />

          <div className="flex justify-between font-pixel text-[9px] text-[#F0B94B] tabular-nums pt-1">
            <label htmlFor="music-vol">VOLUME MUSICA CHIPTUNE</label>
            <span className="text-[#FFD23F]">{Math.round(settings.musicVolume * 100)}%</span>
          </div>
          <input
            id="music-vol"
            type="range"
            min={0}
            max={100}
            value={Math.round(settings.musicVolume * 100)}
            onChange={(e) => onChange({ ...settings, musicVolume: Number(e.target.value) / 100 })}
            className="w-full accent-[#F0B94B] cursor-pointer"
          />
        </div>

        {/* Controlli Mobile (Touch) */}
        <div className="forge-well px-3.5 py-3 space-y-2.5">
          <div className="font-pixel text-[10px] text-[#F0B94B]">CONTROLLI MOBILE (TOUCH)</div>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'joystick', label: 'JOYSTICK' },
                { id: 'dpad', label: 'CROCE 4 FRECCE' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={settings.mobileMoveStyle === opt.id}
                onClick={() => onChange({ ...settings, mobileMoveStyle: opt.id })}
                className={`forge-btn py-2 px-2 font-pixel text-[8px] whitespace-nowrap ${
                  settings.mobileMoveStyle === opt.id ? 'forge-btn-gold' : 'forge-btn-iron'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'small', label: 'PICCOLI' },
                { id: 'medium', label: 'MEDI' },
                { id: 'large', label: 'GRANDI' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={settings.mobileControlSize === opt.id}
                onClick={() => onChange({ ...settings, mobileControlSize: opt.id })}
                className={`forge-btn py-2 px-1 font-pixel text-[8px] whitespace-nowrap ${
                  settings.mobileControlSize === opt.id ? 'forge-btn-copper' : 'forge-btn-iron'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between pt-1 cursor-pointer">
            <span className="font-pixel text-[9px] text-[#F5EEDC]">
              MANCINO (INVERTI LATI)
            </span>
            <input
              type="checkbox"
              checked={settings.mobileLeftHanded}
              onChange={(e) => onChange({ ...settings, mobileLeftHanded: e.target.checked })}
              className="w-5 h-5 accent-[#E8551B] cursor-pointer"
            />
          </label>
        </div>

        <label className="flex items-center justify-between gap-3 forge-well px-3.5 py-2.5 cursor-pointer">
          <div>
            <div className="font-pixel text-[10px] text-[#F5EEDC]">RIDUCI EFFETTI</div>
            <div className="text-xs text-[#C8B8A4] mt-0.5">
              Disattiva fulmini, colate animate, tremolio e lampeggi
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.reduceEffects}
            onChange={(e) => onChange({ ...settings, reduceEffects: e.target.checked })}
            className="w-5 h-5 accent-[#E8551B] cursor-pointer shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-3 forge-well px-3.5 py-2.5 cursor-pointer">
          <div>
            <div className="font-pixel text-[10px] text-[#F5EEDC]">MODALITÀ DALTONICI</div>
            <div className="text-xs text-[#C8B8A4] mt-0.5">
              Evidenzia simboli unici su settori e targhette
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.colorblindMode}
            onChange={(e) => onChange({ ...settings, colorblindMode: e.target.checked })}
            className="w-5 h-5 accent-[#49E88C] cursor-pointer shrink-0"
          />
        </label>
        {/* Gestione Progressi Modalità Run (solo locali) & Installa App */}
        {(onExportRunProgress || onImportRunProgress || onResetRunProgress) && (
          <div className="forge-well px-3.5 py-3 space-y-3" data-testid="run-progress-settings">
            <div className="flex items-center justify-between gap-2">
              <div className="font-pixel text-xs text-[#F0B94B]">PROGRESSI MODALITÀ RUN</div>
              <span className="text-xs font-arcade font-bold text-[#C9A8FF] tabular-nums">
                👻 {careerAnime} anime
              </span>
            </div>
            <p className="text-xs font-arcade text-[#D6C7B5] leading-snug">
              I progressi restano solo su questo dispositivo. Puoi esportarli in un file JSON o azzerarli.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {onExportRunProgress && (
                <button
                  type="button"
                  onClick={() => {
                    onExportRunProgress();
                    setStatusNote({ ok: true, text: 'Backup JSON scaricato sul dispositivo.' });
                  }}
                  data-testid="export-run-btn"
                  className="forge-btn forge-btn-iron font-pixel text-xs py-2.5 px-3 flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4 text-[#FFD23F] shrink-0" /> ESPORTA
                </button>
              )}

              {onImportRunProgress && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    data-testid="import-run-btn"
                    className="forge-btn forge-btn-iron font-pixel text-xs py-2.5 px-3 flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4 text-[#49E88C] shrink-0" /> IMPORTA
                  </button>
                </>
              )}
            </div>

            {onResetRunProgress && !confirmReset && (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                data-testid="reset-run-btn"
                className="forge-btn forge-btn-iron text-[#FF8599] font-pixel text-xs py-2.5 px-3 w-full flex items-center justify-center gap-2"
              >
                <Trash2 className="w-4 h-4 shrink-0" /> AZZERA I PROGRESSI
              </button>
            )}

            {onResetRunProgress && confirmReset && (
              <div className="forge-panel-ember p-3 space-y-2.5">
                <p className="text-xs font-arcade font-bold text-[#FFD23F] leading-snug">
                  Sei sicuro? Cancellerai run attiva, sblocchi, collezione e record giornalieri.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="forge-btn forge-btn-iron font-pixel text-xs py-2"
                  >
                    ANNULLA
                  </button>
                  <button
                    type="button"
                    data-testid="confirm-reset-run-btn"
                    onClick={() => {
                      onResetRunProgress();
                      setConfirmReset(false);
                      setStatusNote({ ok: true, text: 'Tutti i progressi della Modalità Run sono stati azzerati.' });
                    }}
                    className="forge-btn forge-btn-fire font-pixel text-xs py-2"
                  >
                    CONFERMA
                  </button>
                </div>
              </div>
            )}

            {statusNote && (
              <p
                className={`text-xs font-arcade font-semibold ${
                  statusNote.ok ? 'text-[#49E88C]' : 'text-[#FF7A8F]'
                }`}
              >
                {statusNote.text}
              </p>
            )}
          </div>
        )}

        <div className="flex justify-center">
          <PWAInstallButton />
        </div>
      </div>

      <div className="pt-2 border-t-2 forge-divider flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="forge-btn forge-btn-fire font-pixel text-xs px-6 py-3 whitespace-nowrap"
        >
          SALVA &amp; CHIUDI
        </button>
      </div>
    </div>
  </div>
  );
};

interface CreditsModalProps {
  onClose: () => void;
}

export const CreditsModal: React.FC<CreditsModalProps> = ({ onClose }) => (
  <div
    className="fixed inset-0 z-40 flex items-center justify-center bg-[#08040C]/88 backdrop-blur-[2px] p-4 overflow-y-auto"
    role="dialog"
    aria-modal="true"
    aria-labelledby="credits-title"
  >
    <div className="forge-panel w-full max-w-lg p-5 sm:p-6 my-auto space-y-4">
      <div className="flex items-center justify-between border-b-2 forge-divider pb-3">
        <h2 id="credits-title" className="font-pixel text-base text-[#FFD23F] forge-title-glow">
          CREDITI &amp; PRIVACY
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Chiudi crediti"
          className="forge-btn forge-btn-iron w-9 h-9 flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-3 text-sm text-[#EFE5D1]">
        <div>
          <h3 className="font-pixel text-[10px] text-[#F0B94B] mb-2">RISORSE E LICENZE</h3>
          <ul className="space-y-1.5 text-xs forge-well p-3.5 text-[#DDD0BE] leading-relaxed">
            <li>
              <strong className="text-[#F5EEDC]">Grafica &amp; Sprite 16-Bit (Arena Vulcanica, Personaggi, UI):</strong>{' '}
              Asset pixel-art arcade originali del progetto e animazioni procedurali Canvas 2D.
            </li>
            <li>
              <strong className="text-[#F5EEDC]">Audio &amp; Musica Chiptune Arcade:</strong> Sintesi procedurale Web Audio API originale.
            </li>
            <li>
              <strong className="text-[#F5EEDC]">Font &ldquo;Press Start 2P&rdquo; &amp; &ldquo;Chakra Petch&rdquo;:</strong> SIL Open Font License (OFL 1.1) via Google Fonts.
            </li>
            <li>
              <strong className="text-[#F5EEDC]">Icone UI (Lucide):</strong> Licenza ISC.
            </li>
          </ul>
        </div>

        <div>
          <h3 className="font-pixel text-[10px] text-[#F0B94B] mb-2">PRIVACY &amp; SICUREZZA (IT / EN)</h3>
          <div className="text-xs forge-well p-3.5 space-y-2 leading-relaxed text-[#DDD0BE]">
            <p>
              <strong className="text-[#F5EEDC]">IT:</strong> Gioco gratuito senza pubblicità, senza account e senza tracciamento. Le preferenze (audio, accessibilità, ultimo nickname) restano salvate solo localmente sul dispositivo. Nessuna chat libera: solo 6 emote predefinite e nickname filtrati.
            </p>
            <p>
              <strong className="text-[#F5EEDC]">EN:</strong> Free game with no ads, no accounts, and no tracking. Preferences (audio, accessibility, last nickname) stay stored locally on your device. No free-text chat: preset emotes only and filtered nicknames.
            </p>
          </div>
        </div>
      </div>

      <div className="pt-2 border-t-2 forge-divider flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="forge-btn forge-btn-gold font-pixel text-xs px-6 py-3 whitespace-nowrap"
        >
          CHIUDI
        </button>
      </div>
    </div>
  </div>
);
