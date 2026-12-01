# POLIS-0

**Un simulador sociopolítico emergente en tiempo real.** Agentes muy simples
(puntos en un mundo 2D) parten de un **estado cero absoluto**: sin ideologías,
leyes, roles ni jerarquías programadas. Solo existen las mecánicas mínimas para
sobrevivir e interactuar. Tú observas cómo se organizan, si es que lo hacen.

A tu lado observa **el Cronista**, una IA erudita en historia y filosofía
política. Lee la telemetría y conversa contigo, pero **no tiene ningún acceso
a la simulación**: no puede tocar una sola variable.

Se juega como un juego: eliges un mundo, miras, tocas a sus habitantes para
conocerlos, desbloqueas logros y preguntas al Cronista. Lo técnico queda
aparte, en el Laboratorio.

![POLIS-0 en marcha: el mapa con sus habitantes y territorios, una ficha de personaje, la sociedad y el Cronista](docs/polis0-mapa.jpg)


---

## Arranque rápido

```bash
npm install
npm run dev          # app en http://localhost:5173 + servidor del Cronista en :8787
```

Para que el Cronista piense (y no solo resuma datos), copia `.env.example` a
`.env` y configura **un** proveedor:

| Proveedor | Variables |
|---|---|
| Anthropic (por defecto si hay clave) | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` (por defecto `claude-opus-5-5`) |
| Google Gemini | `GEMINI_API_KEY`, `GEMINI_MODEL` |
| Ollama local | `OBSERVER_PROVIDER=ollama`, `OLLAMA_URL`, `OLLAMA_MODEL` |

Sin clave, el Cronista funciona en **modo sin IA**: muestra los datos que
leería, pero no los interpreta.

Producción: `npm run build && npm start` sirve la app y el proxy en `:8787`.

### Versión web (sin instalar nada)

`npm run build:web` genera en `dist-web/` una versión autocontenida: rutas relativas, el multiverso de referencia incluido y ningún servidor necesario. Está pensada para publicarse como página, por ejemplo en claude.ai:

- **El Cronista** usa la cuenta de Claude de quien ve la página, mediante la capacidad `sample` de la plataforma. No hacen falta claves y tampoco recibe herramientas. La primera pregunta pide permiso.
- **Si el entorno no permite Web Workers**, la simulación corre en el hilo principal con el mismo protocolo y el mismo resultado.
- **Fuera de claude.ai y sin servidor**, el Cronista queda en modo sin IA en el propio navegador.

El Cronista elige su vía en este orden: Claude de la plataforma, después el servidor local con clave de API y, por último, el modo sin IA.

## Cómo se juega

POLIS-0 se juega como un juego de observación: no controlas a nadie, miras cómo una civilización se inventa a sí misma.

![Menú principal: siete mundos con su ilustración y el código del mundo](docs/polis0-menu.jpg)

- **Elige un mundo y un código.** El mismo código da siempre el mismo mundo. Los mundos solo cambian la física, nunca introducen reglas sociales:
  - *Templado* (equilibrado)
  - *Hostil* (robar sale barato)
  - *Escasez*
  - *Abundancia*
  - *Volátil* (sequías)
  - *Excedente* (se puede acumular)
  - *Valles cercados*
- **Mira el mapa.**
  - Terreno: dorado = trigo, verde = bosque, oscuro = tierra baldía; en invierno se cubre de escarcha.
  - Habitantes: cada punto es alguien con nombre, y su color es una marca que hereda o copia.
  - Líderes: anillos dorados para quien tiene seguidores, banderas para quien tiene cinco o más.
  - Territorios: zonas de color para los grupos que se conocen.
  - Destellos: rojo = robo, verde = regalo, anillo blanco = varios defendiendo a uno.
  - Desde el botón de capas puedes ocultar cada una de estas cosas.
- **Controla el tiempo:** pausa con la barra espaciadora y cambia la velocidad (1×, 4×, 16× y 64×) con las teclas 1 a 4.
- **Sigue a la sociedad:**
  - la era actual (*El despertar*, *Era de los saqueos*, *Era de los líderes*, *Era del miedo*…);
  - siete indicadores con nombre: Paz, Igualdad, Confianza, Unión, Lealtad, Solidaridad y Abundancia.
- **Conoce a sus habitantes.** Toca a cualquiera para abrir su ficha y, si quieres, que la cámara le siga. La ficha muestra:
  - su carácter, deducido de lo que ha aprendido a hacer;
  - su energía, su comida y sus heridas;
  - a quién sigue y quién le sigue;
  - su familia, amistades, rencores y miedos.
- **Noticias y logros.**
  - Los hitos llegan como avisos legibles («Sutatar ya tiene 5 seguidores»); tócalos para ir al lugar.
  - Hay 16 logros por desbloquear: primer regalo, nace un líder, el relevo, pirámide, desbandada, corazones generosos…
  - Si se extingue la vida, el mundo queda en silencio y puedes preguntar qué pasó.
- **Habla con el Cronista**, un búho que observa contigo:
  - atajos de pregunta;
  - narración automática de los hitos («Comenta solo»);
  - «Preguntar al Cronista por…» desde cualquier ficha. Solo recibe lo que tú ves en ella.

![Los 16 logros, con la fecha de juego en que se consiguió cada uno](docs/polis0-logros.jpg)

**El Laboratorio** es opcional y guarda todo lo técnico, sin traducir:

- las gráficas y métricas exactas (Gini, depredación y cooperación, vinculación, consentimiento frente a coerción, persistencia de los vínculos, evolución del altruismo…);
- la crónica completa de hitos, con sus nombres técnicos y sus métricas;
- la mente del habitante elegido: propensiones aprendidas, cuerpo y memoria de confianza y miedo;
- el **Multiverso**, para comparar muchos universos ejecutados sin interfaz y pedir al Cronista que los compare. Un solo universo no puede decir qué organización es «mejor»; muchos, en entornos distintos, empiezan a hacerlo.

![El Laboratorio con las gráficas y los nodos con más seguidores](docs/polis0-laboratorio.jpg)

Nombres, carácter, eras, logros e indicadores son solo presentación. Viven en
`src/ui/game/` y traducen la telemetría; el motor no sabe nada de ellos, y el
test de léxico mantiene el vocabulario político fuera del motor.

## Principios de diseño

1. **El motor da percepciones, no preferencias.** Los agentes perciben su entorno; lo que valoran se aprende desde pesos ≈ 0.
2. **Vocabulario prohibido en el motor.** Un test (`tests/lexicon.test.ts`) recorre `src/engine/` buscando palabras como rey, ley, impuesto, voto, líder, gobierno o tributo, en español y en inglés. Si aparece una, falla.
3. **Tres vocabularios, tres capas:**
   - física y cognición en `engine/`;
   - estructura y grafos en `telemetry/`;
   - historia y filosofía en el Cronista.
4. **Supuestos declarados.** Toda decisión del creador está en [`docs/ASSUMPTIONS.md`](docs/ASSUMPTIONS.md), con el sesgo que puede introducir.

## Aislamiento del observador (seis capas)

| Capa | Garantía |
|---|---|
| Tipos | El observador solo recibe `DeepReadonly<TelemetrySnapshot>` |
| Módulos | `tests/architecture.test.ts` impide que `observer/` importe el motor, el worker o la UI, y que `engine/` importe nada externo |
| Ejecución | El motor corre en un Web Worker; los snapshots cruzan por copia estructurada y se congelan (`deepFreeze`) |
| Red | El proxy no tiene ninguna ruta hacia la simulación y el modelo se llama **sin herramientas** (también en la versión web, donde se usa la capacidad `sample` de claude.ai sin pasarle ninguna) |
| Léxico | Ningún concepto político en `engine/` |
| Prueba | `tests/non-interference.test.ts`: el mismo universo, con y sin toda la cadena de observación, acaba **idéntico bit a bit** |

## Arquitectura

```
┌──────────────────────── NAVEGADOR ───────────────────────────┐
│  Web Worker: engine/ ──(vista de solo lectura)──► telemetry/ │
│        │ frames (Float32Array)          │ snapshots (copia)  │
│        ▼                                 ▼                    │
│  ui/render (Canvas)            bridge → deepFreeze → observer/│
│        ▲ órdenes del USUARIO              │ texto             │
└────────┴──────────────────────────────────┼──────────────────┘
                                            ▼
                         server/ (proxy Node): Anthropic · Gemini · Ollama
