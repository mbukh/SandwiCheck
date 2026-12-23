import './Toast.css';
import { type ReactNode, useEffect, useEffectEvent } from 'react';
import Icon from '@/components/Icon';

/** As long as the animations in Toast.css. */
const TOAST_LIFETIME = 5000;

interface ToastProps {
  message: string;
  isError?: boolean;
  onHide: () => void;
}

const Toast = ({ message, isError = false, onHide }: ToastProps): ReactNode => {
  // The parent sends a new onHide with every render: that must not start the time again.
  const hide = useEffectEvent(onHide);
  useEffect(() => {
    const timer = setTimeout(() => hide(), TOAST_LIFETIME);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="toast">
      <Icon name={isError ? 'alert' : 'check'} />
      {isError && <span className="sr-only">Error:</span>}
      <p>{message}</p>
      <button type="button" className="btn-wrapper" aria-label="Dismiss" onClick={onHide}>
        <svg
          className="size-4 text-black/55"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
        >
          <path d="M5 5l14 14M19 5L5 19" />
        </svg>
      </button>
    </div>
  );
};

export default Toast;
