import { createContext, type ReactNode, useContext, useMemo, useRef, useState } from 'react';
import Portal from '@/components/Portal/Portal';
import Toast from '@/components/Toast/Toast';

interface ToastItem {
  key: number;
  message: string;
  isError: boolean;
}

interface ToastContextValue {
  /** Says that something worked. */
  showToast: (message: string) => void;
  /** Says what went wrong, or what is still missing. */
  showError: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue>({ showToast: () => {}, showError: () => {} });

/** One toast list for the whole app, so a message outlives the page or dialog that raised it. */
export const ToastProvider = ({ children }: { children: ReactNode }): ReactNode => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  // A counter, not the message or time: the same message can be shown twice in one millisecond.
  const lastKeyRef = useRef(0);

  const contextValue = useMemo(() => {
    const add = (message: string, isError: boolean): void => {
      const key = ++lastKeyRef.current;
      setToasts((previous) => [...previous, { key, message, isError }]);
    };
    return {
      showToast: (message: string) => add(message, false),
      showError: (message: string) => add(message, true),
    };
  }, []);

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <Portal className="toast-portal" role="status">
        {toasts.map(({ key, message, isError }) => (
          <Toast
            key={key}
            message={message}
            isError={isError}
            onHide={() => setToasts((previous) => previous.filter((toast) => toast.key !== key))}
          />
        ))}
      </Portal>
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextValue => useContext(ToastContext);
