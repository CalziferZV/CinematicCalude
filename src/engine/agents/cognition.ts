import type { Agent, WorldConfig } from '../types';
import { SLOT_COUNT, SLOT_HEAD } from '../types';
import { dexp, dlog } from '../core/dmath';
import type { Rng } from '../core/rng';
import { FEATURE_COUNT, STATE_FEATURES } from './features';
import { CAND_STRIDE, type DecisionScratch } from './perception';

/**
 * Cognición sin lenguaje: actor-crítico lineal con trazas de elegibilidad
 * y dos cabezas de decisión (física y social) elegidas a la vez.
 *
 *   U(c)   = w_slot(c) · phi(c) / T  -  ln n_slot(c)
 *   pi_h(c) = softmax_h(U)                     (con suelo de exploración eps)
 *   delta  = r + gamma V(x') - V(x),  V(x) = v · x
 *   e     <- gamma lambda e + grad log pi_0(c0) + grad log pi_1(c1)
 *   w     <- w + alpha_w delta e ;  v <- v + alpha_v delta x
 *
 * El término -ln n_slot hace que, con pesos nulos, cada TIPO de acción sea
 * igual de probable sin importar cuántos vecinos haya: el estado cero no
 * favorece lo social sobre lo solitario.
 */

const LOG_N = new Float64Array(256);
for (let n = 1; n < 256; n++) LOG_N[n] = dlog(n);

/** Valor del estado según el crítico. */
export function criticValue(agent: Agent, state: Float64Array): number {
  let v = 0;
  const w = agent.critic;
  for (let k = 0; k < STATE_FEATURES; k++) v += w[k] * state[k];
  return v;
}

/**
 * Aplica el aprendizaje del tick anterior con la recompensa ya observada.
 * Devuelve V(x_t).
 */
export function learn(agent: Agent, state: Float64Array, cfg: WorldConfig): number {
  const c = cfg.cognition;
  const value = criticValue(agent, state);
  if (!agent.hasPrev) return value;
  const I = c.decisionInterval;
  const gammaI = I === 1 ? c.discount : I === 2 ? c.discount * c.discount : dexp(I * dlog(c.discount));
  let delta = agent.pendingReward + gammaI * value - agent.prevValue;
  if (delta > c.deltaClip) delta = c.deltaClip;
  else if (delta < -c.deltaClip) delta = -c.deltaClip;
  const aw = c.actorRate * delta;
  const policy = agent.policy;
  const trace = agent.trace;
  const clip = c.weightClip;
  for (let k = 0; k < policy.length; k++) {
    const w = policy[k] + aw * trace[k];
    policy[k] = w > clip ? clip : w < -clip ? -clip : w;
  }
  const av = c.criticRate * delta;
  const critic = agent.critic;
  const prev = agent.prevState;
  for (let k = 0; k < STATE_FEATURES; k++) critic[k] += av * prev[k];
  return value;
}

function sampleHead(s: DecisionScratch, head: number, eps: number, rng: Rng): number {
  const n = s.count;
  if (rng.float() < eps) {
    // ranura uniforme entre las disponibles de esta cabeza, objetivo uniforme
    let available = 0;
    for (let k = 0; k < SLOT_COUNT; k++) if (SLOT_HEAD[k] === head && s.slotN[k] > 0) available++;
    let pick = rng.int(available);
    let slot = -1;
    for (let k = 0; k < SLOT_COUNT; k++) {
      if (SLOT_HEAD[k] !== head || s.slotN[k] === 0) continue;
      if (pick === 0) {
        slot = k;
        break;
      }
      pick--;
    }
    let which = rng.int(s.slotN[slot]);
    for (let i = 0; i < n; i++) {
      if (s.slot[i] !== slot) continue;
      if (which === 0) return i;
      which--;
    }
  }
  let r = rng.float();
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (SLOT_HEAD[s.slot[i]] !== head) continue;
    last = i;
    r -= s.prob[i];
    if (r <= 0) return i;
  }
  return last;
}

