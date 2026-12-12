export type MarketSource = 'awesome-dsh-skills' | `github:${string}`;

export interface MarketRepository {
  id: `github:${string}`;
  repository: string;
  directory: string;
  revision: string;
  skills: string[];
}

export const AWESOME_DSH_SKILLS_REPO = 'yzfly/awesome-dsh-skills';
export const AWESOME_DSH_SKILLS_ENDPOINTS = [
  'https://cdn.jsdelivr.net/gh/yzfly/awesome-dsh-skills@main/data/skills.json',
  'https://raw.githubusercontent.com/yzfly/awesome-dsh-skills/main/data/skills.json',
  'https://api.github.com/repos/yzfly/awesome-dsh-skills/contents/data/skills.json',
] as const;

export const MAX_MARKET_SOURCES = 12;
export const MAX_SOURCE_SKILLS = 200;
export const DEFAULT_MARKET_PAGE_SIZE = 20;
export const MAX_MARKET_PAGE_SIZE = 50;
const SKILL_FOLDER = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REPOSITORY = /^[a-z0-9](?:[a-z0-9-]{0,38})\/[a-z0-9._-]{1,100}$/i;
const GIT_BRANCH = /^[A-Za-z0-9._/-]{1,120}$/;

export function githubRepository(input: string): string | undefined {
  const value = input.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/i, '');
  if (!REPOSITORY.test(value) || /^\.{1,2}$/.test(value.split('/')[1])) return undefined;
  return value.toLowerCase();
}

export function repositoryDirectory(value: string): string | undefined {
  const clean = value.trim().replace(/^\/+|\/+$/g, '');
  if (
    clean.length > 240 ||
    (clean !== '' &&
      !clean
        .split('/')
        .every((part) => /^[\p{L}\p{N}._ -]{1,100}$/u.test(part) && !/[. ]$/.test(part) && part.toLowerCase() !== '.git'))
  ) {
    return undefined;
  }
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
      typeof repository !== 'string' ||
      githubRepository(repository) !== repository ||
      typeof directory !== 'string' ||
      repositoryDirectory(directory) !== directory ||
      typeof revision !== 'string' ||
      !/^[a-f0-9]{40}$/.test(revision) ||
      !Array.isArray(skills)
    ) {
      continue;
    }
    const validSkills = [
      ...new Set(
        skills.filter(
          (skill): skill is string =>
            typeof skill === 'string' &&
            (skill === ''
              ? directory === '' && isMarketSkillDirectory(marketSkillName(repository, skill))
              : isMarketSkillDirectory(skill) && (directory === '' || skill === directory || skill.startsWith(`${directory}/`))),
        ),
      ),
    ].slice(0, MAX_SOURCE_SKILLS);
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
  branch?: string;
  directory: string;
  stars?: number;
  topics?: string[];
  requiresAdaptation: boolean;
  installed: boolean;
}

export type MarketCatalogEntry = Omit<MarketSkill, 'installed'>;

export interface MarketSkillListQuery {
  page?: number;
  pageSize?: number;
  source?: string;
  query?: string;
  refresh?: boolean;
}

export interface MarketSkillPageResponse {
  items: MarketSkill[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface RawAwesomeDshSkillRepo {
  repo?: unknown;
  description?: unknown;
  stars?: unknown;
  topics?: unknown;
  default_branch?: unknown;
  verified?: unknown;
  skill_files?: unknown;
}

/**
 * Parse the upstream `yzfly/awesome-dsh-skills` `data/skills.json` array into
 * normalized market skill entries (verified repositories with `SKILL.md` paths).
 */
export function parseAwesomeDshSkillsCatalog(raw: unknown): MarketCatalogEntry[] {
  if (!Array.isArray(raw)) throw new Error('Invalid awesome-dsh-skills catalog format.');

  const repos: Array<{
    repository: string;
    description: string;
    stars: number;
    branch: string;
    topics: string[];
    skillFiles: string[];
  }> = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as RawAwesomeDshSkillRepo;
    if (record.verified !== 'yes') continue;
    if (typeof record.repo !== 'string') continue;
    const repository = githubRepository(record.repo);
    if (!repository) continue;
    if (!Array.isArray(record.skill_files) || record.skill_files.length === 0) continue;

    const skillFiles = record.skill_files.filter((file): file is string => typeof file === 'string');
    if (skillFiles.length === 0) continue;

    const rawBranch = typeof record.default_branch === 'string' ? record.default_branch.trim() : '';
    const branch = rawBranch && GIT_BRANCH.test(rawBranch) && !rawBranch.includes('..') ? rawBranch : 'main';
    const stars =
      typeof record.stars === 'number' && Number.isFinite(record.stars) && record.stars >= 0
        ? Math.floor(record.stars)
        : 0;
    const description = typeof record.description === 'string' ? record.description.trim() : '';
    const topics = Array.isArray(record.topics)
      ? record.topics.filter((topic): topic is string => typeof topic === 'string' && topic.trim().length > 0).slice(0, 8)
      : [];

    repos.push({ repository, description, stars, branch, topics, skillFiles });
  }

  repos.sort((a, b) => b.stars - a.stars);

  const seen = new Set<string>();
  const entries: MarketCatalogEntry[] = [];

  for (const repo of repos) {
    for (const file of repo.skillFiles) {
      let directory: string;
      let name: string;

      if (file === 'SKILL.md') {
        directory = '';
        name = marketSkillName(repo.repository, '').toLowerCase();
      } else if (file.endsWith('/SKILL.md')) {
        directory = file.slice(0, -'/SKILL.md'.length);
        if (!isMarketSkillDirectory(directory)) continue;
        name = marketSkillName(repo.repository, directory);
      } else {
        continue;
      }

      const id = `awesome-dsh-skills:${repo.repository}/${directory}`;
      if (seen.has(id)) continue;
      seen.add(id);

      entries.push({
        id,
        source: 'awesome-dsh-skills',
        name,
        description: repo.description,
        repository: repo.repository,
        revision: '',
        branch: repo.branch,
        directory,
        stars: repo.stars,
        ...(repo.topics.length > 0 ? { topics: repo.topics } : {}),
        requiresAdaptation: false,
      });
    }
  }

  return entries;
}
