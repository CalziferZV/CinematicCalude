/**
 * Análisis estructural de dos grafos:
 *  - grafo de vínculos (seguidor -> seguido): cada agente sigue como mucho a uno,
 *    así que es un grafo funcional (árboles que desembocan en raíces o ciclos);
 *  - grafo de confianza (no dirigido, ponderado) para detectar comunidades.
 */

export interface BondAnalysis {
  followers: Map<number, number[]>;
  inCycle: Set<number>;
  subtree: Map<number, number>;
  depth: Map<number, number>; // niveles jerárquicos (solo nodos que ramifican)
  bonds: number;
  mutualPairs: number;
  maxDepth: number;
  degreeCentralization: number;
  flowHierarchy: number;
}

/**
 * @param ids      agentes vivos
 * @param targetOf a quién sigue cada agente (solo vínculos activos hacia vivos)
 */
export function analyzeBonds(ids: readonly number[], targetOf: ReadonlyMap<number, number>): BondAnalysis {
  const followers = new Map<number, number[]>();
  let bonds = 0;
  let mutualPairs = 0;
  for (const [f, l] of targetOf) {
    bonds++;
    let arr = followers.get(l);
    if (!arr) {
      arr = [];
      followers.set(l, arr);
    }
    arr.push(f);
    if (targetOf.get(l) === f && f < l) mutualPairs++;
  }

  // Ciclos en el grafo funcional (colores: 0 sin visitar, 1 en camino, 2 cerrado)
  const color = new Map<number, number>();
  const inCycle = new Set<number>();
  for (const start of ids) {
    if (color.get(start)) continue;
    const path: number[] = [];
    let v: number | undefined = start;
    while (v !== undefined && !color.get(v)) {
      color.set(v, 1);
      path.push(v);
      v = targetOf.get(v);
    }
    if (v !== undefined && color.get(v) === 1) {
      // v está en el camino actual: ciclo desde v
      for (let k = path.indexOf(v); k < path.length; k++) inCycle.add(path[k]);
    }
    for (const p of path) color.set(p, 2);
  }
  let cycleEdges = 0;
  for (const [f, l] of targetOf) if (inCycle.has(f) && inCycle.has(l)) cycleEdges++;

  // Tamaño de subárbol y profundidad (postorden iterativo sobre el grafo inverso)
  const subtree = new Map<number, number>();
  const depth = new Map<number, number>();
  const childrenOf = (v: number): number[] => {
    const fs = followers.get(v);
    if (!fs) return [];
    if (!inCycle.has(v)) return fs;
    return fs.filter((f) => !inCycle.has(f));
  };
  for (const root of ids) {
    if (subtree.has(root)) continue;
    const stack: Array<{ v: number; i: number }> = [{ v: root, i: 0 }];
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      const kids = childrenOf(top.v);
      if (top.i < kids.length) {
        const child = kids[top.i++];
        if (!subtree.has(child)) stack.push({ v: child, i: 0 });
        continue;
      }
      // Profundidad jerárquica: solo cuenta un nivel si el nodo ramifica
      // (>= 2 seguidores directos). Una cadena A->B->C no es una jerarquía.
      let size = 0;
      let d = 0;
      for (const c of kids) {
        size += 1 + (subtree.get(c) ?? 0);
        const dc = depth.get(c) ?? 0;
        if (dc > d) d = dc;
      }
      if (kids.length >= 2) d += 1;
      subtree.set(top.v, size);
      depth.set(top.v, d);
      stack.pop();
    }
  }
  let maxDepth = 0;
  for (const d of depth.values()) if (d > maxDepth) maxDepth = d;

  // Centralización de grado de Freeman (grado de entrada)
  const n = ids.length;
  let dmax = 0;
  for (const fs of followers.values()) if (fs.length > dmax) dmax = fs.length;
  let degreeCentralization = 0;
  if (n > 2 && dmax > 0) {
    let sum = 0;
    for (const id of ids) sum += dmax - (followers.get(id)?.length ?? 0);
    degreeCentralization = sum / ((n - 1) * (n - 1));
  }
  const flowHierarchy = bonds > 0 ? 1 - cycleEdges / bonds : 0;
  return { followers, inCycle, subtree, depth, bonds, mutualPairs, maxDepth, degreeCentralization, flowHierarchy };
}

export interface WeightedEdge {
  a: number; // índice
  b: number; // índice
  w: number;
}

export interface Communities {
  labels: Int32Array; // etiqueta por índice
  modularity: number;
}

/**
 * Propagación de etiquetas determinista (orden fijo, desempate por la
 * etiqueta menor) y modularidad de Newman de la partición resultante.
 */
export function detectCommunities(n: number, edges: readonly WeightedEdge[], iterations = 8): Communities {
  const adjStart = new Int32Array(n + 1);
  for (const e of edges) {
    adjStart[e.a + 1]++;
    adjStart[e.b + 1]++;
  }
  for (let i = 0; i < n; i++) adjStart[i + 1] += adjStart[i];
  const fill = adjStart.slice(0, n);
  const adjNode = new Int32Array(edges.length * 2);
  const adjW = new Float64Array(edges.length * 2);
  for (const e of edges) {
    adjNode[fill[e.a]] = e.b;
    adjW[fill[e.a]++] = e.w;
    adjNode[fill[e.b]] = e.a;
    adjW[fill[e.b]++] = e.w;
  }
  const labels = new Int32Array(n);
  for (let i = 0; i < n; i++) labels[i] = i;
  const score = new Map<number, number>();
  for (let it = 0; it < iterations; it++) {
    let changed = false;
    for (let u = 0; u < n; u++) {
      const s = adjStart[u];
      const e = adjStart[u + 1];
      if (s === e) continue;
      score.clear();
      for (let k = s; k < e; k++) {
        const l = labels[adjNode[k]];
        score.set(l, (score.get(l) ?? 0) + adjW[k]);
      }
      let best = labels[u];
      let bestW = score.get(best) ?? 0;
      for (const [l, w] of score) {
        if (w > bestW + 1e-12 || (Math.abs(w - bestW) <= 1e-12 && l < best)) {
          best = l;
          bestW = w;
        }
      }
      if (best !== labels[u]) {
        labels[u] = best;
        changed = true;
      }
    }
    if (!changed) break;
  }
  // Modularidad
  let m = 0;
  for (const e of edges) m += e.w;
  let modularity = 0;
  if (m > 0) {
    const internal = new Map<number, number>();
    const degree = new Map<number, number>();
    for (const e of edges) {
      const la = labels[e.a];
      const lb = labels[e.b];
      degree.set(la, (degree.get(la) ?? 0) + e.w);
      degree.set(lb, (degree.get(lb) ?? 0) + e.w);
      if (la === lb) internal.set(la, (internal.get(la) ?? 0) + e.w);
    }
    for (const [l, d] of degree) {
      const lc = internal.get(l) ?? 0;
      modularity += lc / m - (d / (2 * m)) * (d / (2 * m));
    }
  }
  return { labels, modularity };
}
