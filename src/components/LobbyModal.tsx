import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Check, RefreshCw, X } from 'lucide-react';
import { CHARACTER_PRESETS, GAME_CONFIG, type BotDifficulty } from '../config/gameConfig';
import { generateRoomCode } from '../game/networkSync';
import type { LobbyConfig } from '../game/types';
import { getGameAssets } from '../theme/assetLoader';
import { getSpriteBank } from '../theme/pixelSprites';

interface LobbyModalProps {
  lobby: LobbyConfig;
  onChange: (next: LobbyConfig) => void;
  onStart: (finalLobby: LobbyConfig) => void;
  onClose: () => void;
}

export const LobbyModal: React.FC<LobbyModalProps> = ({
  lobby,
  onChange,
  onStart,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [assetVer, setAssetVer] = useState(0);

  useEffect(() => {
    return getGameAssets().subscribe(() => setAssetVer((v) => v + 1));
  }, []);

  const portraits = useMemo(() => {
    void assetVer;
    const bank = getSpriteBank();
    return CHARACTER_PRESETS.map((p) => bank.getPortraitDataUrl(p.id, 'idle0'));
  }, [assetVer]);

  const handleCopyCode = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(lobby.roomCode).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const difficulties: Array<{ value: BotDifficulty; label: string }> = [
    { value: 'easy', label: 'Facile' },
    { value: 'medium', label: 'Medio' },
    { value: 'hard', label: 'Difficile' },
  ];

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#0C0314]/88 p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lobby-title"
    >
      <div className="pixel-panel w-full max-w-2xl p-5 sm:p-6 my-auto">
        <div className="flex items-center justify-between gap-4 border-b-2 border-[#421A66] pb-3 mb-5">
          <div>
            <h2 id="lobby-title" className="font-pixel text-base sm:text-lg text-[#FFD23F]">
              LOBBY PARTITA
            </h2>
            <p className="text-xs sm:text-sm text-[#F5EEDC]/75 mt-1">
              Configura arena, bot, vite, Diavoletti e Modalità Caos (2–8 giocatori).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi lobby"
            className="pixel-btn bg-[#2C1244] hover:bg-[#411B64] text-[#F5EEDC] w-10 h-10 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Colonna 1: Personaggio & Nickname */}
          <div className="space-y-4">
            <div>
              <label htmlFor="nickname-input" className="block font-pixel text-[10px] text-[#2EF2FF] mb-2">
                IL TUO NICKNAME (2-16 CAR.)
              </label>
              <input
                id="nickname-input"
                type="text"
                maxLength={16}
                value={lobby.humanName}
                onChange={(e) => onChange({ ...lobby, humanName: e.target.value })}
                placeholder="ROCCO"
                className="w-full bg-[#12051D] border-2 border-[#F5EEDC] px-3 py-2.5 font-pixel text-xs text-[#F5EEDC] focus:outline-none focus:border-[#2EF2FF]"
              />
            </div>

            <div>
              <div className="font-pixel text-[10px] text-[#2EF2FF] mb-2">
                SCEGLI PERSONAGGIO 8-BIT
              </div>
              <div className="grid grid-cols-4 gap-2">
                {CHARACTER_PRESETS.map((preset, idx) => {
                  const selected = lobby.humanPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onChange({ ...lobby, humanPresetId: preset.id })}
                      aria-label={`Seleziona ${preset.name}`}
                      aria-pressed={selected}
                      className={`p-1.5 border-2 flex flex-col items-center gap-1 transition-transform ${
                        selected
                          ? 'bg-[#3A165C] border-[#FFD23F] -translate-y-0.5'
                          : 'bg-[#150722] border-[#421A66] hover:border-[#F5EEDC]/70'
                      }`}
                    >
                      <img
                        src={portraits[idx]}
                        alt={preset.name}
                        className="w-11 h-12 object-contain pixel-art"
                      />
                      <span className="font-pixel text-[8px] text-[#F5EEDC] truncate max-w-full">
                        {preset.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Codice stanza privata offline/pronto online */}
            <div className="bg-[#150722] border-2 border-[#421A66] p-3 flex items-center justify-between gap-2">
              <div>
                <div className="font-pixel text-[9px] text-[#F5EEDC]/70">CODICE STANZA LOCALE</div>
                <div className="font-pixel text-base text-[#FFD23F] tracking-widest mt-1">
                  {lobby.roomCode}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ ...lobby, roomCode: generateRoomCode() })}
                  aria-label="Rigenera codice stanza"
                  className="pixel-btn bg-[#2C1244] hover:bg-[#3F1A61] text-[#F5EEDC] p-2"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  aria-label="Copia codice stanza"
                  className="pixel-btn bg-[#2C1244] hover:bg-[#3F1A61] text-[#2EF2FF] p-2"
                >
                  {copied ? <Check className="w-4 h-4 text-[#39FF88]" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {/* Colonna 2: Regole partita */}
          <div className="space-y-4">
            {/* Partecipanti (2-8) */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label htmlFor="players-range" className="font-pixel text-[10px] text-[#2EF2FF]">
                  PARTECIPANTI (TU + BOT)
                </label>
                <span className="font-pixel text-sm text-[#FFD23F] tabular-nums">
                  {lobby.playerCount}
                </span>
              </div>
              <input
                id="players-range"
                type="range"
                min={GAME_CONFIG.match.minPlayers}
                max={GAME_CONFIG.match.maxPlayers}
                value={lobby.playerCount}
                onChange={(e) => onChange({ ...lobby, playerCount: Number(e.target.value) })}
                className="w-full accent-[#FF5A1F] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-[#F5EEDC]/65 tabular-nums">
                <span>2 (Duello)</span>
                <span>4</span>
                <span>6</span>
                <span>8 (Caos totale)</span>
              </div>
            </div>

            {/* Vite iniziali (1-5) */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <span className="font-pixel text-[10px] text-[#2EF2FF]">VITE INIZIALI</span>
                <span className="font-pixel text-sm text-[#FF5A1F] tabular-nums">{lobby.lives}</span>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => onChange({ ...lobby, lives: n })}
                    aria-pressed={lobby.lives === n}
                    className={`py-2 font-pixel text-xs border-2 tabular-nums ${
                      lobby.lives === n
                        ? 'bg-[#FF5A1F] border-[#F5EEDC] text-[#F5EEDC]'
                        : 'bg-[#150722] border-[#421A66] text-[#F5EEDC]/75 hover:border-[#F5EEDC]/60'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* Difficoltà Bot */}
            <div>
              <div className="font-pixel text-[10px] text-[#2EF2FF] mb-1.5">LIVELLO BOT</div>
              <div className="grid grid-cols-3 gap-1.5">
                {difficulties.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => onChange({ ...lobby, botDifficulty: d.value })}
                    aria-pressed={lobby.botDifficulty === d.value}
                    className={`py-2 px-2 font-pixel text-[10px] border-2 whitespace-nowrap ${
                      lobby.botDifficulty === d.value
                        ? 'bg-[#6B2CFF] border-[#F5EEDC] text-[#F5EEDC]'
                        : 'bg-[#150722] border-[#421A66] text-[#F5EEDC]/75 hover:border-[#F5EEDC]/60'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Interruttori Modalità Caos, Diavoletti, Tutorial */}
            <div className="space-y-2 pt-1">
              <label className="flex items-center justify-between gap-3 bg-[#150722] border-2 border-[#421A66] px-3 py-2 cursor-pointer">
                <div>
                  <div className="font-pixel text-[10px] text-[#F5EEDC]">MODALITÀ CAOS</div>
                  <div className="text-xs text-[#F5EEDC]/70">Scudo, Palla doppia e Palla infuocata</div>
                </div>
                <input
                  type="checkbox"
                  checked={lobby.chaosMode}
                  onChange={(e) => onChange({ ...lobby, chaosMode: e.target.checked })}
                  className="w-5 h-5 accent-[#FF5A1F]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 bg-[#150722] border-2 border-[#421A66] px-3 py-2 cursor-pointer">
                <div>
                  <div className="font-pixel text-[10px] text-[#F5EEDC]">DIAVOLETTI</div>
                  <div className="text-xs text-[#F5EEDC]/70">Gli eliminati disturbano con 4 poteri</div>
                </div>
                <input
                  type="checkbox"
                  checked={lobby.devilsEnabled}
                  onChange={(e) => onChange({ ...lobby, devilsEnabled: e.target.checked })}
                  className="w-5 h-5 accent-[#FF5A1F]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 bg-[#150722] border-2 border-[#421A66] px-3 py-2 cursor-pointer">
                <div>
                  <div className="font-pixel text-[10px] text-[#F5EEDC]">TUTORIAL 30s</div>
                  <div className="text-xs text-[#F5EEDC]/70">Guida rapida in partita</div>
                </div>
                <input
                  type="checkbox"
                  checked={lobby.showTutorial}
                  onChange={(e) => onChange({ ...lobby, showTutorial: e.target.checked })}
                  className="w-5 h-5 accent-[#2EF2FF]"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="mt-6 pt-4 border-t-2 border-[#421A66] flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="pixel-btn bg-[#2C1244] hover:bg-[#3F1A61] text-[#F5EEDC] font-pixel text-xs px-5 py-3"
          >
            INDIETRO
          </button>
          <button
            type="button"
            data-start="true"
            onClick={() => onStart(lobby)}
            className="pixel-btn bg-[#FF5A1F] hover:bg-[#FF733F] text-[#F5EEDC] font-pixel text-xs sm:text-sm px-7 py-3"
          >
            AVVIA PARTITA
          </button>
        </div>
      </div>
    </div>
  );
};
