import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Loading from '@/components/Loading';
import Portal from '@/components/Portal/Portal';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useModalContext } from '@/context/ModalContext';

interface ModalProps {
  children?: ReactNode;
  /** Only one modal is open at a time: opening another id hides this one. */
  modalId: string;
  /** Name of the dialog for screen readers. */
  label: string;
  isModalLoading?: boolean;
  /** Page to open on close, or 'stay' when the dialog is not a page of its own. */
  closeLink?: string;
  onClose?: () => void;
}

const Modal = ({
  children,
  modalId,
  label,
  isModalLoading = false,
  closeLink = ROUTE_PATHS.LATEST,
  onClose,
}: ModalProps): ReactNode => {
  const [isOpen, setIsOpen] = useState(true);
  const [opener] = useState(() => document.activeElement);
  const dialogRef = useRef<HTMLDivElement>(null);
  const isBackdropPressedRef = useRef(false);
  const navigate = useNavigate();
  const { registerModal, unregisterModal } = useModalContext();

  const hide = (): void => {
    setIsOpen(false);
    onClose?.();
  };

  const close = (): void => {
    if (closeLink !== 'stay') {
      navigate({ to: closeLink, replace: true });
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
        className="tingle-modal tingle-modal--noOverlayClose tingle-modal--visible tingle-modal--overflow"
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
        <button type="button" className="tingle-modal__close -mx-2" onClick={close}>
          <span className="tingle-modal__closeIcon">
            <i className="icon icon-close"></i>
          </span>
          <span className="tingle-modal__closeLabel">Close</span>
        </button>

        {isModalLoading ? (
          <div className="flex flex-1 flex-col justify-center">
            <Loading />
          </div>
        ) : (
          <div className="tingle-modal-box w-full">
            <div className="tingle-modal-box__content">{children}</div>
          </div>
        )}
      </div>
    </Portal>
  );
};

export default Modal;
