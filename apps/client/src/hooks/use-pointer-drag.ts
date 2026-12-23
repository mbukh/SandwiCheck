import { useEffect, useEffectEvent, useState } from 'react';

interface PointerDrag {
  id: string;
  pointerId: number;
  start: number;
  offset: number;
}

interface UsePointerDragResult {
  drag: PointerDrag | null;
  getDragHandlers: (id: string) => React.DOMAttributes<HTMLElement>;
}

/** Follows one finger or mouse along one axis and reports how far it went on release. */
const usePointerDrag = (
  axis: 'clientX' | 'clientY',
  onDrop: (offset: number, id: string) => void,
): UsePointerDragResult => {
  const [drag, setDrag] = useState<PointerDrag | null>(null);
  const isDragging = drag !== null;

  const onPointerEvent = useEffectEvent((event: PointerEvent) => {
    if (event.pointerId !== drag?.pointerId) {
      return;
    }
    const offset = event[axis] - drag.start;
    if (event.type === 'pointermove') {
      setDrag({ ...drag, offset });
      return;
    }
    if (event.type === 'pointerup') {
      onDrop(offset, drag.id);
    }
    setDrag(null);
  });

  // On the window: an element loses the captured pointer when React moves it to its new place.
  useEffect(() => {
    if (!isDragging) {
      return;
    }
    const listener = (event: PointerEvent): void => onPointerEvent(event);
    const types = ['pointermove', 'pointerup', 'pointercancel'] as const;
    for (const type of types) {
      globalThis.addEventListener(type, listener);
    }
    return () => {
      for (const type of types) {
        globalThis.removeEventListener(type, listener);
      }
    };
  }, [isDragging]);

  const getDragHandlers: UsePointerDragResult['getDragHandlers'] = (id) => ({
    onPointerDown: (event) => {
      if (event.button === 0 && !drag) {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        setDrag({ id, pointerId: event.pointerId, start: event[axis], offset: 0 });
      }
    },
  });

  return { drag, getDragHandlers };
};

export default usePointerDrag;
