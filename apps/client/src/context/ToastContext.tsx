import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from 'react';
import Portal from '@/components/Portal/Portal';
import Toast from '@/components/Toast/Toast';

interface ToastItem {
  key: number;
  message: string;
}

interface ToastContextValue {
  showToast: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue>({ showToast: () => {} });

/** One toast list for the whole app, so a message outlives the page or dialog that raised it. */
export const ToastProvider = ({ children }: { children: ReactNode }): ReactNode => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  // A counter, not the message or time: the same message can be shown twice in one millisecond.
  const lastKeyRef = useRef(0);

  const showToast = useCallback((message: string) => {
    const key = ++lastKeyRef.current;
    setToasts((previous) => [...previous, { key, message }]);
  }, []);

  const contextValue = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <Portal className="toast-portal" role="status">
        {toasts.map(({ key, message }) => (
          <Toast
            key={key}
            message={message}
            onHide={() => setToasts((previous) => previous.filter((toast) => toast.key !== key))}
          />
        ))}
      </Portal>
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextValue => useContext(ToastContext);