/**
 * Elige un candidato por cabeza, actualiza las trazas con el gradiente de
 * log pi y registra la probabilidad agregada por ranura.
 * Deja los índices elegidos en s.chosenPhysical y s.chosenSocial.
 *
 * Optimización exacta: phi(c) = [estado (común a todos) | rasgos propios de c].
 * La parte de estado del producto escalar se calcula una vez por ranura.
 */
const stateDot = new Float64Array(SLOT_COUNT);
const slotProbSum = new Float64Array(SLOT_COUNT);

export function choose(agent: Agent, s: DecisionScratch, cfg: WorldConfig, rng: Rng): void {
  const c = cfg.cognition;
  const n = s.count;
  const invT = 1 / c.temperature;
  const policy = agent.policy;
  const feats = s.feats;
  const state = s.state;
  const SF = STATE_FEATURES;
  const FC = FEATURE_COUNT;
  const CS = CAND_STRIDE;

  for (let slot = 0; slot < SLOT_COUNT; slot++) {
    if (s.slotN[slot] === 0) continue;
    const wb = slot * FC;
    let dot = 0;
    for (let k = 0; k < SF; k++) dot += policy[wb + k] * state[k];
    stateDot[slot] = dot;
  }
  let max0 = -Infinity;
  let max1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const slot = s.slot[i];
    const wb = slot * FC + SF;
    const fb = i * CS;
    let dot = stateDot[slot];
    for (let k = 0; k < CS; k++) dot += policy[wb + k] * feats[fb + k];
    const u = dot * invT - LOG_N[s.slotN[slot]];
    s.util[i] = u;
    if (SLOT_HEAD[slot] === 0) {
      if (u > max0) max0 = u;
    } else if (u > max1) max1 = u;
  }
  let sum0 = 0;
  let sum1 = 0;
  for (let i = 0; i < n; i++) {
    const head = SLOT_HEAD[s.slot[i]];
    const p = dexp(s.util[i] - (head === 0 ? max0 : max1));
    s.prob[i] = p;
    if (head === 0) sum0 += p;
    else sum1 += p;
  }
  const probs = agent.slotProbs;
  probs.fill(0);
  for (let i = 0; i < n; i++) {
    const slot = s.slot[i];
    s.prob[i] /= SLOT_HEAD[slot] === 0 ? sum0 : sum1;
    probs[slot] += s.prob[i];
  }

  const eps = c.minExploration;
  const c0 = sampleHead(s, 0, eps, rng);
  const c1 = sampleHead(s, 1, eps, rng);
  s.chosenPhysical = c0;
  s.chosenSocial = c1;

  // Trazas: e <- (gamma*lambda)^I e + grad log pi_0(c0) + grad log pi_1(c1)
  const trace = agent.trace;
  const I = c.decisionInterval;
  const base = c.discount * c.traceDecay;
  const decay = I === 1 ? base : I === 2 ? base * base : dexp(I * dlog(base));
  for (let k = 0; k < trace.length; k++) trace[k] *= decay;
  // parte de estado: -sum_{c en ranura} pi(c) * estado
  for (let slot = 0; slot < SLOT_COUNT; slot++) slotProbSum[slot] = 0;
  for (let i = 0; i < n; i++) slotProbSum[s.slot[i]] += s.prob[i];
  for (let slot = 0; slot < SLOT_COUNT; slot++) {
    const ps = slotProbSum[slot] * invT;
    if (ps === 0) continue;
    const wb = slot * FC;
    for (let k = 0; k < SF; k++) trace[wb + k] -= ps * state[k];
  }
  // parte propia de cada candidato
  for (let i = 0; i < n; i++) {
    const p = s.prob[i] * invT;
    if (p === 0) continue;
    const wb = s.slot[i] * FC + SF;
    const fb = i * CS;
    for (let k = 0; k < CS; k++) trace[wb + k] -= p * feats[fb + k];
  }
  // + gradiente de lo elegido
  for (let h = 0; h < 2; h++) {
    const chosen = h === 0 ? c0 : c1;
    const slot = s.slot[chosen];
    const wb = slot * FC;
    for (let k = 0; k < SF; k++) trace[wb + k] += state[k] * invT;
    const fb = chosen * CS;
    for (let k = 0; k < CS; k++) trace[wb + SF + k] += feats[fb + k] * invT;
  }
}
