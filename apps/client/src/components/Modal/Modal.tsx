import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Loading from '@/components/Loading';
import Portal from '@/components/Portal/Portal';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useModalContext } from '@/context/ModalContext';
import usePageTitle from '@/hooks/use-page-title';
import useScrollLock from '@/hooks/use-scroll-lock';

interface ModalProps {
  children?: ReactNode;
  /** Only one modal is open at a time: opening another id hides this one. */
  modalId: string;
  /** Name of the dialog for screen readers and the browser tab. */
  label: string;
  isModalLoading?: boolean;
  /** Page to open on close, or 'stay' when the dialog is not a page of its own. */
  closeLink?: string;
  /** Keeps the dialog open while it waits for an answer. */
  isBusy?: boolean;
  onClose?: () => void;
}

const Modal = ({
  children,
  modalId,
  label,
  isModalLoading = false,
  closeLink = ROUTE_PATHS.LATEST,
  isBusy = false,
  onClose,
}: ModalProps): ReactNode => {
  const [isOpen, setIsOpen] = useState(true);
  const [opener] = useState(() => document.activeElement);
  const [isReplacing] = useState(() => document.querySelector('.root-portal') !== null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const isBackdropPressedRef = useRef(false);
  const navigate = useNavigate();
  const { registerModal, unregisterModal } = useModalContext();
  usePageTitle(isOpen ? label : null, 'dialog');
  useScrollLock(isOpen);

  const hide = (): void => {
    setIsOpen(false);
    onClose?.();
  };

  const close = (): void => {
    if (isBusy) {
      return;
    }
    if (closeLink !== 'stay') {
      navigate({ to: closeLink, replace: true, resetScroll: false });
    }
    hide();
  };

  const onHiddenByAnother = useEffectEvent(hide);
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.isComposing) {
      close();
    }
  });

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    registerModal(modalId, () => onHiddenByAnother());
    return () => unregisterModal(modalId);
  }, [isOpen, modalId, registerModal, unregisterModal]);

  // Keep the keyboard inside the dialog, and give focus back to where it was when the last one closes.
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const page = document.querySelector<HTMLElement>('#root');
    const dialog = dialogRef.current;
    page?.toggleAttribute('inert', true);
    if (!dialog?.contains(document.activeElement)) {
      dialog?.focus({ preventScroll: true });
    }
    const handleKeyDown = (event: KeyboardEvent): void => onKeyDown(event);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const isAnotherOpen = document.querySelector('.root-portal') !== null;
      page?.toggleAttribute('inert', isAnotherOpen);
      if (!isAnotherOpen && opener instanceof HTMLElement) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [isOpen, opener]);

  if (!isOpen) {
    return null;
  }

  return (
    <Portal className="root-portal">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className="modal"
        data-replacing={isReplacing}
        // Without a name of its own, the router gives the next dialog the scroll position of this one.
        data-scroll-restoration-id={modalId}
        // Only a press that starts on the backdrop closes: selecting text may end outside the field.
        onPointerDown={(event) => {
          isBackdropPressedRef.current = event.target === event.currentTarget;
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && isBackdropPressedRef.current) {
            close();
          }
        }}
      >
        <button type="button" className="modal__close" aria-label="Close" onClick={close} disabled={isBusy} />

        <div className="modal__stage">
          {/* The key plays the animation again when the content arrives. */}
          <div key={String(isModalLoading)} className="modal__box">
            {isModalLoading ? <Loading /> : children}
          </div>
        </div>
      </div>
    </Portal>
  );
};

export default Modal;
