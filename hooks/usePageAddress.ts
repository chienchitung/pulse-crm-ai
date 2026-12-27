import { useEffect, useRef } from 'react';
import { PageState, readPath } from '../lib/pages';

/**
 * Keeps the browser's address in step with the page, so that Back, Forward, reload and bookmarks work.
 * `isAutomatic` tells which changes the user did not make: those replace the current entry instead of adding one.
 */
export const usePageAddress = (path: string, open: (page: PageState) => void, isAutomatic: (from: PageState) => boolean) => {
  const latest = useRef({ path, open, isAutomatic });
  latest.current = { path, open, isAutomatic };

  useEffect(() => {
    if (location.pathname === path) return;
    const from = readPath(location.pathname);
    const method = !from || latest.current.isAutomatic(from) ? 'replaceState' : 'pushState';
    history[method](null, '', path);
  }, [path]);

  useEffect(() => {
    const onPop = () => {
      const page = readPath(location.pathname);
      if (page) latest.current.open(page);
      else history.replaceState(null, '', latest.current.path);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
};
