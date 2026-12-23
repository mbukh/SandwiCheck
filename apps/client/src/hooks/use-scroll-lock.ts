import { useLayoutEffect } from 'react';

let lockCount = 0;

/**
 * Keeps the page from scrolling behind a dialog or the menu. A CSS `html:has(.modal)` is not enough:
 * Safari may keep that style after the dialog is gone.
 */
const useScrollLock = (isLocked: boolean): void => {
  useLayoutEffect(() => {
    if (!isLocked) {
      return;
    }
    // Counted, because one dialog can open before another closes.
    lockCount += 1;
    document.documentElement.classList.add('scroll-locked');
    return () => {
      lockCount -= 1;
      document.documentElement.classList.toggle('scroll-locked', lockCount > 0);
    };
  }, [isLocked]);
};

export default useScrollLock;
