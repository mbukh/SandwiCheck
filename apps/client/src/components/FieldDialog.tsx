import { type ComponentProps, type FormEvent, useState } from 'react';
import Modal from '@/components/Modal/Modal';
import Panel from '@/components/Panel';
import TextField from '@/components/TextField';

interface FieldDialogProps {
  title: string;
  hint?: string;
  field: ComponentProps<typeof TextField>;
  submitLabel: string;
  /** Returns what went wrong, or null when it is done. */
  onSubmit: (value: string) => Promise<string | null>;
  onClose: () => void;
}

/** Asks for one value. */
const FieldDialog = ({ title, hint, field, submitLabel, onSubmit, onClose }: FieldDialogProps): React.JSX.Element => {
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  const submitHandler = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isSending) return;

    const value = String(new FormData(event.currentTarget).get('value')).trim();
    setIsSending(true);
    const problem = await onSubmit(value);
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
          <TextField {...field} name="value" readOnly={isSending} autoFocus />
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

export default FieldDialog;
