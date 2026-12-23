import type { ReactNode } from 'react';
import usePageTitle from '@/hooks/use-page-title';

interface PageProps {
  title: string;
  children: ReactNode;
}

const Page = ({ title, children }: PageProps): React.JSX.Element => {
  usePageTitle(title);

  return (
    <main className="px-5 pt-4 pb-12 md:px-12 md:pt-6 md:pb-16 lg:pb-20 xl:px-20">
      <h1 className="text-shadow-10 pb-4 text-center text-lg wrap-anywhere uppercase">{title}</h1>
      {children}
    </main>
  );
};

export default Page;
