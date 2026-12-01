import type { WorldConfig } from '../types';
import type { DeepPartial } from './defaults';

/**
 * Entornos predefinidos. Solo cambian la física (ecología, contienda,
 * demografía): ningún preset introduce reglas sociales. Sirven para
 * preguntar qué formas emergen en qué circunstancias.
 */
export interface EnvironmentPreset {
  id: string;
  name: string;
  description: string;
  patch: DeepPartial<WorldConfig>;
}

export const PRESETS: readonly EnvironmentPreset[] = [
  {
    id: 'templado',
    name: 'Templado',
    description: 'Estaciones moderadas, contienda costosa. El punto de partida de referencia.',
    patch: {},
  },
  {
    id: 'hostil',
    name: 'Hostil',
    description: 'Robar sale barato y el botín es grande: presión depredadora alta.',
    patch: { contest: { injuryEnergyCost: 8, strikeCost: 0.6, lootFraction: 0.7, deadweightLoss: 0.2 } },
  },
  {
    id: 'escasez',
    name: 'Escasez',
    description: 'Tierra menos fértil e inviernos duros: hambre estacional.',
    patch: { ecology: { regenBase: 0.019, seasonAmplitude: 0.7, barrenThreshold: 0.42 } },
  },
  {
    id: 'abundancia',
    name: 'Abundancia',
    description: 'Tierra fértil y estaciones suaves: excedente fácil.',
    patch: { ecology: { regenBase: 0.034, seasonAmplitude: 0.3, barrenThreshold: 0.3 } },
  },
  {
    id: 'volatil',
    name: 'Volátil',
    description: 'Sequías frecuentes e intensas que golpean regiones enteras.',
    patch: { ecology: { shockRate: 0.003, shockRadius: 70, shockSeverity: 0.95, shockDuration: 500 } },
  },
  {
    id: 'excedente',
    name: 'Excedente',
    description: 'Se puede almacenar mucho y la comida dura más; los recursos acumulados dan fuerza.',
    patch: {
      body: { carryCapacity: 110, spoilLinear: 0.0003, spoilQuadratic: 0.000008, wealthStrength: 0.6 },
      reproduction: { matterThreshold: 55 },
      contest: { lootFraction: 0.6 },
    },
  },
  {
    id: 'valles',
    name: 'Valles cercados',
    description: 'Islas fértiles rodeadas de desierto: huir es difícil (circunscripción).',
    patch: { ecology: { barrenThreshold: 0.5, noiseScale: 140, regenBase: 0.032 } },
  },
];

export function presetById(id: string): EnvironmentPreset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}
