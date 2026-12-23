import { type RefObject, useEffect } from 'react';

/**
 * Tells the styles of an element how much of the screen a phone's keyboard covers, as `--keyboard`.
 * Elements fixed to the bottom of the page would otherwise stay behind it.
 */
const useKeyboardInset = (ref: RefObject<HTMLElement | null>, isActive: boolean): void => {
  useEffect(() => {
    const viewport = globalThis.visualViewport;
    const panel = ref.current?.parentElement;
    if (!isActive || !viewport || !panel) {
      return;
    }
    const update = (): void => {
      // A zoomed page also shows less of itself, but nothing covers it.
      const covered = viewport.scale > 1.01 ? 0 : globalThis.innerHeight - viewport.height - viewport.offsetTop;
      panel.style.setProperty('--keyboard', `${Math.max(0, Math.round(covered))}px`);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      panel.style.removeProperty('--keyboard');
    };
  }, [ref, isActive]);
};

export default useKeyboardInset;
