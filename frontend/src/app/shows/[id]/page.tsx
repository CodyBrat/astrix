import type { Metadata } from 'next';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { bookingEnabled, getSeatMap } from '@/lib/api';
import { eventPath } from '@/lib/catalog';
import { SeatPicker } from '@/components/seats/SeatPicker';

export const metadata: Metadata = {
  title: 'Choose your seats',
  // one page per show, gone once the show starts: nothing for search engines to keep
  robots: { index: false, follow: true },
};

/** The seat screen for one show. Rendered per request: seat states change by the second. */
export default function ShowSeatsPage({ params }: PageProps<'/shows/[id]'>) {
  return (
    <Suspense fallback={<SeatsLoading />}>
      <ShowSeats params={params} />
    </Suspense>
  );
}

async function ShowSeats({ params }: { params: PageProps<'/shows/[id]'>['params'] }) {
  const { id } = await params;
  const map = await getSeatMap(id);
  if (!map) notFound();
  return <SeatPicker initial={map} eventHref={eventPath(map.show.event.id)} booking={bookingEnabled} />;
}

function SeatsLoading() {
  return (
    <article className="seats" aria-busy="true">
      <header className="seats__head">
        <h1 className="seats__title">Choose your seats</h1>
        <p className="seats__meta">Loading the seat map…</p>
      </header>
    </article>
  );
}
