# Libro de supuestos del creador

No existe el «cero absoluto»: alguien tiene que escribir la física. Lo que sí
se puede hacer es **declarar cada decisión**, explicar qué sesgo introduce y
dejar que se cuestione. Este documento es esa declaración. Si una forma social
aparece en POLIS-0, debería poder rastrearse hasta estas primitivas, y en
ninguna de ellas hay un rey, una ley, un impuesto ni un voto.

Cada entrada indica: **qué es**, **por qué está** y **qué sesgo puede introducir**.

---

## A. Mundo físico

### A1. Dos nutrientes complementarios
- **Qué:** la materia viene en dos tipos (a, b). Una dieta equilibrada rinde energía plena; comer solo uno rinde el 35 %. Los campos de fertilidad de a y b están anticorrelacionados.
- **Por qué:** con un solo recurso, «intercambiar» no tiene sentido económico. Así existen ganancias reales del comercio (Ricardo) y de la especialización.
- **Sesgo:** empuja hacia la interdependencia espacial. Un mundo con un solo recurso sería más solitario.

### A2. Crecimiento logístico, estaciones por latitud, sequías y degradación
- **Qué:** cada celda crece de forma logística con un rebrote mínimo, la estación cambia con la latitud y hay sequías aleatorias de Poisson. Si una celda se sobreexplota durante mucho tiempo, pierde capacidad y se recupera despacio.
- **Por qué:** sin escasez cíclica no hay presión; sin degradación no hay tragedia de los comunes posible.
- **Sesgo:** la amplitud estacional y la frecuencia de sequías son elecciones mías. Los entornos (*presets*) existen para variarlas.

### A3. Terreno desigual
- **Qué:** la fertilidad y las zonas estériles salen de ruido de Perlin sembrado.
- **Por qué:** es la única desigualdad inicial, y es deliberada: la geografía.
- **Sesgo:** cierta geografía favorece cierta organización (valles cercados, por ejemplo: véase Carneiro). Es una variable experimental, no un accidente.

## B. Cuerpo

### B1. Energía, metabolismo, envejecimiento de Gompertz
- **Qué:** la energía máxima es 100, hay un coste basal por tick, la fuerza decae con la edad pasada la senescencia y el riesgo de muerte crece exponencialmente.
- **Por qué:** sin muerte no hay renovación generacional; sin vejez no hay sucesiones.
- **Sesgo:** la duración de la vida (~2-3 años de simulación) fija el ritmo de la evolución cultural y genética.

### B2. La comida se pudre con coste convexo, y la capacidad de carga es limitada
- **Qué:** la pérdida por tick es δ₀·m + δ₁·m², y como máximo se cargan 50 unidades.
- **Por qué:** acumular indefinidamente sería gratis y los monopolios no tendrían desgaste físico. Con coste convexo, el excedente vale menos para quien ya tiene mucho.
- **Sesgo:** favorece que regalar el sobrante sea barato. Es una ley física (perecibilidad), no una norma moral.

### B3. La fuerza deriva del cuerpo
- **Qué:** S = gen · √(E/Eₘₐₓ) · (1 − lesión) · factor de edad · (1 + κ · carga/capacidad).
- **Por qué:** el poder físico debe tener una base material.
- **Sesgo:** con κ = 0 (por defecto) la riqueza no compra fuerza directamente; si el poder se acumula, tiene que hacerlo a través de otros (aliados). El entorno «Excedente» pone κ = 0,6 (los recursos acumulados equipan) para estudiar qué cambia cuando la riqueza se convierte en capacidad de lucha.

### B4. Las lesiones cuestan energía
- **Qué:** cada unidad de lesión resta energía de inmediato y reduce la fuerza hasta sanar.
- **Por qué:** sin ese coste, el aprendizaje no «sentiría» el riesgo de pelear.

## C. Acciones (las únicas que existen)

