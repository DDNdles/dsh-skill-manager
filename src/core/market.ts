export type MarketSource = 'anthropic' | 'openai';

export interface MarketSkill {
  id: string;
  source: MarketSource;
  name: string;
  description: string;
  repository: string;
  revision: string;
  directory: string;
  requiresAdaptation: boolean;
  installed: boolean;
}
