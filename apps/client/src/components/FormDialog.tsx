import { type FormEvent, type ReactNode, useState } from 'react';
import Modal from '@/components/Modal/Modal';
import Panel from '@/components/Panel';

interface FormDialogProps {
  title: string;
  hint?: string;
  submitLabel: string;
  /** The fields; the dialog reads their values when it is sent. */
  children: (isSending: boolean) => ReactNode;
  /** Returns what went wrong, or null when it is done. */
  onSubmit: (values: FormData) => Promise<string | null>;
  onClose: () => void;
}

/** A small form that stays open until its answer is accepted. */
const FormDialog = ({ title, hint, submitLabel, children, onSubmit, onClose }: FormDialogProps): React.JSX.Element => {
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  const submitHandler = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isSending) return;

    const values = new FormData(event.currentTarget);
    setIsSending(true);
    const problem = await onSubmit(values);
    setIsSending(false);
    setError(problem);
    if (!problem) {
      onClose();
    }
  };

  return (
    <Modal modalId="field" label={title} closeLink="stay" isBusy={isSending} onClose={onClose}>
      <Panel title={title}>
        {hint && <p>{hint}</p>}
        <form className="grid gap-4" noValidate onSubmit={submitHandler}>
          {children(isSending)}
          {error && (
            <p role="alert" className="text-sm font-bold">
              {error}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="button" onClick={onClose} disabled={isSending}>
              Cancel
            </button>
            <button type="submit" className="button button-primary" disabled={isSending}>
              {submitLabel}
            </button>
          </div>
        </form>
      </Panel>
    </Modal>
  );
};

export default FormDialog;
