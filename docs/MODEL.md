# Modelo matemático de POLIS-0

Todas las ecuaciones de este documento corresponden a código en `src/engine/`.
Los valores por defecto están en `src/engine/config/defaults.ts`. Un tick es la
unidad de tiempo; un año (ciclo estacional) son 1200 ticks.

## 0. Orden de un tick (`step.ts`)

1. **Preparar:** fuerza de cada agente, recuento de seguidores, spatial hash y caché de cosecha por celda.
2. **Decidir:** cada agente delibera cada 2 ticks (escalonado por id). Antes aprende del intervalo anterior y luego elige una acción física y otra social. Lee solo el estado en *t*.
3. **Interacciones sociales:** TRANSFER, TAKE, ATTACH y EMIT, en orden barajado con el PRNG.
4. **Movimiento físico** (TAKE consume el tick).
5. **Recolección y flujos de vínculo.**
6. **Cuerpo:** digestión, metabolismo, pudrición, curación, caducidad de vínculos y deriva de la señal.
7. **Vida:** muertes y nacimientos.
8. **Ecología.**
9. **Recompensa,** decaimiento de la memoria e imitación.

Todo el azar sale de tres flujos PCG32 independientes (vida, contienda y
ecología). Las funciones trascendentes son deterministas (`core/dmath.ts`), de
modo que una semilla da el mismo universo en cualquier motor de JavaScript.

## 1. Ecología (`world/resources.ts`)

Para cada celda *c* y nutriente *k* ∈ {a, b}:

```
g_c(t)  = season_c(t) · shock_c(t)
season_c(t) = 1 + A · sin(2π t / P + φ_c),    φ_c = 2π Φ · (fila_c / filas)
s' = s + (r_{c,k} · s + ε_seed · cap) · g_c · (1 − s/cap)          si s < cap
s' = s − λ_suelo · (s − cap)                                       si s > cap (pudrición)
```

- Fertilidad: f_a = smoothstep(fbm_a); f_b = smoothstep(0,5 + 0,85(0,5 − f_a) + 0,6(ruido − 0,5)), es decir, anticorrelacionada.
- Tierra estéril donde fbm_r < umbral (factor 0,04).
- Por defecto: cap = 24·(0,12 + 0,88 f)·tierra, r = 0,025·(0,3 + 0,7 f)·tierra, A = 0,5, P = 1200, Φ = 0,35.
- **Sequías:** proceso de Poisson con tasa 0,0008/tick. La intensidad sigue una envolvente sen(π·transcurrido/duración) y una gaussiana espacial de radio ~45.
- **Degradación:** si el stock queda por debajo del 8 % de la capacidad más de 150 ticks, cap ← cap·(1 − 0,0012) por tick (mínimo 20 %). Se recupera a 0,0006·(base − cap) cuando el stock supera el 50 %.

## 2. Cuerpo (`agents/body.ts`)

```
V(a, b)   = η · (2 · min(a,b) + q₀ · |a − b|)            η = 2, q₀ = 0,35
W         = E + V(a, b)                                  (bienestar físico)
S         = g_s · √(E / E_max) · (1 − lesión) · edad(a) · (1 + κ_w · min(1, carga/M_max))   (κ_w = 0 por defecto)
edad(a)   = 0,4 + 0,6·a/a_m (a < a_m) ;  1 ;  exp(−(a − a_s)/τ) (a > a_s)
ΔE        = −c₀ · (descanso ? 0,55 : 1) − c_mv · distancia + digestión
pudrición = δ₀ · m + δ₁ · m²                               por nutriente
h(a)      = h₀ · exp(b · (a − a_s))                         (riesgo de muerte, a > a_s)
```

**Digestión:** hasta 0,32 de materia por tick. Primero en pares equilibrados (eficiencia η) y después el exceso de un solo nutriente (eficiencia η·q₀), hasta llenar E_max = 100.

## 3. Recolección (`interactions/gather.ts`)

```
h_k = 0,9 · s_k / (s_k + 6)                         (Michaelis-Menten)
reparto: si Σ h > 0,4 · s en la celda, cada uno recibe h · 0,4 s / Σ h
sinergia = 1 + 0,5 · min(1, Σ_j min(T_ij, T_ji) / 3)     (j recolectando a ≤ 10)
flujo de vínculo: si sigue a L y dist ≤ 14, cede 0,12 · cosecha a L
(con restrictForaging = true, la «mejor celda» se busca solo en el radio 18 de L)
familiaridad: T_ij += 0,004 · (0,4 − T_ij)   (3 vecinos recolectando, si T < 0,4 y F < 0,3)
```

## 4. Contienda (`interactions/take.ts`)

```
A = S_i·u + Σ_apoyos 0,8 · S_k·u        u ~ U(0,65; 1,35)
D = S_j·u·(descanso ? 0,6 : 1) + Σ_defensores 0,8 · S_k·u
P(gana i) = A^γ / (A^γ + D^γ)           γ = 1,5  (Tullock)
```

