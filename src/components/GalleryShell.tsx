import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Grid } from 'lucide-react';
import { DEFAULT_EXHIBIT_SLUG, EXHIBITS, getExhibitBySlug } from '../exhibits/registry';
import { useReducedMotion } from '../engine/useReducedMotion';
import { GalleryIndex } from './GalleryIndex';
import { HowItWorksDrawer } from './HowItWorksDrawer';

type RouteState =
  | { view: 'gallery' }
  | { view: 'exhibit'; slug: string };

function parseHash(): RouteState {
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (raw === 'gallery') {
    return { view: 'gallery' };
  }
  if (raw.length > 0) {
    const found = EXHIBITS.find((e) => e.slug === raw);
    if (found) {
      return { view: 'exhibit', slug: found.slug };
    }
  }
  return { view: 'exhibit', slug: DEFAULT_EXHIBIT_SLUG };
}

export function GalleryShell() {
  const reducedMotion = useReducedMotion();
  const [route, setRoute] = useState<RouteState>(() => parseHash());
  const [lastExhibitSlug, setLastExhibitSlug] = useState<string>(() =>
    route.view === 'exhibit' ? route.slug : DEFAULT_EXHIBIT_SLUG
  );
  const [paused, setPaused] = useState<boolean>(() => reducedMotion);
  const [infoOpen, setInfoOpen] = useState<boolean>(false);
  const [resetToken, setResetToken] = useState<number>(0);
  const [isInteracting, setIsInteracting] = useState<boolean>(false);
  const cleanCapture = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('clean') === '1';
  }, []);

  useEffect(() => {
    setPaused(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseHash();
      setRoute(next);
      if (next.view === 'exhibit') {
        setLastExhibitSlug(next.slug);
      }
      setInfoOpen(false);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const currentSlug = route.view === 'exhibit' ? route.slug : lastExhibitSlug;
  const currentIndex = EXHIBITS.findIndex((e) => e.slug === currentSlug);
  const currentExhibit = getExhibitBySlug(currentSlug);

  useEffect(() => {
    document.title =
      route.view === 'gallery'
        ? 'The Math Gallery | Samizdat Publications'
        : `${currentExhibit.title} | The Math Gallery`;
  }, [route.view, currentExhibit.title]);

  const navigateToExhibit = useCallback((slug: string) => {
    setLastExhibitSlug(slug);
    setInfoOpen(false);
    window.location.hash = `#/${slug}`;
  }, []);

  const openGallery = useCallback(() => {
    setInfoOpen(false);
    window.location.hash = '#/gallery';
  }, []);

  const stepExhibit = useCallback(
    (delta: number) => {
      const idx = (currentIndex + delta + EXHIBITS.length) % EXHIBITS.length;
      navigateToExhibit(EXHIBITS[idx].slug);
    },
    [currentIndex, navigateToExhibit]
  );

  const togglePause = useCallback(() => setPaused((p) => !p), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        if (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'range') {
          // Allow range sliders to keep arrow keys; still allow global shortcuts below.
        } else {
          return;
        }
      }

      if (e.key === 'Escape') {
        if (infoOpen) {
          setInfoOpen(false);
        } else if (route.view === 'gallery') {
          navigateToExhibit(lastExhibitSlug);
        }
        return;
      }

      if (e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (route.view === 'gallery') {
          navigateToExhibit(lastExhibitSlug);
        } else {
          openGallery();
        }
        return;
      }

      if (route.view === 'gallery') return;

      if (e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setInfoOpen((v) => !v);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setResetToken((t) => t + 1);
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePause();
      } else if (e.key === '[') {
        e.preventDefault();
        stepExhibit(-1);
      } else if (e.key === ']') {
        e.preventDefault();
        stepExhibit(1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [infoOpen, lastExhibitSlug, navigateToExhibit, openGallery, route.view, stepExhibit, togglePause]);

  const LazyExhibit = useMemo(
    () => lazy(currentExhibit.loader),
    [currentExhibit]
  );

  return (
    <div className={`gallery-shell${cleanCapture ? ' is-clean-capture' : ''}`}>
      <header className={`museum-topbar${isInteracting ? ' is-receded' : ''}`}>
        <div className="museum-topbar-group">
          <button
            type="button"
            className="museum-brand-btn museum-plate"
            onClick={openGallery}
            aria-label="Open all 8 exhibits"
            title="All 8 Exhibits (G)"
          >
            <span className="museum-brand-dot" aria-hidden="true" />
            <Grid size={14} />
            <span>
              Exhibits <span className="museum-brand-label-long">(8)</span>
            </span>
          </button>

          <div className="museum-title-plaque museum-plate">
            <span className="museum-exhibit-num">{currentExhibit.number}</span>
            <span className="museum-exhibit-title">{currentExhibit.title}</span>
            <span className="museum-exhibit-math">{currentExhibit.mathTopic}</span>
          </div>
        </div>

        <nav className="museum-topbar-group" aria-label="Exhibit navigation">
          <button
            type="button"
            className="museum-icon-btn"
            onClick={() => stepExhibit(-1)}
            aria-label="Previous exhibit"
            title="Previous exhibit ([)"
          >
            <ChevronLeft size={17} />
          </button>
          <button
            type="button"
            className="museum-icon-btn"
            onClick={() => stepExhibit(1)}
            aria-label="Next exhibit"
            title="Next exhibit (])"
          >
            <ChevronRight size={17} />
          </button>
        </nav>
      </header>

      <main className="exhibit-stage">
        <Suspense
          fallback={
            <div className="stage-loading">
              <div className="stage-spinner" />
              <div>Preparing {currentExhibit.title}...</div>
            </div>
          }
        >
          <LazyExhibit
            key={currentExhibit.id}
            reducedMotion={reducedMotion}
            paused={paused}
            onTogglePause={togglePause}
            resetToken={resetToken}
            onOpenInfo={() => setInfoOpen(true)}
            onInteractionChange={setIsInteracting}
          />
        </Suspense>
      </main>

      {route.view === 'gallery' && (
        <GalleryIndex
          exhibits={EXHIBITS}
          currentSlug={currentExhibit.slug}
          onSelect={navigateToExhibit}
          onClose={() => navigateToExhibit(lastExhibitSlug)}
        />
      )}

      <HowItWorksDrawer
        exhibit={currentExhibit}
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
      />
    </div>
  );
}
