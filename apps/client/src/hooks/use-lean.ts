import { type RefObject, useEffect, useRef } from 'react';

/** How fast it follows, per millisecond: it is there after about 400 ms. */
const PACE = 0.014;
/** A phone has to lean by about 20 degrees for the whole movement. */
const TILT_STRENGTH = 3;
/** However the phone is held, that becomes the middle within a few seconds. */
const TILT_DRIFT = 0.005;

const isMotionReduced = (): boolean => globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
const limit = (value: number): number => Math.max(-1, Math.min(1, value));

interface Axis {
  at: number;
  speed: number;
  target: number;
}

/** Moves on for some time, like a spring that never swings over: it starts and stops softly. True until it is there. */
const glide = (axis: Axis, ms: number): boolean => {
  const distance = axis.at - axis.target;
  const pull = axis.speed + distance * PACE;
  const left = Math.exp(-PACE * ms);
  axis.at = axis.target + (distance + pull * ms) * left;
  axis.speed = (axis.speed - pull * PACE * ms) * left;
  if (Math.abs(axis.at - axis.target) + Math.abs(axis.speed) / PACE > 0.002) {
    return true;
  }
  axis.at = axis.target;
  axis.speed = 0;
  return false;
};

/** How steep it is on the screen, downhill to the right and to the bottom. Gravity has no jumps, unlike beta and gamma. */
const getSlope = ({ beta, gamma }: DeviceOrientationEvent): { x: number; y: number } | null => {
  if (beta === null || gamma === null) {
    return null;
  }
  const [front, side, turn] = [beta, gamma, globalThis.screen.orientation?.angle ?? 0].map(
    (degrees) => (degrees * Math.PI) / 180,
  ) as [number, number, number];
  const right = Math.cos(front) * Math.sin(side);
  const bottom = Math.sin(front);
  return {
    x: Math.asin(limit(right * Math.cos(turn) + bottom * Math.sin(turn))),
    y: Math.asin(limit(bottom * Math.cos(turn) - right * Math.sin(turn))),
  };
};

/**
 * Lets a picture lean to the mouse, or with the tilt of a phone: sets --lean-x and --lean-y, from -1 to 1, on the
 * circle around it. Both are 0 while the mouse is over the middle of the circle, and glide back to 0 when it is off.
 * An iPhone gives its tilt only after a question to the user. That is too much for a decoration, so nobody asks, and
 * there everything stays still.
 */
const useLean = (pictureRef: RefObject<HTMLElement | null>, isOn: boolean): void => {
  const leanRef = useRef<{ x: Axis; y: Axis }>({
    x: { at: 0, speed: 0, target: 0 },
    y: { at: 0, speed: 0, target: 0 },
  });

  useEffect(() => {
    const circle = pictureRef.current?.closest<HTMLElement>('.card-orb');
    const { x, y } = leanRef.current;
    if (!circle || isMotionReduced()) {
      return;
    }

    let frame = 0;
    let previousTime: number | undefined;
    const move = (time: number): void => {
      const ms = time - (previousTime ?? time - 16);
      const isMoving = [glide(x, ms), glide(y, ms)].includes(true);
      circle.style.setProperty('--lean-x', x.at.toFixed(4));
      circle.style.setProperty('--lean-y', y.at.toFixed(4));
      previousTime = isMoving ? time : undefined;
      frame = isMoving ? requestAnimationFrame(move) : 0;
    };
    const leanTo = (right: number, bottom: number): void => {
      x.target = limit(right);
      y.target = limit(bottom);
      frame ||= requestAnimationFrame(move);
    };

    const followMouse = ({ clientX, clientY, pointerType }: PointerEvent): void => {
      if (pointerType === 'touch') {
        return;
      }
      // The place of the circle without its own movement, or it would run after itself.
      const { left = 0, top = 0 } = circle.offsetParent?.getBoundingClientRect() ?? {};
      const middleX = left + circle.offsetLeft + circle.offsetWidth / 2;
      const middleY = top + circle.offsetTop + circle.offsetHeight / 2;
      leanTo((clientX - middleX) / (globalThis.innerWidth / 2), (clientY - middleY) / (globalThis.innerHeight / 2));
    };

    let middle: { x: number; y: number } | undefined;
    const followTilt = (event: DeviceOrientationEvent): void => {
      const tilt = getSlope(event);
      if (!tilt) {
        return;
      }
      middle ??= tilt;
      middle = {
        x: middle.x + (tilt.x - middle.x) * TILT_DRIFT,
        y: middle.y + (tilt.y - middle.y) * TILT_DRIFT,
      };
      leanTo((tilt.x - middle.x) * TILT_STRENGTH, (tilt.y - middle.y) * TILT_STRENGTH);
    };

    if (!isOn) {
      if (x.at !== 0 || y.at !== 0) {
        leanTo(0, 0);
      }
    } else if (globalThis.matchMedia('(pointer: coarse)').matches) {
      globalThis.addEventListener('deviceorientation', followTilt);
    } else {
      document.addEventListener('pointermove', followMouse);
    }
    return () => {
      cancelAnimationFrame(frame);
      globalThis.removeEventListener('deviceorientation', followTilt);
      document.removeEventListener('pointermove', followMouse);
    };
  }, [isOn, pictureRef]);
};

export default useLean;
