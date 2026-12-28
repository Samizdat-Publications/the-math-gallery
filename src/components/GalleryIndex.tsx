import { X } from 'lucide-react';
import type { ExhibitMeta } from '../exhibits/types';
import { ExhibitCardPreview } from './ExhibitCardPreview';

interface GalleryIndexProps {
  exhibits: ExhibitMeta[];
  currentSlug: string;
  onSelect: (slug: string) => void;
  onClose: () => void;
}

export function GalleryIndex({
  exhibits,
  currentSlug,
  onSelect,
  onClose,
}: GalleryIndexProps) {
  return (
    <div
      className="gallery-index-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="The Math Gallery Index"
    >
      <div className="gallery-index-inner">
        <div className="gallery-index-hero">
          <div>
            <div className="gallery-index-kicker">Samizdat Publications : Interactive Exhibition</div>
            <h1 className="gallery-index-title">The Math Gallery</h1>
            <p className="gallery-index-sub">
              Eight pieces of moving mathematical geometry. Each exhibit runs directly from its underlying equations and opens onto one gesture that reveals how the structure works.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <a
              href="https://samizdatpublications.com/"
              className="museum-brand-btn museum-plate"
              style={{ textDecoration: 'none', color: 'var(--text-primary)' }}
            >
              <span>See my other projects</span>
            </a>
            <button
              type="button"
              className="museum-brand-btn museum-plate"
              onClick={onClose}
            >
              <X size={15} />
              <span>Return to Exhibit</span>
            </button>
          </div>
        </div>

        <div className="gallery-grid">
          {exhibits.map((exhibit) => {
            const isCurrent = exhibit.slug === currentSlug;
            return (
              <button
                key={exhibit.id}
                type="button"
                className={`gallery-card${isCurrent ? ' is-current' : ''}`}
                onClick={() => onSelect(exhibit.slug)}
              >
                <div className="gallery-card-preview">
                  <ExhibitCardPreview id={exhibit.id} />
                  <span className="gallery-card-badge">{exhibit.number}</span>
                  {exhibit.isFlagship && (
                    <span className="gallery-card-flagship">Opening Piece</span>
                  )}
                </div>
                <div className="gallery-card-body">
                  <h2 className="gallery-card-title">{exhibit.title}</h2>
                  <div className="gallery-card-math">{exhibit.mathTopic}</div>
                  <p className="gallery-card-desc">{exhibit.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
