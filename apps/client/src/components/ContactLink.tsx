import { useState } from 'react';

/** Our email address. The page and the code never spell it out, so that programs which collect addresses miss it. */
const ContactLink = (): React.JSX.Element => {
  const [address, setAddress] = useState('');

  return address ? (
    <a href={`mailto:${address}`} ref={(link) => link?.focus()}>
      {address}
    </a>
  ) : (
    <button
      type="button"
      className="btn-wrapper inline! text-[length:inherit]! font-normal! normal-case! underline shadow-none!"
      onClick={() => setAddress(atob('aW5mb0BzYW5kd2ljaGVjay5hcHA='))}
    >
      our email address
    </button>
  );
};

export default ContactLink;
