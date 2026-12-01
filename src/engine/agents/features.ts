/**
 * Índices de los rasgos de percepción (features).
 * El motor solo entrega percepciones: el valor de cada una para cada acción
 * es un peso aprendido que empieza en ~0.
 */

// Rasgos de estado propio (también los usa el crítico)
export const F_BIAS = 0;
export const F_ENERGY = 1;
export const F_CARRIED = 2;
export const F_LOCAL_STOCK = 3;
export const F_BEST_GAIN = 4;
export const F_GROWTH = 5;
export const F_CROWDING = 6;
export const F_INJURY = 7;
export const F_IMBALANCE = 8;
// Estado social percibido (permite al crítico valorar beneficios diferidos)
export const F_TRUSTED_NEAR = 9; // confianza propia en los vecinos presentes
export const F_ESTEEM_NEAR = 10; // confianza que los vecinos presentes muestran hacia uno
export const F_THREAT_NEAR = 11; // mayor miedo efectivo entre los vecinos
export const F_BONDED = 12; // sigo a alguien
export const F_FOLLOWERS = 13; // cuántos me siguen
export const STATE_FEATURES = 14;

// Rasgos relativos a otro agente
export const F_TRUST = 14;
export const F_FEAR = 15;
export const F_REL_STRENGTH = 16;
export const F_WIN_ODDS = 17;
export const F_OTHER_WEALTH = 18;
export const F_SIMILARITY = 19;
export const F_OTHER_ENERGY = 20;
export const F_COMPLEMENT = 21;
export const F_I_FOLLOW = 22;
export const F_FOLLOWS_ME = 23;
export const F_OTHER_FOLLOWERS = 24; // popularidad visible del otro

// Predicción del cambio inmediato de bienestar físico de la acción
export const F_PREDICTED = 25;

export const FEATURE_COUNT = 26;

export const FEATURE_NAMES = [
  'sesgo',
  'energía propia',
  'materia cargada',
  'stock local',
  'ganancia de moverse',
  'crecimiento local',
  'aglomeración',
  'lesión',
  'desequilibrio de dieta',
  'confianza en vecinos',
  'estima recibida',
  'amenaza cercana',
  'sigo a alguien',
  'seguidores',
  'confianza',
  'miedo efectivo',
  'fuerza relativa',
  'prob. de ganar',
  'riqueza del otro',
  'similitud de señal',
  'energía del otro',
  'complementariedad',
  'yo le sigo',
  'me sigue',
  'seguidores del otro',
  'predicción inmediata',
] as const;
