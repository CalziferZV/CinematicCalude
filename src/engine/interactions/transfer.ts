import type { Agent } from '../types';
import { InteractionKind } from '../types';
import { dexp } from '../core/dmath';
import type { World } from '../world/state';
import { addMatter, bundleValue } from '../agents/body';
import { reinforce, touch } from '../agents/memory';
import { witnessesOf } from './witness';

const witnesses: Agent[] = [];

/**
 * TRANSFER: el donante cede una fracción del nutriente que le sobra.
 * El receptor valora el regalo según su necesidad (energía potencial ganada)
 * y su confianza en el donante sube. Los testigos registran la generosidad
 * (reciprocidad indirecta).
 */
export function resolveTransfer(world: World, giver: Agent, receiver: Agent): boolean {
  if (!giver.alive || !receiver.alive) return false;
  const cfg = world.config;
  const dx = receiver.x - giver.x;
  const dy = receiver.y - giver.y;
  const reach = cfg.perception.interactionRadius * 1.25;
  if (dx * dx + dy * dy > reach * reach) return false;
  const kind = giver.matter[0] >= giver.matter[1] ? 0 : 1;
  const amount = cfg.transfer.fraction * giver.matter[kind];
  if (amount < cfg.transfer.minAmount) return false;

  const before = bundleValue(receiver.matter[0], receiver.matter[1], cfg);
  giver.matter[kind] -= amount;
  const kept = addMatter(receiver, kind === 0 ? amount : 0, kind === 1 ? amount : 0, world.grid, cfg);
  const after = bundleValue(receiver.matter[0], receiver.matter[1], cfg);
  const value = after - before;
  const vn = 1 - dexp(-value / 4);

  const tick = world.tick;
  const mem = cfg.memory;
  const er = touch(receiver, giver.id, tick, giver.strength);
  reinforce(er, vn, mem.trustRate);
  er.netFlow += kept;
  const eg = touch(giver, receiver.id, tick, receiver.strength);
  eg.netFlow -= amount;

  witnessesOf(world, receiver.x, receiver.y, [giver, receiver], witnesses);
  for (let k = 0; k < witnesses.length; k++) {
    const w = witnesses[k];
    const e = touch(w, giver.id, tick, giver.strength);
    reinforce(e, vn * mem.witnessWeight * 0.5, mem.trustRate);
  }

  giver.stats.given += amount;
  receiver.stats.received += kept;
  world.counters.transfers++;
  world.counters.transferVolume += amount;
  world.log.push({
    kind: InteractionKind.TRANSFER,
    a: giver.id,
    b: receiver.id,
    x: giver.x,
    y: giver.y,
    bx: receiver.x,
    by: receiver.y,
    amount,
    helpersA: 0,
    helpersB: 0,
    helperIds: [],
  });
  return true;
}
