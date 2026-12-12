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

const SOURCES = {
  anthropic: { repository: 'anthropics/skills', revision: 'c82f95bc9d46711013adb11f692bcd915f559ce0' },
  openai: { repository: 'openai/plugins', revision: '31d70cc1dabdeb08f4e12e9b2209de4d262e7f96' },
} satisfies Record<MarketSource, { repository: string; revision: string }>;

const PICKS = [
  ['anthropic', 'skills/doc-coauthoring', 'Structured co-writing and review for documentation, proposals, and technical specs.', false],
  ['anthropic', 'skills/pdf', 'Read, create, and process PDFs with command-line and Python tools.', false],
  ['anthropic', 'skills/skill-creator', 'Create skills and evaluate their quality. Some evaluation steps use Claude tooling.', true],
  ['openai', 'plugins/build-web-apps/skills/react-best-practices', 'React and Next.js performance rules from Vercel Engineering.', false],
  ['openai', 'plugins/build-web-apps/skills/frontend-testing-debugging', 'Visual QA and browser-based debugging; adapt the browser tooling to DSH.', true],
  ['openai', 'plugins/build-web-data-visualization/skills/reports-pdfs-and-slide-automation', 'Lay out reports, package charts, and automate PDF or slide exports.', true],
] as const;

export const MARKET_CATALOG: readonly Omit<MarketSkill, 'installed'>[] = PICKS.map(
  ([source, directory, description, requiresAdaptation]) => {
    const name = directory.split('/').at(-1)!;
    return { id: `${source}:${name}`, source, name, directory, description, requiresAdaptation, ...SOURCES[source] };
  },
);
