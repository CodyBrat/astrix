'use client';
import { useRef, useState } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { usePage } from '@/engine/next';
import { prefersReducedMotion } from '@/engine';
import { hold, site } from '@/data/site';
import { rupees } from '@/lib/format';

gsap.registerPlugin(ScrollTrigger);

type Step = (typeof hold.steps)[number]['key'];

/* A small auditorium: 8 rows of 12 with a centre aisle. Taken seats are a fixed, irregular
   pattern (people book in pairs and fours, from the middle out). Yours is E7. */
const ROWS = 'ABCDEFGH'.split('');
const PER_ROW = 12;
const TAKEN = new Set([
  'A5', 'A6', 'A7', 'A8', 'B3', 'B4', 'B9', 'B10', 'C6', 'C7', 'C8', 'C11', 'C12',
  'D1', 'D2', 'D5', 'D6', 'E3', 'E4', 'E5', 'E9', 'E10', 'F6', 'F7', 'F8', 'F9',
  'G2', 'G3', 'G10', 'G11', 'H5', 'H6', 'H7', 'H8',
]);
const MINE = 'E7';
const PRICE = 35000;
const HOLD_S = site.holdMinutes * 60;

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (s: number) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

export function HoldSection() {
  const root = useRef<HTMLElement>(null);
  const [step, setStep] = useState<Step>('pick');
  const [left, setLeft] = useState(HOLD_S);

  // The driver: one variable (the step in view) decides the seat's state. The clock is the idle
  // input: while the section is on screen in the held state it really counts down.
  usePage(() => {
    const el = root.current;
    if (!el) return;
    const stepEls = el.querySelectorAll<HTMLElement>('[data-step]');
    stepEls.forEach((s) => {
      ScrollTrigger.create({
        trigger: s,
        start: 'top 55%',
        end: 'bottom 55%',
        onToggle: (self) => { if (self.isActive) setStep(s.dataset.step as Step); },
      });
    });

    if (prefersReducedMotion()) return;
    let visible = false;
    ScrollTrigger.create({ trigger: el, start: 'top bottom', end: 'bottom top', onToggle: (self) => { visible = self.isActive; } });
    let acc = 0;
    const tick = (_t: number, dt: number) => {
      if (!visible) return;
      acc += dt;
      if (acc < 1000) return;
      acc -= 1000;
      setLeft((s) => (s <= 1 ? HOLD_S : s - 1)); // a lapsed hold frees the seat; the demo picks it again
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  });

  const total = PRICE + site.feePaise;

  return (
    <section ref={root} id="hold" className="hold" aria-labelledby="hold-title" tabIndex={-1}>
      <div className="hold__paper">
        <header className="hold__head">
          <p className="label label--paper">{hold.label}</p>
          <h2 id="hold-title" className="hold__title" data-split="lines">{hold.title}</h2>
        </header>

        <div className="hold__body">
          <div className="hold__stage">
            <figure className="seatmap" data-state={step} aria-label={`Example seat map: seat ${MINE} is ${step === 'pick' ? 'selected' : step === 'held' ? 'held for you' : step === 'paid' ? 'paid for' : 'admitted'}`}>
              <p className="seatmap__screen" aria-hidden="true">Screen this way</p>
              <div className="seatmap__grid" aria-hidden="true">
                {ROWS.map((r) => (
                  <div key={r} className="seatmap__row">
                    <span className="seatmap__rowlabel">{r}</span>
                    {Array.from({ length: PER_ROW }, (_, i) => {
                      const id = `${r}${i + 1}`;
                      const cls = id === MINE ? 'seat seat--mine' : TAKEN.has(id) ? 'seat seat--taken' : 'seat';
                      return <span key={id} className={cls} data-aisle={i === 5 ? 'true' : undefined} />;
                    })}
                  </div>
                ))}
              </div>

              <figcaption className="seatmap__panel">
                <span className="seatmap__seat">Row E, seat 7</span>
                {step === 'pick' && (
                  <span className="seatmap__line">
                    {rupees(PRICE)} <span className="seatmap__plus">+ {rupees(site.feePaise)} fee</span>
                  </span>
                )}
                {step === 'held' && (
                  <span className="seatmap__line seatmap__line--held">
                    <span className="seatmap__clock" role="timer" aria-label={`${hold.clockLabel}: ${Math.floor(left / 60)} minutes ${left % 60} seconds`}>
                      {clock(left)}
                    </span>
                    <span className="seatmap__plus">{hold.clockLabel}</span>
                  </span>
                )}
                {step === 'paid' && <span className="seatmap__line">Paid {rupees(total)}</span>}
                {step === 'in' && <span className="seatmap__line seatmap__stamp">Admitted</span>}
              </figcaption>
            </figure>
          </div>

          <ol className="hold__steps">
            {hold.steps.map((s, i) => (
              <li key={s.key} className="hold__step" data-step={s.key} aria-current={step === s.key ? 'step' : undefined}>
                <span className="hold__num" aria-hidden="true">{pad(i + 1)}</span>
                <h3 className="hold__name">{s.name}</h3>
                <p className="hold__text">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