- **Reflejo de defensa** (k a ≤ 9 de la víctima, E_k ≥ 20, T_kj > 0,15): P = d_k · σ(6 · (T_kj − T_ki − F_eff(k,i))).
- **Reflejo de apoyo** (T_ki > 0,15): P = d_k · 0,6 · σ(6 · (T_ki − T_kj − 0,3)).
- **Si gana i:** la víctima pierde el 50 % de su carga, i recibe el 75 % de eso y el 25 % se destruye. Lesión de la víctima: 0,35·A/(A+D).
- **Si pierde i:** lesión de i: 0,35·D/(A+D).
- **Lesión:** resta 25 de energía por unidad. Con lesión ≥ 1 el agente muere.
- **Costes:** el atacante paga 1,5 de energía y cada ayudante 0,8.

**Defensa mutua y n\*.** Con fuerzas iguales y n defensores,
P = 1 / (1 + (1 + 0,8n)^γ). El valor esperado de robar a un igual con una carga
de 20 es positivo con n = 0 y negativo a partir de un n\* pequeño (test
`contest.test.ts`).

## 5. Memoria (`agents/memory.ts`)

```
positivo x∈[0,1]:  T ← T + α_T · x · (1 − T)        α_T = 0,25
negativo x∈[0,1]:  T ← T − α_T · x · (1 + T)
miedo:             F ← F + α_F · x · w · (1 − F)     w = clamp(S_otro/S_propio, 0,25, 2)
decaimiento/tick:  T ← T·(1 − 0,0012) ;  F ← F·(1 − 0,0015)
F_eff(i,j) = min(1, F_ij · 2σ(3 · (S_j/S_i − 1)))     (el miedo se evapora si el temido se debilita)
```

**Fuentes de confianza:**
- regalo recibido: x = 1 − e^(−valor/4);
- flujo de vínculo recibido: × 0,5;
- defensa recibida: x = 1;
- familiaridad;
- reputación observada: × 0,35 para los testigos.

**Fuentes de miedo y hostilidad:**
- daño sufrido o presenciado;
- abandono de un vínculo: −0,3 para el abandonado;
- error de predicción: si alguien con T > 0,25 estaba cerca y no defendió, T −= 0,5 · α_T · T · daño.

## 6. Cognición (`agents/perception.ts`, `agents/cognition.ts`)

**Rasgos** (26):
- 14 de estado propio y social: sesgo, energía, carga, stock local, ganancia de moverse, crecimiento local, aglomeración, lesión, desequilibrio de dieta, confianza en vecinos, estima recibida, amenaza cercana, sigo a alguien y seguidores;
- 11 relativos al otro: confianza, miedo efectivo, fuerza relativa, probabilidad percibida de ganar, riqueza, similitud de señal, energía, complementariedad, yo le sigo, me sigue y seguidores del otro;
- 1 de predicción del cambio inmediato de bienestar.

**Candidatos:** los 3 vecinos más cercanos más los destacados (aquel a quien sigue, el más seguido y en quien más confía).

```
U(c)  = w_slot(c) · φ(c) / T − ln n_slot(c)            T = 0,6
π_h   = softmax sobre la cabeza h (física / social) con suelo ε = 0,06
δ     = R_intervalo + γ² V(x') − V(x)                  γ = 0,98, recorte ±15
e     ← (γλ)² e + ∇ log π₀(c₀) + ∇ log π₁(c₁)         λ = 0,9
w     ← w + 0,015 · δ · e ;   v ← v + 0,03 · δ · x
R     = ΔW_propio + inversión_reproductiva + ρ · Σ_{T>0,05} T_ij · ΔW_j
```

**Imitación:** cada 40 ticks, con probabilidad 0,25, el agente observa a un vecino al azar. Con probabilidad σ(5·ΔW/100) mezcla el 25 % de su política y su crítico con los del vecino.

**Reproducción:** exige E ≥ 90, carga ≥ 35, edad ≥ 400 y 700 ticks desde el parto anterior. El hijo recibe:
- el 40 % de la energía (el progenitor pierde además un 15 % de sobrecoste);
- el 50 % de la carga;
- una política de 0,25·prior mutado + 0,75·política del progenitor;
- el 50 % de la memoria social y una confianza de parentesco de 0,3;
- la señal del progenitor con ruido;
- un genoma mutado (ρ con σ = 0,03).

## 7. Calibración y hallazgos

La calibración (`scripts/calibrate.ts`, `scripts/batch.ts`) dejó estos
hallazgos, que son en sí mismos resultados del experimento:

