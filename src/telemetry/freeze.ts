/**
 * Congela recursivamente un objeto. Los snapshots que salen hacia el
 * observador se congelan: cualquier intento de modificarlos lanza un error
 * en modo estricto (y de todos modos son copias, nunca el estado del motor).
 */
export function deepFreeze<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object' || Object.isFrozen(obj)) return obj;
  for (const key of Object.getOwnPropertyNames(obj)) {
    const value = (obj as Record<string, unknown>)[key];
    if (value !== null && typeof value === 'object') deepFreeze(value);
  }
  return Object.freeze(obj);
}
