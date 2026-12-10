import { useEffect, useState } from 'react';

/** Re-render a component at a fixed rate so it can read the per-frame engine state. */
export function useTick(hz = 10): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((v) => v + 1), 1000 / hz);
    return () => clearInterval(id);
  }, [hz]);
  return n;
}
