import type { ComponentProps } from 'react';

interface TextFieldProps extends ComponentProps<'input'> {
  /** Shown as the placeholder and read by screen readers. */
  label: string;
}

const TextField = ({ label, ...props }: TextFieldProps): React.JSX.Element => (
  <input
    className="field"
    aria-label={label}
    placeholder={label}
    autoCorrect="off"
    autoCapitalize="none"
    spellCheck="false"
    required
    {...props}
  />
);

export default TextField;
