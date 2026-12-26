import type { Stance } from './types.ts';

export const FIGHTER_IDS = ['ortega', 'volkov', 'reed', 'tanaka', 'moretti', 'okafor', 'byrne', 'cutler'] as const;
export type FighterId = (typeof FIGHTER_IDS)[number];

export interface FighterDef {
  id: FighterId;
  name: string;
  /** Surname as shown on the HUD. */
  short: string;
  stance: Stance;
  /** Standing height in metres; sets the camera's eye line and the model's scale. */
  height: number;
  /** Trunk and trim colours, used by the HUD and the select screen. */
  colors: { main: string; trim: string };
}

export const ROSTER: Record<FighterId, FighterDef> = {
  ortega: { id: 'ortega', name: 'Rafael Ortega', short: 'Ortega', stance: 'orthodox', height: 1.7, colors: { main: '#0f7a43', trim: '#f4f1e8' } },
  volkov: { id: 'volkov', name: 'Dmitri Volkov', short: 'Volkov', stance: 'orthodox', height: 1.98, colors: { main: '#15151a', trim: '#b3161f' } },
  reed: { id: 'reed', name: 'Marcus Reed', short: 'Reed', stance: 'orthodox', height: 1.8, colors: { main: '#111114', trim: '#d9a93a' } },
  tanaka: { id: 'tanaka', name: 'Kenji Tanaka', short: 'Tanaka', stance: 'orthodox', height: 1.64, colors: { main: '#f2f3f5', trim: '#1f5fd0' } },
  moretti: { id: 'moretti', name: 'Sal Moretti', short: 'Moretti', stance: 'orthodox', height: 1.83, colors: { main: '#6b1426', trim: '#e9dcc0' } },
  okafor: { id: 'okafor', name: 'Amara Okafor', short: 'Okafor', stance: 'orthodox', height: 1.81, colors: { main: '#5b2a9d', trim: '#ff8a1f' } },
  byrne: { id: 'byrne', name: 'Connor Byrne', short: 'Byrne', stance: 'southpaw', height: 1.77, colors: { main: '#0b8f55', trim: '#f7f7f2' } },
  cutler: { id: 'cutler', name: 'Walt Cutler', short: 'Cutler', stance: 'orthodox', height: 1.76, colors: { main: '#8b8d91', trim: '#3a3c40' } },
};