1. **Sin excedente no hay política.** Con reproducción barata, la población crece hasta que nadie acumula (carga media ≈ 1). En ese régimen no hay nada que robar, compartir ni ceder, y lo social se extingue. Exigir excedente para reproducirse eleva la riqueza de equilibrio.
2. **Los aprendices miopes no descubren la reciprocidad.** Con horizonte corto, regalar siempre «pierde». Solo aparece si cooperar paga pronto (sinergia mutua) o si la evolución sube ρ.
3. **El altruismo evoluciona.** En todas las corridas largas, ρ medio crece desde ~0,01 sin que nada lo empuje salvo la selección: de 0,02 a 0,06-0,21 en 18 años según el entorno. En el entorno Hostil también sube el reflejo de ayuda (de 0,49 a 0,62).
4. **Bandas antes que jerarquías.** Emergen muchas comunidades pequeñas (4-10 miembros) con confianza interna y defensa colectiva. Con el vínculo restringido (seguir obliga a forrajear junto al seguido), vincularse deja de compensar y los nodos son raros. Sin la restricción (valor por defecto), aparece una red densa de vínculos: decenas de nodos con 3-9 seguidores que nacen y caen, desvinculaciones masivas, sucesiones y, lo más llamativo, **vínculos con mucho miedo** (consentimiento 0,3-0,4): seguidores que se vinculan a quien temen. En esta física, una jerarquía no aporta ninguna ventaja funcional que una banda con confianza mutua no consiga también. Encaja con la antropología de forrajeadores igualitarios: sin problemas de coordinación a gran escala, excedente almacenable ni guerra sostenida entre grupos, no hay Estado.
5. **Modas de señal.** En entornos depredadores, la imitación de señales llega a dominar la acción social (más del 80 %): una conformidad sin función directa que se propaga culturalmente.

6. **Multiverso de referencia** (`public/multiverso-referencia.json`, cargable con un clic en el Multiverso del Laboratorio): 7 entornos × 2 semillas × 12 años, con medias de la segunda mitad. Tomas y regalos se cuentan por 100 agentes y 100 ticks.

| entorno | población | Gini | tomas | regalos | vinculados | máx. seguidores | profundidad | consentimiento | ρ final |
|---|---|---|---|---|---|---|---|---|---|
| Templado | 1173 | 0,22 | 25,5 | 12,6 | 96 % | 7,1 | 5,3 | 0,33 | 0,061 |
| Hostil | 676 | **0,12** | **85,5** | **22,0** | 91 % | 5,5 | 3,7 | 0,37 | **0,082** |
| Escasez | 865 | 0,23 | 22,6 | 11,5 | 97 % | 6,2 | 4,7 | 0,31 | 0,058 |
| Abundancia | **1467** | 0,21 | 28,9 | 13,9 | 97 % | **8,9** | 5,4 | **0,27** | 0,064 |
| Volátil | 1150 | 0,22 | 25,4 | 12,8 | 96 % | 7,1 | 5,5 | 0,35 | 0,060 |
| Excedente | 755 | 0,20 | **81,9** | 18,8 | 93 % | 7,2 | 3,9 | 0,34 | **0,084** |
| Valles cercados | 679 | 0,22 | 25,5 | 13,0 | 95 % | 6,9 | 4,6 | 0,35 | 0,061 |

Patrones que se repiten en ambas semillas:
- **Donde robar es fácil o hay mucho que robar (Hostil, Excedente), la depredación se triplica, la desigualdad baja y el altruismo evoluciona más deprisa.** Encaja con la tesis de la coevolución entre conflicto y altruismo de Bowles.
- **La abundancia sostiene más población y nodos mayores, con los vínculos más basados en el miedo.**
- En todos los entornos casi todos siguen a alguien y se forman árboles de 4-5 niveles que ramifican, pero dominados por el miedo (consentimiento ~0,3) y con centralización baja. Son pirámides de apaciguamiento locales, no Estados.

Dos semillas por entorno solo dan una indicación. Para afirmar algo, conviene
regenerarlo con más semillas (`npm run batch -- --seeds 1-10`) y cargarlo en el
Multiverso del Laboratorio para que el Cronista lo compare.

7. **Lealtades volátiles.** La telemetría mide la persistencia de los vínculos (`structure.bondPersistence`): la fracción de los vínculos actuales que ya existían en la medición anterior, 30 ticks antes, con el mismo seguidor y el mismo seguido. Es baja en todos los entornos. Datos de una ejecución de 8 años por entorno (semilla 1, desde el año 1,5):

| entorno | persistencia en 30 ticks | p10–p90 |
|---|---|---|
| Templado | 34 % | 28–42 % |
| Hostil | **44 %** | 39–51 % |
| Escasez | 31 % | 25–39 % |
| Abundancia | **29 %** | 22–38 % |
| Volátil | 31 % | 25–39 % |
| Excedente | **42 %** | 37–49 % |
| Valles cercados | 31 % | 26–39 % |

Un vínculo típico dura del orden de 25 a 35 ticks: uno o dos segundos a velocidad normal, cuando un año son 1200 ticks. En los nodos mayores, tras 30 ticks solo siguen el ~29 % de los mismos seguidores. El número de seguidores de un líder se sostiene mientras las personas rotan, como un remolino. La lealtad es mayor donde robar es fácil (Hostil, Excedente), lo que encaja con vínculos de apaciguamiento hacia quien protege o amenaza. Con una sola semilla por entorno es una indicación, no una conclusión.

Una consecuencia práctica: la tabla de nodos del Laboratorio se calcula en la última medición y la ficha de un habitante en el instante actual. Con esta rotación, ambas pueden discrepar aunque solo las separen unas decenas de ticks.
