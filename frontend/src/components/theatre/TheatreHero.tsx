'use client';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { prefersReducedMotion } from '@/engine';
import { theatreCopy as copy } from '@/data/site';
import { DEFAULT_CITY, cityPath } from '@/lib/catalog';
import type { Theatre } from './scene';

gsap.registerPlugin(ScrollTrigger);

/** Chapters as progress windows [in-start, in-end, out-start, out-end]. */
const CHAPTERS = [
  [-1, 0, 0.1, 0.17],       // the booth: what Astrix is, with the two ways in
  [0.2, 0.27, 0.4, 0.47],   // down the aisle: find a show
  [0.52, 0.58, 0.7, 0.76],  // seated: choose your seat
  [0.9, 0.97, 2, 2],        // overhead: the call to action stays
] as const;

const fade = (p: number, [a, b, c, d]: readonly number[]) =>
  p <= a || p >= d ? 0 : p < b ? (p - a) / (b - a) : p > c ? 1 - (p - c) / (d - c) : 1;

export function TheatreHero() {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const chapters = useRef<(HTMLDivElement | null)[]>([]);
  const cue = useRef<HTMLParagraphElement>(null);
  const dissolve = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = section.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const reduced = prefersReducedMotion();
    let theatre: Theatre | null = null;
    let disposed = false;
    let target = reduced ? 0.62 : 0;
    let p = target;
    let visible = true;

    const paintOverlays = (v: number) => {
      chapters.current.forEach((node, i) => {
        if (!node) return;
        const o = reduced ? (i === 0 ? 1 : 0) : fade(v, CHAPTERS[i]!);
        node.style.opacity = String(o);
        node.style.translate = `0 ${(1 - o) * 14}px`;
        node.style.visibility = o < 0.01 ? 'hidden' : 'visible';
      });
      if (cue.current) cue.current.style.opacity = String(reduced ? 0 : Math.max(0, 1 - v / 0.06));
    };
    paintOverlays(p);

    // the room dissolves into the page: tied to the raw scroll (not the eased camera) so the stage's
    // bottom edge is always the page colour by the time it scrolls away
    const paintDissolve = (v: number) => {
      if (!dissolve.current) return;
      const t = Math.min(1, Math.max(0, (v - 0.84) / 0.14));
      dissolve.current.style.opacity = String(t * t * (3 - 2 * t));
    };
    const st = ScrollTrigger.create({
      trigger: el,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (self) => {
        if (!reduced) target = self.progress;
        paintDissolve(self.progress);
      },
    });
    paintDissolve(st.progress);
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; });
    io.observe(el);

    const tick = (_t: number, dtMs: number) => {
      if (!theatre || !visible || document.hidden) return;
      p += (target - p) * (1 - Math.pow(0.0025, dtMs / 1000)); // damped follow: the camera eases after the scroll
      theatre.setProgress(p);
      theatre.render(Math.min(dtMs, 50) / 1000);
      paintOverlays(p);
    };

    (async () => {
      await document.fonts.ready;
      const { createTheatre } = await import('./scene');
      if (disposed) return;
      try {
        theatre = createTheatre(cv, {
          title: copy.screenTitle,
          fontFamily: getComputedStyle(document.body).fontFamily,
          mobile: matchMedia('(max-width: 767px)').matches,
          reduced,
        });
      } catch {
        el.dataset.webgl = 'off'; // no WebGL: the poster gradient and the copy remain
        return;
      }
      theatre.setProgress(p);
      theatre.render(0.016);
      el.dataset.ready = 'true';
      if (!reduced) gsap.ticker.add(tick);
    })();

    const onResize = () => theatre?.resize();
    addEventListener('resize', onResize);
    // desktop: the camera leans toward the pointer
    const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
    const onPointer = (e: PointerEvent) => theatre?.setPointer((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    if (fine && !reduced) addEventListener('pointermove', onPointer, { passive: true });
    return () => {
      disposed = true;
      gsap.ticker.remove(tick);
      st.kill();
      io.disconnect();
      removeEventListener('resize', onResize);
      removeEventListener('pointermove', onPointer);
      theatre?.dispose();
    };
  }, []);

  return (
    <section ref={section} className="theatre" aria-labelledby="theatre-title">
      <div className="theatre__stage">
        <canvas ref={canvas} className="theatre__canvas" aria-hidden="true" />
        <div className="theatre__shade" aria-hidden="true" />
        <div ref={dissolve} className="theatre__dissolve" aria-hidden="true" />

        <div ref={(n) => { chapters.current[0] = n; }} className="theatre__chapter theatre__chapter--open">
          <p className="label">{copy.label}</p>
          <h1 id="theatre-title" className="theatre__title">{copy.title}</h1>
          <p className="theatre__lede">{copy.lede}</p>
          <div className="theatre__actions">
            <Link className="pill pill--light" href={cityPath(DEFAULT_CITY, 'movies')}>
              <span className="pill__fill" aria-hidden="true" />
              <span className="pill__label">{copy.primary}</span>
            </Link>
            <Link className="pill pill--ghost" href={cityPath(DEFAULT_CITY, 'music')}>
              <span className="pill__fill" aria-hidden="true" />
              <span className="pill__label">{copy.secondary}</span>
            </Link>
          </div>
        </div>
        {copy.beats.map((beat, i) => (
          <div key={beat.step} ref={(n) => { chapters.current[i + 1] = n; }} className="theatre__chapter theatre__chapter--beat">
            <p className="theatre__step"><span>{String(i + 1).padStart(2, '0')}</span>{beat.step}</p>
            <h2 className="theatre__beat">{beat.title}</h2>
            <p className="theatre__text">{beat.text}</p>
          </div>
        ))}
        <div ref={(n) => { chapters.current[3] = n; }} className="theatre__chapter theatre__chapter--end">
          <p className="theatre__step"><span>03</span>Book</p>
          <h2 className="theatre__end">{copy.end}</h2>
          <Link className="pill pill--light" href="/#now">
            <span className="pill__fill" aria-hidden="true" />
            <span className="pill__label">{copy.cta}</span>
          </Link>
        </div>

        <p ref={cue} className="theatre__cue" aria-hidden="true">{copy.cue}<span className="theatre__track" /></p>
      </div>
    </section>
  );
}
