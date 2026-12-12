export type MarketSource = 'anthropic' | 'openai' | `github:${string}`;

export interface MarketRepository {
  id: `github:${string}`;
  repository: string;
  directory: string;
  revision: string;
  skills: string[];
}

export const MAX_MARKET_SOURCES = 12;
export const MAX_SOURCE_SKILLS = 200;
const SKILL_FOLDER = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REPOSITORY = /^[a-z0-9](?:[a-z0-9-]{0,38})\/[a-z0-9._-]{1,100}$/i;

export function githubRepository(input: string): string | undefined {
  const value = input.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/i, '');
  if (!REPOSITORY.test(value) || /^\.{1,2}$/.test(value.split('/')[1])) return undefined;
  return value.toLowerCase();
}

export function repositoryDirectory(value: string): string | undefined {
  const clean = value.trim().replace(/^\/+|\/+$/g, '');
  if (clean.length > 240 || (clean !== '' && !clean.split('/').every((part) =>
    /^[\p{L}\p{N}._ -]{1,100}$/u.test(part) &&
    !/[. ]$/.test(part) && part.toLowerCase() !== '.git'))) return undefined;
  return clean;
}

export function isMarketSkillDirectory(directory: string): boolean {
  const name = directory.split('/').at(-1)!;
  return directory !== '' && repositoryDirectory(directory) === directory && name.length <= 64 && SKILL_FOLDER.test(name);
}

export function marketSkillName(repository: string, directory: string): string {
  return (directory || repository).split('/').at(-1)!;
}

export function repositorySourceId(repository: string, directory: string): MarketRepository['id'] {
  return `github:${repository}:${directory}`;
}

export function sanitizeMarketRepositories(raw: unknown): MarketRepository[] {
  if (!Array.isArray(raw)) return [];
  const sources = new Map<string, MarketRepository>();
  for (const value of raw) {
    if (!value || typeof value !== 'object') continue;
    const { repository, directory, revision, skills } = value as Partial<MarketRepository>;
    if (
      typeof repository !== 'string' || githubRepository(repository) !== repository ||
      typeof directory !== 'string' || repositoryDirectory(directory) !== directory ||
      typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision) ||
      !Array.isArray(skills)
    ) continue;
    const validSkills = [...new Set(skills.filter((skill): skill is string =>
      typeof skill === 'string' &&
      (skill === '' ? directory === '' && isMarketSkillDirectory(marketSkillName(repository, skill)) :
        isMarketSkillDirectory(skill) && (directory === '' || skill === directory || skill.startsWith(`${directory}/`))),
    ))].slice(0, MAX_SOURCE_SKILLS);
    if (!validSkills.length) continue;
    const id = repositorySourceId(repository, directory);
    sources.set(id, { id, repository, directory, revision, skills: validSkills });
    if (sources.size >= MAX_MARKET_SOURCES) break;
  }
  return [...sources.values()];
}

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
