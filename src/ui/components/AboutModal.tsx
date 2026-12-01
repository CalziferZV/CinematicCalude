interface Props {
  open: boolean;
  onClose: () => void;
}

export function AboutModal({ open, onClose }: Props) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="panel max-h-[85vh] w-full max-w-2xl overflow-y-auto p-5 text-sm text-ink-200" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold tracking-[0.15em] text-ink-100">
            POLIS<span className="text-ember">-0</span>
          </h2>
          <button className="btn" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="space-y-3 leading-relaxed">
          <p>
            Un experimento: <strong className="text-ink-100">¿qué formas de organización aparecen si unos agentes muy simples parten de cero absoluto</strong>, sin ideologías, leyes,
            roles ni jerarquías programadas, y solo existen las mecánicas mínimas para sobrevivir e interactuar?
          </p>
          <h3 className="label pt-1">Qué hay dentro del mundo</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>Dos nutrientes que crecen en un terreno desigual, con estaciones, sequías y degradación si se sobreexplota.</li>
            <li>Cuerpos con energía, fuerza, lesiones y edad. La comida se pudre si se acumula demasiada.</li>
            <li>
              Acciones físicas (recolectar, moverse, descansar) y sociales (transferir, tomar por la fuerza, vincularse a otro, imitar su señal). Ninguna se llama «rey», «ley» ni
              «impuesto»: si algo así aparece, ha emergido.
            </li>
            <li>Memoria de confianza y miedo; aprendizaje por refuerzo; imitación de quien prospera; herencia y mutación.</li>
            <li>
              Una señal de color sin significado. El gen de <em>consideración por otros</em> empieza en casi cero: si el altruismo crece, lo ha seleccionado la evolución.
            </li>
          </ul>
          <h3 className="label pt-1">El Cronista</h3>
          <p>
            Una IA erudita en historia y filosofía política observa contigo. Solo recibe un resumen de la telemetría y vuestra conversación: no tiene herramientas, ni ningún canal hacia
            la simulación, que corre entera en tu navegador. Un test automático comprueba que el universo evoluciona bit a bit igual con el Cronista encendido o apagado.
          </p>
          <h3 className="label pt-1">Cómo leer el mapa</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>Terreno ámbar = nutriente a, turquesa = nutriente b; tonos pardos = sequía.</li>
            <li>Cada punto es un agente; su color es su señal heredada o imitada. Las líneas tenues son vínculos de seguimiento.</li>
            <li>Destellos rojos: tomas por la fuerza. Verdes: regalos. Anillos blancos: defensas colectivas. Anillos dorados: agentes con 3 o más seguidores.</li>
          </ul>
          <h3 className="label pt-1">Determinismo</h3>
          <p>Misma semilla y mismo entorno, mismo universo, en cualquier navegador. Los entornos solo cambian la física; nunca introducen reglas sociales.</p>
        </div>
      </div>
    </div>
  );
}
