import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Globe,
  Link2,
  LogOut,
  Play,
  Radio,
  Users,
  X,
} from 'lucide-react';
import { CHARACTER_PRESETS, GAME_CONFIG, type BotDifficulty } from '../config/gameConfig';
import type {
  OnlineConnectionStatus,
  OnlineRoomConfig,
  OnlineRoomState,
} from '../game/networkSync';
import type { P2PRole } from '../game/p2pNetwork';
import { getGameAssets } from '../theme/assetLoader';
import { getSpriteBank } from '../theme/pixelSprites';

interface OnlineLobbyModalProps {
  connectionStatus: OnlineConnectionStatus;
  role: P2PRole;
  clientId: string | null;
  room: OnlineRoomState | null;
  errorMessage: string | null;
  playerName: string;
  playerPresetId: number;
  initialJoinCode?: string;
  onChangeProfile: (name: string, presetId: number) => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onUpdateConfig: (partial: Partial<OnlineRoomConfig>) => void;
  onToggleReady: (isReady: boolean) => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
  onClose: () => void;
}

export const OnlineLobbyModal: React.FC<OnlineLobbyModalProps> = ({
  connectionStatus,
  role,
  clientId,
  room,
  errorMessage,
  playerName,
  playerPresetId,
  initialJoinCode = '',
  onChangeProfile,
  onCreateRoom,
  onJoinRoom,
  onUpdateConfig,
  onToggleReady,
  onStartMatch,
  onLeaveRoom,
  onClose,
}) => {
  const [joinCode, setJoinCode] = useState(initialJoinCode.toUpperCase());
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [assetVer, setAssetVer] = useState(0);

  useEffect(() => {
    return getGameAssets().subscribe(() => setAssetVer((v) => v + 1));
  }, []);

  const portraits = useMemo(() => {
    void assetVer;
    const bank = getSpriteBank();
    return CHARACTER_PRESETS.map((p) => bank.getPortraitDataUrl(p.id, 'idle0'));
  }, [assetVer]);

  const isHost = Boolean(room && clientId && room.hostClientId === clientId);
  const myMember = room?.members.find((m) => m.clientId === clientId) ?? null;

  const difficulties: Array<{ value: BotDifficulty; label: string }> = [
    { value: 'easy', label: 'Facile' },
    { value: 'medium', label: 'Medio' },
    { value: 'hard', label: 'Difficile' },
  ];

  const handleCopyCode = () => {
    if (!room) return;
    navigator.clipboard?.writeText(room.roomCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  const handleCopyLink = () => {
    if (!room || typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length === 4) {
      onJoinRoom(cleaned);
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#0C0314]/88 p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="online-lobby-title"
    >
      <div className="pixel-panel w-full max-w-3xl p-4 sm:p-5 my-auto max-h-[94vh] overflow-y-auto">
        {/* Intestazione */}
        <div className="flex items-center justify-between gap-4 border-b-2 border-[#421A66] pb-2.5 mb-3">
          <div>
            <div className="flex items-center gap-2.5">
              <Globe className="w-5 h-5 text-[#2EF2FF]" />
              <h2 id="online-lobby-title" className="font-pixel text-sm sm:text-base text-[#2EF2FF]">
                MULTIPLAYER ONLINE P2P
              </h2>
            </div>
            <p className="text-xs text-[#F5EEDC]/75 mt-0.5">
              {room
                ? 'Il browser dell’Host fa da server: condividi il codice o il link diretto con gli amici.'
                : 'Chi crea la stanza fa da server diretto (P2P); gli amici entrano col codice a 4 lettere.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (room || role !== 'idle') onLeaveRoom();
              onClose();
            }}
            aria-label="Chiudi multiplayer online"
            className="pixel-btn bg-[#2C1244] hover:bg-[#411B64] text-[#F5EEDC] w-9 h-9 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Errore stanza */}
        {errorMessage && (
          <div
            role="alert"
            className="mb-3 bg-[#3D0C1D] border-2 border-[#FF3B5C] px-3 py-2 text-xs font-pixel text-[#FFD23F]"
          >
            {errorMessage}
          </div>
        )}

        {/* Stato connessione attivo SOLO quando ci si sta connettendo a un Host */}
        {role === 'client' && connectionStatus === 'connecting' && !room && (
          <div className="mb-3 bg-[#150722] border-2 border-[#2EF2FF] px-3 py-2 text-xs font-pixel text-[#2EF2FF] flex items-center justify-between gap-2">
            <span>CONNESSIONE ALL&apos;HOST IN CORSO...</span>
            <button
              type="button"
              onClick={onLeaveRoom}
              className="pixel-btn bg-[#2C1244] text-[#F5EEDC] text-[9px] px-2.5 py-1"
            >
              ANNULLA
            </button>
          </div>
        )}

        {!room ? (
          /* ================= VISTA 1: CREA (HOST=SERVER) O ENTRA (CLIENT) ================= */
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Colonna 1: Profilo giocatore */}
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="online-nickname-input"
                  className="block font-pixel text-[10px] text-[#2EF2FF] mb-2"
                >
                  IL TUO NICKNAME (2-16 CAR.)
                </label>
                <input
                  id="online-nickname-input"
                  type="text"
                  maxLength={16}
                  value={playerName}
                  onChange={(e) => onChangeProfile(e.target.value, playerPresetId)}
                  placeholder="ROCCO"
                  className="w-full min-w-0 bg-[#12051D] border-2 border-[#F5EEDC] px-3 py-2.5 font-pixel text-xs text-[#F5EEDC] focus:outline-none focus:border-[#2EF2FF]"
                />
              </div>

              <div>
                <div className="font-pixel text-[10px] text-[#2EF2FF] mb-2">
                  SCEGLI PERSONAGGIO 8-BIT
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {CHARACTER_PRESETS.map((preset, idx) => {
                    const selected = playerPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onChangeProfile(playerName, preset.id)}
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
                          className="w-10 h-11 object-contain pixel-art"
                        />
                        <span className="font-pixel text-[8px] text-[#F5EEDC] truncate max-w-full">
                          {preset.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Colonna 2: Crea Stanza (Host = Server) o Entra con Codice (Client) */}
            <div className="space-y-4">
              <button
                type="button"
                data-testid="create-online-room-btn"
                onClick={onCreateRoom}
                className="w-full pixel-btn bg-[#39FF88] hover:bg-[#5EFFA1] text-[#14061F] font-pixel text-xs sm:text-sm py-3.5 px-4 flex items-center justify-center gap-2"
              >
                <Users className="w-4 h-4 shrink-0" /> CREA STANZA (HOST)
              </button>

              <form
                onSubmit={handleJoinSubmit}
                className="bg-[#150722] border-2 border-[#421A66] p-3 space-y-2.5"
              >
                <label
                  htmlFor="join-code-input"
                  className="block font-pixel text-[9px] text-[#FFD23F]"
                >
                  ENTRA COME CLIENT (CODICE 4 CARATTERI)
                </label>
                <div className="flex items-stretch gap-2">
                  <input
                    id="join-code-input"
                    data-testid="join-code-input"
                    type="text"
                    maxLength={4}
                    value={joinCode}
                    onChange={(e) =>
                      setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    }
                    placeholder="ABCD"
                    className="flex-1 min-w-0 w-full bg-[#12051D] border-2 border-[#F5EEDC] px-3 py-2 font-pixel text-sm tracking-widest text-[#FFD23F] uppercase focus:outline-none focus:border-[#2EF2FF]"
                  />
                  <button
                    type="submit"
                    data-testid="join-code-submit"
                    disabled={joinCode.trim().length !== 4 || role === 'client'}
                    className="pixel-btn bg-[#6B2CFF] hover:bg-[#7F47FF] disabled:opacity-45 text-[#F5EEDC] font-pixel text-[10px] px-4 py-2 shrink-0 whitespace-nowrap"
                  >
                    ENTRA
                  </button>
                </div>
              </form>

              <div className="bg-[#150722] border-2 border-[#421A66] p-3 space-y-2">
                <div className="font-pixel text-[9px] text-[#2EF2FF] flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 text-[#39FF88]" /> MODALITÀ HOST-SERVER P2P
                </div>
                <p className="text-xs text-[#F5EEDC]/80 leading-relaxed">
                  <strong>1. Host:</strong> crea la stanza e diventa subito il server della partita
                  direttamente dal browser.
                </p>
                <p className="text-xs text-[#F5EEDC]/80 leading-relaxed">
                  <strong>2. Client:</strong> inserisci il codice a 4 lettere oppure apri il link
                  condiviso dall&apos;Host per unirti in tempo reale.
                </p>
              </div>
            </div>
          </div>
        ) : (
          /* ================= VISTA 2: DENTRO LA STANZA ONLINE ================= */
          <div className="space-y-3">
            {/* Barra Codice Stanza & Stato Host/Client */}
            <div className="bg-[#150722] border-2 border-[#2EF2FF] px-3 py-2 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <div className="font-pixel text-[9px] flex items-center gap-1.5">
                  <Radio
                    className={`w-3.5 h-3.5 ${
                      connectionStatus === 'connected' ? 'text-[#39FF88]' : 'text-[#FFD23F]'
                    }`}
                  />
                  <span
                    className={
                      connectionStatus === 'connected' ? 'text-[#39FF88]' : 'text-[#FFD23F]'
                    }
                  >
                    {isHost
                      ? connectionStatus === 'connected'
                        ? 'HOST SERVER ATTIVO'
                        : 'AVVIO HOST P2P...'
                      : 'CONNESSO ALL’HOST'}
                  </span>
                </div>
                <div
                  data-testid="online-room-code"
                  className="font-pixel text-lg sm:text-xl text-[#FFD23F] tracking-[0.22em]"
                >
                  {room.roomCode}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="pixel-btn bg-[#2C1244] hover:bg-[#3F1A61] text-[#F5EEDC] font-pixel text-[9px] px-2.5 py-1.5 flex items-center gap-1.5"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#39FF88]" /> COPIATO
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#2EF2FF]" /> COPIA CODICE
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="pixel-btn bg-[#2C1244] hover:bg-[#3F1A61] text-[#F5EEDC] font-pixel text-[9px] px-2.5 py-1.5 flex items-center gap-1.5"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#39FF88]" /> LINK COPIATO
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5 text-[#FFD23F]" /> COPIA LINK
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Colonna 1: Elenco Giocatori Connessi */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-pixel text-[10px] text-[#2EF2FF]">
                    GIOCATORI ({room.members.length}/{room.config.playerCount})
                  </span>
                  {room.config.playerCount > room.members.length && (
                    <span className="text-xs text-[#F5EEDC]/70">
                      +{room.config.playerCount - room.members.length} Bot
                    </span>
                  )}
                </div>

                <div
                  data-testid="online-members-list"
                  className="space-y-1.5 bg-[#150722] border-2 border-[#421A66] p-2 max-h-52 overflow-y-auto"
                >
                  {room.members.map((m) => {
                    const isMe = m.clientId === clientId;
                    return (
                      <div
                        key={m.clientId}
                        className={`flex items-center justify-between gap-2 px-2 py-1.5 border-2 ${
                          isMe
                            ? 'bg-[#2C1244] border-[#2EF2FF]'
                            : 'bg-[#1D0A2E] border-[#421A66]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <img
                            src={portraits[m.presetId % portraits.length]}
                            alt={m.name}
                            className="w-7 h-8 object-contain pixel-art shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {m.isHost && <Crown className="w-3.5 h-3.5 text-[#FFD23F] shrink-0" />}
                              <span className="font-pixel text-[10px] text-[#F5EEDC] truncate">
                                {m.name}
                              </span>
                              {isMe && (
                                <span className="font-pixel text-[8px] text-[#2EF2FF]">(TU)</span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#F5EEDC]/65">
                              {m.isHost ? 'Host (Server)' : 'Client connesso'}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`font-pixel text-[8px] px-2 py-1 border shrink-0 ${
                            m.isReady || m.isHost
                              ? 'bg-[#143D29] border-[#39FF88] text-[#39FF88]'
                              : 'bg-[#2A1438] border-[#6B2CFF] text-[#F5EEDC]/75'
                          }`}
                        >
                          {m.isHost ? 'HOST' : m.isReady ? 'PRONTO' : 'ATTESA'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Selezione rapida personaggio in stanza */}
                <div>
                  <div className="font-pixel text-[9px] text-[#F5EEDC]/75 mb-1">
                    CAMBIA PERSONAGGIO
                  </div>
                  <div className="grid grid-cols-8 gap-1">
                    {CHARACTER_PRESETS.map((preset, idx) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onChangeProfile(playerName, preset.id)}
                        title={preset.name}
                        className={`p-1 border-2 flex items-center justify-center ${
                          playerPresetId === preset.id
                            ? 'bg-[#3A165C] border-[#FFD23F]'
                            : 'bg-[#150722] border-[#421A66] hover:border-[#F5EEDC]/60'
                        }`}
                      >
                        <img
                          src={portraits[idx]}
                          alt={preset.name}
                          className="w-6 h-7 object-contain pixel-art"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Colonna 2: Regole stanza (modificabili dall'Host, visibili ai Client) */}
              <div className="space-y-2">
                <div className="font-pixel text-[10px] text-[#FFD23F]">
                  {isHost ? 'IMPOSTAZIONI STANZA (HOST)' : 'REGOLE SCELTE DALL’HOST'}
                </div>

                <div className="bg-[#150722] border-2 border-[#421A66] px-2.5 py-2 space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="font-pixel text-[9px] text-[#2EF2FF]">POSTI TOTALI ARENA</span>
                    <span className="font-pixel text-xs text-[#FFD23F] tabular-nums">
                      {room.config.playerCount}
                    </span>
                  </div>
                  {isHost && (
                    <input
                      type="range"
                      min={Math.max(GAME_CONFIG.match.minPlayers, room.members.length)}
                      max={GAME_CONFIG.match.maxPlayers}
                      value={room.config.playerCount}
                      onChange={(e) => onUpdateConfig({ playerCount: Number(e.target.value) })}
                      className="w-full accent-[#FF5A1F] cursor-pointer"
                    />
                  )}
                </div>

                <div className="bg-[#150722] border-2 border-[#421A66] px-2.5 py-2 space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="font-pixel text-[9px] text-[#2EF2FF]">VITE INIZIALI</span>
                    <span className="font-pixel text-xs text-[#FF5A1F] tabular-nums">
                      {room.config.lives}
                    </span>
                  </div>
                  {isHost && (
                    <div className="grid grid-cols-5 gap-1.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => onUpdateConfig({ lives: n })}
                          className={`py-1 font-pixel text-[10px] border-2 ${
                            room.config.lives === n
                              ? 'bg-[#FF5A1F] border-[#F5EEDC] text-[#F5EEDC]'
                              : 'bg-[#1D0A2E] border-[#421A66] text-[#F5EEDC]/75'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-[#150722] border-2 border-[#421A66] px-2.5 py-2 space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="font-pixel text-[9px] text-[#2EF2FF]">LIVELLO BOT</span>
                    {!isHost && (
                      <span className="font-pixel text-[10px] text-[#F5EEDC] uppercase">
                        {difficulties.find((d) => d.value === room.config.botDifficulty)?.label}
                      </span>
                    )}
                  </div>
                  {isHost && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {difficulties.map((d) => (
                        <button
                          key={d.value}
                          type="button"
                          onClick={() => onUpdateConfig({ botDifficulty: d.value })}
                          className={`py-1 px-2 font-pixel text-[9px] border-2 ${
                            room.config.botDifficulty === d.value
                              ? 'bg-[#6B2CFF] border-[#F5EEDC] text-[#F5EEDC]'
                              : 'bg-[#1D0A2E] border-[#421A66] text-[#F5EEDC]/75'
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between bg-[#150722] border-2 border-[#421A66] px-2.5 py-2 cursor-pointer">
                    <span className="font-pixel text-[9px] text-[#F5EEDC]">CAOS</span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={room.config.chaosMode}
                      onChange={(e) => onUpdateConfig({ chaosMode: e.target.checked })}
                      className="w-4 h-4 accent-[#FF5A1F]"
                    />
                  </label>
                  <label className="flex items-center justify-between bg-[#150722] border-2 border-[#421A66] px-2.5 py-2 cursor-pointer">
                    <span className="font-pixel text-[9px] text-[#F5EEDC]">DIAVOLETTI</span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={room.config.devilsEnabled}
                      onChange={(e) => onUpdateConfig({ devilsEnabled: e.target.checked })}
                      className="w-4 h-4 accent-[#FF5A1F]"
                    />
                  </label>
                </div>
              </div>
            </div>

            {/* Azioni in basso */}
            <div className="pt-3 border-t-2 border-[#421A66] flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={onLeaveRoom}
                className="pixel-btn bg-[#2C1244] hover:bg-[#411B64] text-[#F5EEDC] font-pixel text-[10px] px-4 py-2.5 flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" /> ESCI DALLA STANZA
              </button>

              {isHost ? (
                <button
                  type="button"
                  data-testid="start-online-match-btn"
                  onClick={onStartMatch}
                  className="pixel-btn bg-[#FF5A1F] hover:bg-[#FF733F] text-[#F5EEDC] font-pixel text-xs sm:text-sm px-6 py-2.5 flex items-center gap-2"
                >
                  <Play className="w-4 h-4" /> AVVIA PARTITA ONLINE
                </button>
              ) : (
                <div className="flex items-center gap-3">
                  <span className="text-xs text-[#F5EEDC]/75 hidden sm:inline">
                    In attesa dell&apos;Host...
                  </span>
                  <button
                    type="button"
                    data-testid="toggle-ready-btn"
                    onClick={() => onToggleReady(!myMember?.isReady)}
                    className={`pixel-btn font-pixel text-xs px-5 py-2.5 ${
                      myMember?.isReady
                        ? 'bg-[#39FF88] text-[#14061F]'
                        : 'bg-[#6B2CFF] hover:bg-[#7F47FF] text-[#F5EEDC]'
                    }`}
                  >
                    {myMember?.isReady ? 'PRONTO!' : 'SEGNA PRONTO'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
