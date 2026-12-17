'use client';
// Next.js App Router adapter. Render <Engine setup={…} /> once, as the LAST child of <body>.
// Internal links (plain <a> or next/link) get leave → push → enter automatically.
// Same-page hash links scroll smoothly. Opt a link out with data-no-transition.
import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { boot, cleanup, enter, leave, onPage, scrollToTarget, type PageFn } from './index';

export function Engine({ setup }: { setup?: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const mode = useRef<'idle' | 'push' | 'pop'>('idle');
  const first = useRef(true);

  useEffect(() => { boot(setup); }, [setup]);

  useEffect(() => {
    const onClick = async (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest('a');
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.hasAttribute('data-no-transition')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname) {
        // Same page: smooth-scroll to the anchor (or the top) instead of a hard jump.
        e.preventDefault();
        const target = url.hash ? document.querySelector<HTMLElement>(url.hash) : null;
        scrollToTarget(target ?? 0);
        if (url.hash) history.replaceState(null, '', url.hash);
        return;
      }
      e.preventDefault();
      if (mode.current !== 'idle') return;
      mode.current = 'push';
      const href = url.pathname + url.search;
      router.prefetch(href);
      await leave();
      cleanup();
      if (url.hash) sessionStorage.setItem('astrix:hash', url.hash);
      router.push(href, { scroll: false });
    };
    const onPop = () => { mode.current = 'pop'; cleanup(); };
    document.addEventListener('click', onClick, true);
    addEventListener('popstate', onPop);
    return () => {
      document.removeEventListener('click', onClick, true);
      removeEventListener('popstate', onPop);
    };
  }, [router]);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const pop = mode.current === 'pop';
    mode.current = 'idle';
    enter({ transition: !pop, scrollTop: !pop }).then(() => {
      // A link like /#hold from another page: land on the section after the curtain lifts.
      const hash = sessionStorage.getItem('astrix:hash');
      if (hash) {
        sessionStorage.removeItem('astrix:hash');
        const target = document.querySelector<HTMLElement>(hash);
        if (target) scrollToTarget(target);
      }
    });
  }, [pathname]);

  return null;
}

/** Component-level page code: runs when the page is ready, reverted on leave. */
export function usePage(fn: PageFn) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onPage(fn), []);
}
