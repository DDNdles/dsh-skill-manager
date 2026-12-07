import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import type { SkillDiagnosticItem, SkillInvocationInfo } from './types.js';

export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidSkillName(name: string): boolean {
  return SKILL_NAME_PATTERN.test(name);
}

export interface ParsedSkillDocument {
  ok: true;
  name: string;
  description: string;
  whenToUse?: string;
  invocation: SkillInvocationInfo;
  metadata?: Record<string, unknown>;
  body: string;
}

export interface FailedSkillDocument {
  ok: false;
  code: SkillDiagnosticItem['code'];
  message: string;
}

export type SkillParseResult = ParsedSkillDocument | FailedSkillDocument;

function findClosingFrontmatter(raw: string, start: number): { start: number; bodyStart: number } | undefined {
  let lineStart = start;
  while (lineStart <= raw.length) {
    const nextNewline = raw.indexOf('\n', lineStart);
    const lineEnd = nextNewline < 0 ? raw.length : nextNewline;
    const line = raw.slice(lineStart, lineEnd).replace(/\r$/, '');
    if (line === '---') {
      return { start: lineStart, bodyStart: nextNewline < 0 ? raw.length : nextNewline + 1 };
    }
    if (nextNewline < 0) return undefined;
    lineStart = nextNewline + 1;
  }
  return undefined;
}

function parseFrontmatterBoolean(data: Record<string, unknown>, key: string): boolean | undefined {
  if (!Object.hasOwn(data, key)) return undefined;
  const value = data[key];
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1') return true;
  if (value === 0 || value === '0') return false;
  if (typeof value === 'string') {
    switch (value.toLowerCase()) {
      case 'true':
      case 'yes':
      case 'on':
        return true;
      case 'false':
      case 'no':
      case 'off':
        return false;
    }
  }
  throw new TypeError(`Frontmatter field "${key}" must be a boolean.`);
}

/**
 * Parse a DSH `SKILL.md` file matching `@deepseek-ai/dsh-skill-filesystem` rules,
 * returning structured diagnostics on failure (inspired by ZCode skill diagnostics).
 */
export function parseSkillDocument(raw: string): SkillParseResult {
  const firstLineEnd = raw.indexOf('\n');
  if (firstLineEnd < 0) {
    return { ok: false, code: 'missing-frontmatter', message: 'Missing YAML frontmatter block (---).' };
  }
  const firstLine = raw.slice(0, firstLineEnd).replace(/\r$/, '');
  if (firstLine !== '---') {
    return { ok: false, code: 'missing-frontmatter', message: 'File must start with YAML frontmatter delimiter "---".' };
  }
  const closing = findClosingFrontmatter(raw, firstLineEnd + 1);
  if (!closing) {
    return { ok: false, code: 'missing-frontmatter', message: 'Unclosed YAML frontmatter block (missing closing "---").' };
  }
  const yamlText = raw.slice(firstLineEnd + 1, closing.start);
  let parsed: unknown;
  try {
    parsed = parseYaml(yamlText);
  } catch (error) {
    return {
      ok: false,
      code: 'invalid-yaml',
      message: `Invalid YAML frontmatter: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, code: 'invalid-yaml', message: 'YAML frontmatter must be a key-value mapping.' };
  }
  const data = parsed as Record<string, unknown>;
  const name = typeof data.name === 'string' && data.name.trim().length > 0 ? data.name.trim() : undefined;
  const description =
    typeof data.description === 'string' && data.description.trim().length > 0 ? data.description.trim() : undefined;
  if (!name || !description) {
    return { ok: false, code: 'missing-fields', message: 'Frontmatter requires non-empty "name" and "description".' };
  }
  if (!isValidSkillName(name)) {
    return {
      ok: false,
      code: 'invalid-name',
      message: `Invalid skill name "${name}": must be kebab-case (a-z, 0-9, single hyphens).`,
    };
  }

  for (const [legacy, canonical] of [
    ['disableModelInvocation', 'disable-model-invocation'],
    ['modelInvocable', 'disable-model-invocation'],
    ['userInvocable', 'user-invocable'],
  ] as const) {
    if (Object.hasOwn(data, legacy)) {
      return {
        ok: false,
        code: 'invalid-invocation',
        message: `Frontmatter field "${legacy}" is unsupported; use "${canonical}".`,
      };
    }
  }

  let disableModelInvocation: boolean | undefined;
  let userInvocable: boolean | undefined;
  try {
    disableModelInvocation = parseFrontmatterBoolean(data, 'disable-model-invocation');
    userInvocable = parseFrontmatterBoolean(data, 'user-invocable');
  } catch (error) {
    return {
      ok: false,
      code: 'invalid-invocation',
      message: error instanceof Error ? error.message : String(error),
    };
  }

  const whenToUse = typeof data.whenToUse === 'string' && data.whenToUse.trim() ? data.whenToUse.trim() : undefined;
  const metadata =
    data.metadata && typeof data.metadata === 'object' && !Array.isArray(data.metadata)
      ? (data.metadata as Record<string, unknown>)
      : undefined;

  return {
    ok: true,
    name,
    description,
    ...(whenToUse ? { whenToUse } : {}),
    invocation: {
      modelInvocable: disableModelInvocation !== true,
      userInvocable: userInvocable !== false,
    },
    ...(metadata ? { metadata } : {}),
    body: raw.slice(closing.bodyStart).trim(),
  };
}

/** Generate a valid DSH `SKILL.md` file with YAML frontmatter. */
export function renderSkillMarkdown(input: {
  name: string;
  description: string;
  whenToUse?: string;
  content: string;
  modelInvocable?: boolean;
  userInvocable?: boolean;
}): string {
  const name = input.name.trim();
  const description = input.description.trim();
  if (!isValidSkillName(name)) {
    throw new Error(`Invalid skill name "${name}": use lowercase letters, digits, and hyphens (e.g. my-skill).`);
  }
  if (!description) {
    throw new Error('Skill description is required.');
  }
  const frontmatter: Record<string, unknown> = {
    name,
    description,
  };
  if (input.whenToUse?.trim()) {
    frontmatter.whenToUse = input.whenToUse.trim();
  }
  if (input.modelInvocable === false) {
    frontmatter['disable-model-invocation'] = true;
  }
  if (input.userInvocable === false) {
    frontmatter['user-invocable'] = false;
  }
  const yamlBlock = stringifyYaml(frontmatter).trimEnd();
  const body = input.content.trim() || `# ${name}\n\nDescribe the workflow and instructions for this skill here.`;
  return `---\n${yamlBlock}\n---\n\n${body}\n`;
}
