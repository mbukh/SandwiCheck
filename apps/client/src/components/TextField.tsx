import { type ComponentProps, useState } from 'react';

interface TextFieldProps extends ComponentProps<'input'> {
  /** Shown as the placeholder and read by screen readers. */
  label: string;
}

const TextField = ({ label, type, ...props }: TextFieldProps): React.JSX.Element => {
  const [isShown, setIsShown] = useState(false);
  const isPassword = type === 'password';

  const input = (
    <input
      className="field"
      aria-label={label}
      placeholder={label}
      autoCorrect="off"
      autoCapitalize="none"
      spellCheck="false"
      required
      type={isPassword && isShown ? 'text' : type}
      {...props}
    />
  );

  if (!isPassword) {
    return input;
  }

  return (
    <div className="password-field">
      {input}
      <button
        type="button"
        className="btn-wrapper"
        aria-label={`${isShown ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
        onClick={() => setIsShown(!isShown)}
      >
        {isShown ? 'Hide' : 'Show'}
      </button>
    </div>
  );
};

export default TextField;
