import type { ReactNode } from 'react';
import Page from '@/components/Page';

interface TextPageProps {
  title: string;
  children: ReactNode;
}

/** A page to read. */
const TextPage = ({ title, children }: TextPageProps): React.JSX.Element => (
  <Page title={title}>
    <div className="panel mx-auto grid max-w-2xl gap-3 text-sm sm:text-base [&_a]:underline [&_h2]:mt-3 [&_h2]:font-bold [&_h2]:uppercase [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-1 [&_ul]:pl-5">
      {children}
    </div>
  </Page>
);

export default TextPage;
