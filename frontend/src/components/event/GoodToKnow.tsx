'use client';
import { GlassAccordion, GlassAccordionContent, GlassAccordionItem, GlassAccordionTrigger } from '@/components/liquid-glass/glass-accordion';

/**
 * How booking on Astrix works, as glass pills that open into cards. Every line is what the backend
 * actually does (hold time, fee, one entry per ticket, the automatic refund), not marketing.
 */
export function GoodToKnow({ holdMinutes, feeRupees }: { holdMinutes: number; feeRupees: number }) {
  const items = [
    { value: 'hold', q: 'How long are my seats held?', a: `For ${holdMinutes} minutes once you pick them. Nobody else can take them while you pay, and if you do not finish, they go back on sale.` },
    { value: 'fee', q: 'Is there a booking fee?', a: `₹${feeRupees} a seat. It is shown next to every seat price before you pick, and nothing is added at checkout.` },
    { value: 'entry', q: 'How do I get in?', a: 'Your ticket is a signed code on your phone. It is scanned at the entrance and admits once.' },
    { value: 'refund', q: 'What if my seat is gone after I pay?', a: 'If a hold lapsed and someone else took a seat before your payment arrived, the whole payment is refunded automatically.' },
  ];
  return (
    <section className="event__know" aria-labelledby="know-title">
      <h2 id="know-title" className="rail__title">Good to know</h2>
      <GlassAccordion>
        {items.map((i) => (
          <GlassAccordionItem key={i.value} value={i.value}>
            <GlassAccordionTrigger>{i.q}</GlassAccordionTrigger>
            <GlassAccordionContent>{i.a}</GlassAccordionContent>
          </GlassAccordionItem>
        ))}
      </GlassAccordion>
    </section>
  );
}
