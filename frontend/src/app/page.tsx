import { TheatreHero } from '@/components/theatre/TheatreHero';
import { NowShowing } from '@/components/home/NowShowing';
import { HoldSection } from '@/components/home/HoldSection';
import { Statement } from '@/components/home/Statement';
import { Cities } from '@/components/home/Cities';

export default function Home() {
  return (
    <>
      <TheatreHero />
      <NowShowing />
      <HoldSection />
      <Statement />
      <Cities />
    </>
  );
}
