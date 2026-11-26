import { GAME_CONFIG } from '../config/gameConfig.ts';
import type { ChaosPowerupType, PlayerState, TimingQuality } from './types.ts';

/**
 * Calcola tra quanti scambi la palla si illuminerà in Modalità Caos (4-6 scambi, GDD §5).
 */
export function rollNextChaosGlowThreshold(rng: () => number = Math.random): number {
  const { minRalliesPerGlow, maxRalliesPerGlow } = GAME_CONFIG.chaos;
  return minRalliesPerGlow + Math.floor(rng() * (maxRalliesPerGlow - minRalliesPerGlow + 1));
}

/**
 * Verifica se il colpo raccoglie il potenziamento Caos (solo Buono o Perfetto su palla illuminata, GDD §5).
 */
export function canCollectChaosPowerup(
  isBallGlowing: boolean,
  quality: TimingQuality
): boolean {
  if (!isBallGlowing) return false;
  return quality === 'GOOD' || quality === 'PERFECT';
}

/**
 * Seleziona un potenziamento casuale valido rispettando i vincoli del GDD §5:
 * - Scudo: max 1 per giocatore (se il giocatore ha già lo scudo, non viene pescato se ci sono alternative)
 * - Palla doppia: solo con 3 o più giocatori vivi e nessuna seconda palla già attiva
 * - Palla infuocata: sempre valida (3 colpi)
 */
export function pickChaosPowerup(params: {
  collector: PlayerState;
  aliveCount: number;
  doubleBallActive: boolean;
  rng?: () => number;
}): ChaosPowerupType {
  const rng = params.rng ?? Math.random;
  const pool: ChaosPowerupType[] = ['fireball'];

  if (!params.collector.hasShield) {
    pool.push('shield');
  }
  if (
    params.aliveCount >= GAME_CONFIG.chaos.doubleBallMinAlive &&
    !params.doubleBallActive
  ) {
    pool.push('double_ball');
  }

  return pool[Math.floor(rng() * pool.length)];
}

export function getChaosPowerupLabel(type: ChaosPowerupType): {
  title: string;
  desc: string;
  color: string;
} {
  switch (type) {
    case 'shield':
      return {
        title: 'SCUDO!',
        desc: 'ANNULLA LA PROSSIMA VITA PERSA',
        color: '#2EF2FF',
      };
    case 'double_ball':
      return {
        title: 'PALLA DOPPIA!',
        desc: 'SECONDA PALLA PER 8 SECONDI',
        color: '#FFD23F',
      };
    case 'fireball':
      return {
        title: 'PALLA INFUOCATA!',
        desc: '3 COLPI +30% VELOCITÀ',
        color: '#FF5A1F',
      };
  }
}
