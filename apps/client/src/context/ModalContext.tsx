import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef } from 'react';

interface ModalContextValue {
  /** Make this the open modal; the one that was open before is hidden. */
  registerModal: (modalId: string, hide: () => void) => void;
  unregisterModal: (modalId: string) => void;
  /** Hide the open modal without navigating. Returns whether there was one. */
  closeActiveModal: () => boolean;
}

const ModalContext = createContext<ModalContextValue | null>(null);

const ModalProvider = ({ children }: { children: ReactNode }): ReactNode => {
  const activeModalRef = useRef<{ modalId: string; hide: () => void } | null>(null);

  const registerModal = useCallback((modalId: string, hide: () => void) => {
    const previous = activeModalRef.current;
    activeModalRef.current = { modalId, hide };
    if (previous && previous.modalId !== modalId) {
      previous.hide();
    }
  }, []);

  const unregisterModal = useCallback((modalId: string) => {
    if (activeModalRef.current?.modalId === modalId) {
      activeModalRef.current = null;
    }
  }, []);

  const closeActiveModal = useCallback(() => {
    const active = activeModalRef.current;
    active?.hide();
    return active !== null;
  }, []);

  const contextValue = useMemo(
    () => ({ registerModal, unregisterModal, closeActiveModal }),
    [registerModal, unregisterModal, closeActiveModal],
  );

  return <ModalContext.Provider value={contextValue}>{children}</ModalContext.Provider>;
};

const useModalContext = (): ModalContextValue => {
  const context = useContext(ModalContext);
  if (!context) {
    throw new Error('useModalContext must be used within a ModalProvider');
  }
  return context;
};

export { ModalProvider, useModalContext };
