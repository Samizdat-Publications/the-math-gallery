import type { ComponentType } from 'react';

export interface ExhibitProps {
  reducedMotion: boolean;
  paused: boolean;
  onTogglePause: () => void;
  resetToken: number;
  onOpenInfo: () => void;
  onInteractionChange?: (active: boolean) => void;
}

export interface ExhibitHowItWorks {
  plainEnglish: string;
  mathematics: string;
  referenceLabel: string;
  referenceUrl: string;
}

export interface ExhibitMeta {
  id: string;
  number: string;
  slug: string;
  title: string;
  subtitle: string;
  mathTopic: string;
  materialLabel: string;
  firstActionHint: string;
  isFlagship?: boolean;
  howItWorks: ExhibitHowItWorks;
  loader: () => Promise<{ default: ComponentType<ExhibitProps> }>;
}
