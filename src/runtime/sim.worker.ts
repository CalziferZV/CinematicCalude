/// <reference lib="webworker" />
/** Worker de simulación: el motor y la telemetría corren fuera del hilo de la UI. */
import { createSimHost } from './simHost';
import type { ControlCommand } from './protocol';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const host = createSimHost((msg, transfer) => ctx.postMessage(msg, transfer));
ctx.onmessage = (ev: MessageEvent<ControlCommand>) => host.handle(ev.data);
