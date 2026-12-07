import type { ReactNode } from 'react';
import { HelpCircle, Pause, Play, RotateCcw } from 'lucide-react';

interface ExhibitHUDProps {
  firstActionHint: string;
  paused: boolean;
  onTogglePause: () => void;
  onReset: () => void;
  onOpenInfo: () => void;
  showPause?: boolean;
  receded?: boolean;
  primaryControls?: ReactNode;
  secondaryControls?: ReactNode;
}

export function ExhibitHUD({
  firstActionHint,
  paused,
  onTogglePause,
  onReset,
  onOpenInfo,
  showPause = true,
  receded = false,
  primaryControls,
  secondaryControls,
}: ExhibitHUDProps) {
  return (
    <div className={`exhibit-hud${receded ? ' is-receded' : ''}`}>
      <div className="exhibit-first-hint">{firstActionHint}</div>
      <div className="exhibit-dock" role="toolbar" aria-label="Exhibit controls">
        {primaryControls}
        {primaryControls && secondaryControls && <span className="hud-divider" aria-hidden="true" />}
        {secondaryControls}
        {(primaryControls || secondaryControls) && <span className="hud-divider" aria-hidden="true" />}
        {showPause && (
          <button
            type="button"
            className="hud-btn"
            onClick={onTogglePause}
            aria-label={paused ? 'Resume motion' : 'Pause motion'}
            title={paused ? 'Resume motion (Space)' : 'Pause motion (Space)'}
          >
            {paused ? <Play size={14} /> : <Pause size={14} />}
            <span>{paused ? 'Play' : 'Pause'}</span>
          </button>
        )}
        <button
          type="button"
          className="hud-btn"
          onClick={onReset}
          aria-label="Reset exhibit"
          title="Reset exhibit (R)"
        >
          <RotateCcw size={14} />
          <span>Reset</span>
        </button>
        <button
          type="button"
          className="hud-btn"
          onClick={onOpenInfo}
          aria-label="How it works"
          title="How it works (H)"
        >
          <HelpCircle size={14} />
          <span>How it works</span>
        </button>
      </div>
    </div>
  );
}
