import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound as copy } from '@/data/site';

export const metadata: Metadata = {
  title: 'Seat not found',
  description: 'This page is not on any seat map. Head back to see what is on in Mumbai this week.',
};

export default function NotFound() {
  return (
    <section className="lost" aria-labelledby="lost-title">
      <div className="ticket" data-reveal="clip" data-intro>
        <p className="ticket__label">{copy.label}</p>
        <h1 id="lost-title" className="ticket__title">{copy.title}</h1>
        <p className="ticket__text">{copy.text}</p>
        <Link className="pill" href="/#now">
          <span className="pill__fill" aria-hidden="true" />
          <span className="pill__label">{copy.back}</span>
        </Link>
        <span className="ticket__perf" aria-hidden="true" />
      </div>
    </section>
  );
}