Cada pocos ticks un agente elige a la vez una acción física y una social. Solo
TOMAR consume el tick (pelear impide recolectar).

### C1. Recolectar, descansar, moverse (a la mejor celda, explorar, acercarse, alejarse)
- **Sesgo:** «ir a la mejor celda» presupone que el agente percibe el terreno a su alrededor (radio 16).

### C2. TRANSFERIR
- **Qué:** cede el 15 % del nutriente que le sobra.
- **Por qué:** es la primitiva mínima para regalar, comerciar o redistribuir.
- **Sesgo:** dar el nutriente sobrante es una heurística de «qué dar» incluida en la física de la acción.

### C3. TOMAR (contienda de Tullock)
- **Qué:** P(éxito) = Aᵞ / (Aᵞ + Dᵞ), donde el botín es el 50 % de lo que carga la víctima y el 25 % se destruye.
- **Por qué:** sin depredación posible no hay problema hobbesiano. La destrucción hace que robar sea de suma negativa.
- **Sesgo:** los parámetros de coste y botín fijan el equilibrio halcón-paloma. El entorno «Hostil» los cambia.

### C4. VINCULARSE
- **Qué:** durante 150 ticks, el seguidor cede el 12 % de lo que recolecta mientras está cerca del seguido (radio 14). Quedarse cerca es otra decisión: el vínculo no obliga a seguir. Con `bond.restrictForaging = true`, quien está vinculado solo forrajea dentro del radio del seguido. Es más restrictivo y, en las pruebas, hace que vincularse deje de compensar.
- **Por qué:** sin una primitiva de compromiso persistente, nada parecido a una relación duradera podría estabilizarse.
- **Sesgo:** es la primitiva más «cargada». Lo importante es lo que NO hace: el seguido no queda obligado a nada. La protección, la redistribución o la explotación tienen que emerger.

### C5. EMITIR (imitar la señal de otro)
- **Qué:** la señal es un vector de color sin significado intrínseco. Se hereda con ruido y se puede imitar.
- **Sesgo:** ninguno funcional directo: la señal no entra en ninguna regla de combate ni de defensa. Si llega a significar «somos del mismo grupo», es porque se correlaciona con el parentesco o la convivencia.

## D. Cognición

### D1. Percepciones, no preferencias
- **Qué:** el motor entrega 26 rasgos percibidos: el propio estado, el estado social cercano, rasgos del otro y una predicción de la consecuencia física inmediata de cada acción. Cuánto importa cada uno es un peso aprendido que empieza en ~0.
- **Sesgo:** la elección de qué se percibe es mía. Hay una predicción de las probabilidades de ganar una pelea basada en la fuerza visible y en quién acompaña visiblemente al otro.

### D2. Estado cero
- **Qué:** pesos ~N(0, 0,01), confianza y miedo a 0, ningún vínculo y señales aleatorias. La corrección −ln(n) hace que, con pesos nulos, cada **tipo** de acción sea igual de probable con independencia del número de vecinos.
- **Por qué:** sin esa corrección, un agente con muchos vecinos haría acciones sociales al azar mucho más a menudo, y eso sería un sesgo estructural.

### D3. Actor-crítico con trazas de elegibilidad
- **Qué:** la recompensa es el cambio de bienestar físico propio (energía más el valor energético de lo que carga). La inversión en descendencia no se vive como pérdida.
- **Sesgo:** son agentes autointeresados. Que cooperen tiene que pagar, o lo tiene que seleccionar la evolución (D6).

### D4. Imitación sesgada por éxito
- **Qué:** cada 40 ticks, con cierta probabilidad, un agente mezcla su política con la de un vecino que parece irle mejor (bienestar visible).
- **Por qué:** es la vía de las normas: políticas compartidas que nadie dictó.
- **Sesgo:** favorece la conformidad local.

