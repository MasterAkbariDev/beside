import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * Lightweight ticking clock for relative timestamps in active foreground UI.
 * Pauses automatically when the app moves out of the foreground.
 */
export function useNow(intervalMs = 1000): number {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;

    const start = () => {
      if (timer) return;
      setNowMs(Date.now());
      timer = setInterval(() => {
        setNowMs(Date.now());
      }, intervalMs);
    };

    const stop = () => {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    };

    if (AppState.currentState === 'active') {
      start();
    }

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') start();
      else stop();
    });

    return () => {
      sub.remove();
      stop();
    };
  }, [intervalMs]);

  return nowMs;
}
