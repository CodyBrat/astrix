import { statement } from '@/data/site';

export function Statement() {
  return (
    <section className="statement" aria-label="Pricing">
      <p className="statement__text" data-split="lines">{statement.text}</p>
      <p className="statement__small" data-reveal="fade" data-delay="0.2">{statement.small}</p>
    </section>
  );
}
