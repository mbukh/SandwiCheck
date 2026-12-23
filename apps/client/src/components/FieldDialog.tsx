import type { ComponentProps } from 'react';
import FormDialog from '@/components/FormDialog';
import TextField from '@/components/TextField';

interface FieldDialogProps extends Omit<ComponentProps<typeof FormDialog>, 'children' | 'onSubmit'> {
  field: ComponentProps<typeof TextField>;
  /** Returns what went wrong, or null when it is done. */
  onSubmit: (value: string) => Promise<string | null>;
}

/** Asks for one value. */
const FieldDialog = ({ field, onSubmit, ...dialog }: FieldDialogProps): React.JSX.Element => (
  <FormDialog {...dialog} onSubmit={(values) => onSubmit(String(values.get('value')).trim())}>
    {(isSending) => <TextField {...field} name="value" readOnly={isSending} autoFocus />}
  </FormDialog>
);

export default FieldDialog;
