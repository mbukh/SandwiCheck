import { createPortal } from 'react-dom';
import type { HTMLAttributes, ReactPortal } from 'react';

const Portal = (props: HTMLAttributes<HTMLDivElement>): ReactPortal => createPortal(<div {...props} />, document.body);

export default Portal;
