'use client';
import Link from 'next/link';
import { useRef, type ReactNode } from 'react';
import { GlassButton } from '@/components/liquid-glass';

/** A titled horizontal row of cards: native scroll with snap, arrow buttons on pointer devices. */
export function Rail({ id, title, href, linkLabel = 'See all', children }: { id: string; title: string; href?: string; linkLabel?: string; children: ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const nudge = (dir: 1 | -1) => {
    const el = track.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };
  return (
    <section className="rail" aria-labelledby={`${id}-title`}>
      <header className="rail__head">
        <h2 id={`${id}-title`} className="rail__title">{title}</h2>
        {href && <Link className="rail__all" href={href}>{linkLabel}</Link>}
      </header>
      <div className="rail__frame">
        <span className="rail__btn rail__btn--prev">
          <GlassButton size="md" material="tinted" className="bg-[#23261f] text-[#f2f3ef]" aria-label={`Scroll ${title} back`} onClick={() => nudge(-1)}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg>
          </GlassButton>
        </span>
        <div ref={track} className="rail__track">
          {children}
        </div>
        <span className="rail__btn rail__btn--next">
          <GlassButton size="md" material="tinted" className="bg-[#23261f] text-[#f2f3ef]" aria-label={`Scroll ${title} forward`} onClick={() => nudge(1)}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>
          </GlassButton>
        </span>
      </div>
    </section>
  );
}