```

```
src/
  engine/      motor puro y determinista (PCG32, matemática determinista, ecología,
               cuerpo, memoria, cognición, interacciones, reproducción, cultura)
  telemetry/   métricas (Gini, grafos de vínculos y confianza, comunidades), hitos, series
  runtime/     worker de simulación, protocolo y bridge
  observer/    crónica, constructor de contexto, prompt de sistema y cliente SSE
  ui/          React + Tailwind + Canvas: game/ (la interfaz de juego), components/
               (el Laboratorio técnico), render/ (mapa en Canvas) y hooks/
server/        proxy del Cronista (Node sin dependencias): adaptadores y validación
scripts/       dev, ejecución sin interfaz, calibración y multiverso
tests/         determinismo, no interferencia, léxico, arquitectura, conservación…
docs/          MODEL.md (ecuaciones) y ASSUMPTIONS.md (libro de supuestos)
```

## El modelo, en una página

- **Mundo:** dos nutrientes complementarios (una dieta equilibrada rinde unas 3 veces más), crecimiento logístico, estaciones por latitud, sequías y degradación por sobreexplotación.
- **Cuerpo:** energía, fuerza, lesiones y envejecimiento. La comida se pudre con coste convexo.
- **Acciones:** en cada decisión se elige una física (recolectar, descansar, ir a la mejor celda, explorar, acercarse, alejarse) y una social (nada, transferir, tomar por la fuerza, vincularse, imitar la señal de otro).
- **Contienda:** función de Tullock. Quien confía en la víctima tiende a defenderla por reflejo y quien confía en el agresor tiende a apoyarle. Robar destruye parte del botín.
- **Vínculo:** el seguidor cede una fracción de lo que recolecta mientras está cerca del seguido (quedarse cerca es otra decisión). El seguido **no queda obligado a nada**.
- **Memoria:**
  - confianza: regalos, ayudas, flujos, familiaridad y reputación;
  - miedo: daño sufrido o visto, modulado por la fuerza actual;
  - error de predicción cuando no llega la ayuda esperada.
- **Aprendizaje:**
  - actor-crítico individual con dos cabezas de decisión;
  - imitación de quien prospera;
  - herencia cultural, genética y social;
  - un gen de consideración por otros (ρ) que parte de ~0.

Todas las ecuaciones están en [`docs/MODEL.md`](docs/MODEL.md).

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | App + servidor del Cronista con recarga |
| `npm run build` / `npm start` | Compilar y servir en producción |
| `npm run build:web` | Versión web autocontenida en `dist-web/` |
| `npm test` | Toda la batería de tests |
| `npm run typecheck` | Comprobación de tipos |
| `npm run sim -- --seed 7 --ticks 24000 --events` | Un universo sin interfaz, con telemetría e hitos en consola |
| `npm run batch -- --presets templado,hostil --seeds 1-6 --ticks 24000` | Modo multiverso → `runs/*.json` y `*.csv` |
| `node scripts/exec.mjs scripts/calibrate.ts --patch '{…}'` | Probar un parche de física |
| `node scripts/e2e.mjs [url]` | Prueba de extremo a extremo de la interfaz de juego, en escritorio y móvil (opcional, requiere Playwright y la app arrancada; `E2E_SHOTS=<carpeta>` guarda capturas) |

Los scripts sin interfaz se empaquetan con esbuild antes de ejecutarse, así el
motor corre tan rápido como en el navegador.

## Lo que se ha observado hasta ahora

Los hallazgos honestos de la calibración (detalle en `docs/MODEL.md` §7):

- **Sin excedente no hay política:** si nadie puede acumular, no hay nada que robar, compartir ni ceder.
- **El altruismo evoluciona solo:** el gen ρ crece desde ~0,01 en todas las corridas largas. En entornos depredadores sube también el reflejo de defensa.
- **Pirámides de apaciguamiento, no Estados:** casi todos acaban siguiendo a alguien. Se forman árboles de 4-5 niveles con nodos de 6-9 seguidores que nacen, caen y a veces tienen sucesores. Pero esos vínculos están dominados por el miedo (consentimiento ~0,3): muchos se vinculan a quien temen. Junto a ellos persisten bandas pequeñas con confianza mutua y defensa colectiva.
- **Conflicto y altruismo:** donde robar es fácil o hay mucho que robar, la depredación se triplica, la desigualdad baja y el altruismo evoluciona más deprisa (multiverso de referencia en `docs/MODEL.md` §7; el informe se puede cargar en el Multiverso del Laboratorio).
- **Modas de señal:** en algunos universos, imitar señales llega a dominar la acción social, una conformidad sin función directa.
- **Lealtades volátiles:** los seguidores cambian de nodo casi sin parar. En 30 ticks solo se mantiene entre el 29 % y el 44 % de los vínculos, según el entorno. Un líder conserva el número de seguidores, pero no a las personas: son remolinos más que cortes. La lealtad es mayor donde robar es fácil (Hostil, Excedente). En el juego lo muestra el indicador Lealtad (`docs/MODEL.md` §7).

No hay garantía de que emerja un «Estado». Que no emerja también es un resultado.

## Determinismo

Misma semilla y mismo entorno dan el mismo universo, en Chrome, Firefox, Safari
o Node: PCG32 más funciones trascendentes deterministas. La velocidad de
reproducción nunca cambia el resultado de un tick.
