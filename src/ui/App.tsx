import { useCallback, useRef, useState } from 'react';
import { useSimulation } from './hooks/useSimulation';
import { TitleScreen } from './game/TitleScreen';
import { GameView } from './game/GameView';

/**
 * Menú principal ↔ partida. La partida sigue montada debajo del menú (en
 * pausa) para poder volver a ella sin perder la crónica ni los logros.
 */
export function App() {
  const sim = useSimulation();
  const { newUniverse, controls, status, universe } = sim;
  const [screen, setScreen] = useState<'title' | 'game'>('title');
  const [started, setStarted] = useState(false);
  const resumePlaying = useRef(false);

  const start = useCallback(
    (presetId: string, seed: number) => {
      newUniverse({ presetId, seed });
      setStarted(true);
      setScreen('game');
    },
    [newUniverse],
  );

  const openMenu = useCallback(() => {
    resumePlaying.current = status?.running ?? true;
    controls.pause();
    setScreen('title');
  }, [status, controls]);

  const resume = useCallback(() => {
    if (resumePlaying.current) controls.play();
    setScreen('game');
  }, [controls]);

  return (
    <div className="relative h-full overflow-hidden bg-night">
      {started && <GameView sim={sim} hidden={screen !== 'game'} onMenu={openMenu} />}
      {screen === 'title' && (
        <div className="absolute inset-0 z-[60]">
          <TitleScreen initialPreset={universe.presetId} initialSeed={universe.seed} canResume={started} onStart={start} onResume={resume} />
        </div>
      )}
    </div>
  );
}