### D5. Herencia cultural y genética
- **Qué:** el hijo hereda el 75 % de la política aprendida del progenitor más el prior genético mutado, el 50 % de su memoria social (aliados y enemigos) y una confianza de parentesco de 0,3.
- **Sesgo:** la herencia de memoria hace posibles las dinastías, y el parentesco es una primitiva biológica previa a lo político. Ambas son configurables (`memoryInheritance`, `kinTrust`).

### D6. Gen de consideración por otros (ρ)
- **Qué:** la recompensa incluye ρ · Σ confianza · cambio de bienestar de aquellos en quienes se confía. ρ empieza en ~0,01 (egoísmo casi puro) y solo cambia por mutación y selección.
- **Por qué:** la reciprocidad devuelve beneficios cientos de ticks después, y un aprendiz individual con horizonte corto no puede descubrirla. En biología, esto lo resolvió la evolución con impulsos sociales (Hamilton, Trivers, Bowles y Gintis).
- **Sesgo:** abre una puerta a que la evolución seleccione el altruismo hacia los allegados. No lo impone: si ρ crece, es selección.

### D7. Familiaridad (efecto de mera exposición)
- **Qué:** recolectar en paz cerca de otro sube la confianza poco a poco, hasta un tope (0,4). Una agresión la destruye.
- **Por qué:** sin ella, la confianza solo nace de regalos o defensas, y la defensa exige confianza previa: es un círculo cerrado.
- **Sesgo:** favorece que la vecindad estable genere grupos.

### D8. Sinergia de forrajeo con confianza mutua
- **Qué:** recolectar cerca de otros con confianza mutua (min(Tᵢⱼ, Tⱼᵢ)) rinde hasta un 50 % más.
- **Por qué:** son rendimientos crecientes de la coordinación, la economía de escala más elemental.
- **Sesgo:** premia la cooperación recíproca, no la mera aglomeración.

### D9. Memoria limitada y error de predicción
- **Qué:** se recuerdan 12 individuos. La confianza es un integrador con fugas de los resultados de interactuar, y el miedo se modula por la fuerza percibida *ahora*. Si alguien en quien la víctima confiaba estaba cerca y no la ayudó, su confianza en él cae (error de predicción).
- **Sesgo:** el «desgaste del poder» viene de aquí. Un temido que se debilita deja de ser temido, y quien no cumple lo que se esperaba de él pierde confianza.

## E. Reflejos

### E1. Reflejo de ayuda
- **Qué:** quien confía en la víctima de un ataque tiende a defenderla, y quien confía en el agresor (y no en la víctima) tiende a apoyarle. La intensidad es un gen heredable (d ≈ 0,5 al inicio).
- **Por qué:** una pelea dura un instante y no hay tiempo de deliberar.
- **Sesgo:** es altruismo condicional a la confianza. Que se mantenga o desaparezca depende de la selección.

## F. Lo que el creador NO ha puesto

- Ninguna regla de grupo, territorio, propiedad, castigo, jerarquía ni rol.
- Ninguna recompensa por tener seguidores, por obedecer o por mandar.
- Ningún significado para las señales.
- Ningún mecanismo de comunicación simbólica.

## G. Calibración: cómo se eligieron los números

Los valores por defecto no se ajustaron para que surgiera una forma concreta.
Se ajustaron para cumplir condiciones que se pueden comprobar:
1. que la población persista sin saturar el tope (test `ecology`);
2. que exista hambre estacional (la inanición se concentra en la mitad pobre del ciclo);
3. que robar a un agente aislado con reservas compense y robar a uno defendido no (test `contest`);
4. que el aprendizaje reciba señales sin sesgo de recorte.

Durante la calibración se corrigió un error del aprendizaje. El error TD se
recortaba en ±3, y como los botines son grandes y raros, eso hacía que robar
pareciera negativo en promedio aunque su recompensa media fuera positiva.

Los hallazgos de esa calibración están en `docs/MODEL.md` §7.
