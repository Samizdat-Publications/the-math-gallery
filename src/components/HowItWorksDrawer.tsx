import { useEffect } from 'react';
import { ExternalLink, X } from 'lucide-react';
import type { ExhibitMeta } from '../exhibits/types';

interface HowItWorksDrawerProps {
  exhibit: ExhibitMeta;
  open: boolean;
  onClose: () => void;
}

export function HowItWorksDrawer({ exhibit, open, onClose }: HowItWorksDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        className="info-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-exhibit-title"
      >
        <div className="info-drawer-header">
          <div>
            <div className="info-drawer-kicker">
              Exhibit {exhibit.number} : {exhibit.materialLabel}
            </div>
            <h2 id="drawer-exhibit-title" className="info-drawer-title">
              {exhibit.title}
            </h2>
          </div>
          <button
            type="button"
            className="museum-icon-btn"
            onClick={onClose}
            aria-label="Close explanation"
          >
            <X size={16} />
          </button>
        </div>

        <div className="info-drawer-body">
          <section>
            <div className="info-section-label">What you just saw</div>
            <p className="info-paragraph">{exhibit.howItWorks.plainEnglish}</p>
          </section>

          <section>
            <div className="info-section-label">The mathematics</div>
            <p className="info-paragraph is-secondary">{exhibit.howItWorks.mathematics}</p>
          </section>

          <a
            className="info-reference-card"
            href={exhibit.howItWorks.referenceUrl}
            target="_blank"
            rel="noreferrer"
          >
            <div>
              <div className="info-section-label" style={{ marginBottom: 2 }}>
                Primary reference
              </div>
              <div>{exhibit.howItWorks.referenceLabel}</div>
            </div>
            <ExternalLink size={15} />
          </a>

          <div className="info-shortcuts" aria-label="Keyboard shortcuts">
            <div>
              <span className="info-kbd">G</span>Gallery index
            </div>
            <div>
              <span className="info-kbd">H</span>How it works
            </div>
            <div>
              <span className="info-kbd">Space</span>Pause / Play
            </div>
            <div>
              <span className="info-kbd">R</span>Reset exhibit
            </div>
            <div>
              <span className="info-kbd">[ / ]</span>Prev / Next
            </div>
            <div>
              <span className="info-kbd">Arrows</span>Direct control
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
