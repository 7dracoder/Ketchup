export const PULSE_ARENAS = {
  neon: { sky: '#141025', road: '#30214b', lights: ['#ff6651', '#71d8d6', '#efe4a7'] },
  glacier: { sky: '#071c2f', road: '#213e58', lights: ['#b3eaff', '#60f4dc', '#ded8ff'] },
  solar: { sky: '#261321', road: '#522f36', lights: ['#ff784a', '#ffcc6a', '#ffc6da'] },
} as const;

export type PulseArena = keyof typeof PULSE_ARENAS;
export const PULSE_OBJECTS = ['tile', 'crystal', 'ring'] as const;
export type PulseObject = typeof PULSE_OBJECTS[number];

export function pulsePalette(arena?: PulseArena) {
  return PULSE_ARENAS[arena ?? 'neon'];
}
