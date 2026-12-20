'use client';
import { GlassButton } from '@/components/liquid-glass';
import { GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuSeparator, GlassMenuTrigger } from '@/components/liquid-glass/glass-menu';
import { toast } from '@/components/liquid-glass/glass-toast';

const Play = () => (
  <svg className="event__icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5.5v9l7.5-4.5z" /></svg>
);
const ShareIcon = () => (
  <svg className="event__icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v10M6 7l4-4 4 4M4.5 11v4.5h11V11" /></svg>
);

/**
 * The film's actions in Liquid Glass: Book tickets (tinted, the site's chartreuse) jumps to the
 * showtimes, Watch trailer (clear glass) opens the trailer, and Share is a menu whose glass grows
 * out of its button.
 */
export function EventActions({ title, trailerUrl }: { title: string; trailerUrl: string | null }) {
  const url = () => location.href.split('#')[0]!;
  const text = () => `${title} on Astrix: showtimes and tickets`;
  return (
    <div className="event__actions">
      <GlassButton asChild material="tinted" size="lg" className="bg-[#c9de7e] text-[#23261f]">
        <a href="#showtimes" data-no-transition>Book tickets</a>
      </GlassButton>
      {trailerUrl && (
        <GlassButton asChild size="lg" icon={<Play />} iconPosition="start">
          <a href={trailerUrl} target="_blank" rel="noopener noreferrer">Watch trailer</a>
        </GlassButton>
      )}
      <GlassMenu>
        <GlassMenuTrigger className="event__share" aria-label="Share">
          <ShareIcon /> Share
        </GlassMenuTrigger>
        <GlassMenuContent>
          <GlassMenuItem
            onSelect={async () => {
              try {
                await navigator.clipboard.writeText(url());
                toast.success('Link copied', { description: title });
              } catch {
                toast.error('Could not copy the link');
              }
            }}
          >
            Copy link
          </GlassMenuItem>
          <GlassMenuSeparator />
          <GlassMenuItem onSelect={() => window.open(`https://wa.me/?text=${encodeURIComponent(`${text()} ${url()}`)}`, '_blank', 'noopener')}>
            WhatsApp
          </GlassMenuItem>
          <GlassMenuItem onSelect={() => window.open(`https://x.com/intent/post?text=${encodeURIComponent(text())}&url=${encodeURIComponent(url())}`, '_blank', 'noopener')}>
            X (Twitter)
          </GlassMenuItem>
        </GlassMenuContent>
      </GlassMenu>
    </div>
  );
}
