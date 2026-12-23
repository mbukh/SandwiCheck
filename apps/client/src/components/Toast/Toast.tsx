import './Toast.css';
import { type ReactNode, useEffect, useEffectEvent } from 'react';

/** As long as the animations in Toast.css. */
const TOAST_LIFETIME = 5000;

interface ToastProps {
  message: string;
  onHide: () => void;
}

const Toast = ({ message, onHide }: ToastProps): ReactNode => {
  // The parent sends a new onHide with every render: that must not start the time again.
  const hide = useEffectEvent(onHide);
  useEffect(() => {
    const timer = setTimeout(() => hide(), TOAST_LIFETIME);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="toast">
      <p>{message}</p>
      <button type="button" className="btn-wrapper" aria-label="Dismiss" onClick={onHide}>
        <svg className="size-4" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3} strokeLinecap="round">
          <path d="M5 5l14 14M19 5L5 19" />
        </svg>
      </button>
    </div>
  );
};

export default Toast;
