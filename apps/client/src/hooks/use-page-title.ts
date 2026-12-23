import { useEffect } from 'react';

interface TabTitle {
  title: string;
}

// Kept apart, since a page and a dialog on it can open together and close in any order.
const shown: { page?: TabTitle; dialog?: TabTitle } = {};

const updateTab = (): void => {
  const current = shown.dialog ?? shown.page;
  document.title = current ? `${current.title} | SandwiCheck` : 'SandwiCheck';
};

/** Names the browser tab after the open dialog, or else after the page. */
const usePageTitle = (title: string | null, source: keyof typeof shown = 'page'): void => {
  useEffect(() => {
    if (!title) {
      return;
    }
    const own = { title };
    shown[source] = own;
    updateTab();
    return () => {
      // The next page or dialog may have put its own title here already.
      if (shown[source] === own) {
        shown[source] = undefined;
        updateTab();
      }
    };
  }, [title, source]);
};

export default usePageTitle;
