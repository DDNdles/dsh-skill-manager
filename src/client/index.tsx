import React from 'react';
import { IconGlobeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import de from '../../locale/de.json' with { type: 'json' };
import en from '../../locale/en.json' with { type: 'json' };
import es from '../../locale/es.json' with { type: 'json' };
import fr from '../../locale/fr.json' with { type: 'json' };
import ja from '../../locale/ja.json' with { type: 'json' };
import pt from '../../locale/pt.json' with { type: 'json' };
import ru from '../../locale/ru.json' with { type: 'json' };
import zh from '../../locale/zh.json' with { type: 'json' };
import { flattenDictionary } from './locale.js';
import { McpSettingsPage } from './McpSettingsPage.js';
import { SkillsSettingsPage } from './SkillsSettingsPage.js';
import { SkillMarketPage } from './SkillMarketPage.js';
import { SKILL_MANAGER_CSS } from './styles.js';

export { RemoteCallError, rpc } from './rpc.js';

const NS = 'dsh-skill-manager';
const SKILLS_SECTION_ID = 'dsh-skill-manager-skills';
const MARKET_SECTION_ID = 'dsh-skill-manager-market';
const MCP_SECTION_ID = 'dsh-skill-manager-mcp';
const COMMAND_NAME = 'skill-manager';

type Translator = (key: string, params?: Record<string, unknown>) => string;

export function SkillsNavIcon({ size }: { size?: number }) {
  const s = size ?? 16;
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0, transform: 'translateY(1px)' }}
    >
      <g transform="translate(0.15 0)">
        <path d="M8.5 13.75H4a1.5 1.5 0 0 1-1.5-1.5v-8.5A1.5 1.5 0 0 1 4 2.25h6.5A1.5 1.5 0 0 1 12 3.75V8.4" />
        <path d="M5.25 5.65h4.25M5.25 8.4h2.6" />
        <path
          d="M11.6 9.4c.18 1.38.92 2.12 2.3 2.3-1.38.18-2.12.92-2.3 2.3-.18-1.38-.92-2.12-2.3-2.3 1.38-.18 2.12-.92 2.3-2.3Z"
          fill="currentColor"
          stroke="none"
        />
      </g>
    </svg>
  );
}

export function McpNavIcon({ size }: { size?: number }) {
  const s = size ?? 16;
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0, transform: 'translateY(1px)' }}
    >
      <path d="M6.2 2.2v2.6M9.8 2.2v2.6" />
      <path d="M4.2 4.8h7.6v2.1a3.8 3.8 0 0 1-7.6 0V4.8Z" />
      <path d="M8 10.7v3.1" />
    </svg>
  );
}

function matchesCommandLabel(label: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return false;
  const haystack = label.toLowerCase();
  if (haystack.includes(needle)) return true;
  let at = 0;
  for (const ch of needle) {
    const found = haystack.indexOf(ch, at);
    if (found < 0) return false;
    at = found + 1;
  }
  return true;
}

function registerCommandFace(ctx: any, t: Translator): void {
  if (typeof ctx?.inject !== 'function') return;
  ctx.inject(['commandUi'], (scope: any) => {
    const commandUi = scope?.commandUi ?? scope?.get?.('commandUi');
    if (!commandUi || typeof commandUi.candidates !== 'function') return;
    const ownDesc = Object.getOwnPropertyDescriptor(commandUi, 'candidates');
    const proto = Object.getPrototypeOf(commandUi);
    const original = ownDesc ? ownDesc.value : proto?.candidates ?? commandUi.candidates;
    if (typeof original !== 'function') return;

    let disposed = false;
    const decorate = (row: any) => ({
      ...row,
      label: t('command.label'),
      description: t('command.description'),
      icon: SkillsNavIcon,
    });

    const wrapped = async function (this: any, session: any, req: any) {
      const rows = await original.call(this, session, req);
      if (disposed || !Array.isArray(rows)) return rows;

      let matched = false;
      const next = rows.map((row: any) => {
        if (row?.name !== COMMAND_NAME) return row;
        matched = true;
        return decorate(row);
      });
      if (matched) return next;

      const query = typeof req?.query === 'string' ? req.query : '';
      const label = t('command.label');
      if (!query || !matchesCommandLabel(label, query)) return next;

      const sessionId = typeof session?.sessionId === 'string' ? session.sessionId : '';
      const descriptor = sessionId ? this?.directory?.resolve?.(sessionId, COMMAND_NAME) : undefined;
      if (!descriptor) return next;
      if (req?.position !== 'leading' && descriptor.input !== undefined) return next;

      return [
        ...next,
        decorate({
          name: descriptor.name,
          description: descriptor.description,
          ...(descriptor.input !== undefined ? { hint: descriptor.input.hint } : {}),
        }),
      ];
    };

    scope.effect(() => {
      commandUi.candidates = wrapped;
      return () => {
        disposed = true;
        const currentDesc = Object.getOwnPropertyDescriptor(commandUi, 'candidates');
        if (currentDesc?.value === wrapped) {
          if (ownDesc) Object.defineProperty(commandUi, 'candidates', ownDesc);
          else delete commandUi.candidates;
        }
      };
    });
  });
}

export const inject = ['connection', 'locale', 'slots'];

export function apply(ctx: any) {
  ctx.effect(() =>
    ctx.locale.register(NS, {
      de: flattenDictionary(de),
      en: flattenDictionary(en),
      es: flattenDictionary(es),
      fr: flattenDictionary(fr),
      ja: flattenDictionary(ja),
      pt: flattenDictionary(pt),
      ru: flattenDictionary(ru),
      zh: flattenDictionary(zh),
    }),
  );
  const t = ctx.locale.bind(NS);

  ctx.effect(() => {
    const style = document.createElement('style');
    style.dataset.plugin = NS;
    style.textContent = SKILL_MANAGER_CSS;
    document.head.append(style);
    return () => style.remove();
  });

  ctx.effect(() =>
    ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section',
      id: MARKET_SECTION_ID,
      order: -1000,
      label: () => t('market.title'),
      locale: NS,
      inject: () => ({ ctx, t }),
    }, SkillMarketPage)),
  );
  ctx.effect(() =>
    ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
      name: 'settings.section.icon',
      id: MARKET_SECTION_ID,
      locale: NS,
    }, ({ size }: any) => <IconGlobeOutlineRegular size={size ?? 16} />)),
  );

  // Settings Page 1: Skills (global + per-workspace management)
  ctx.effect(() =>
    ctx.slots.inject('settings.section', () =>
      ctx.slots.register(
        {
          name: 'settings.section',
          id: SKILLS_SECTION_ID,
          order: 24,
          label: () => t('settings.skillsNav'),
          locale: NS,
          inject: () => ({ ctx, t }),
        },
        SkillsSettingsPage,
      ),
    ),
  );
  ctx.effect(() =>
    ctx.slots.inject('settings.section.icon', () =>
      ctx.slots.register(
        {
          name: 'settings.section.icon',
          id: SKILLS_SECTION_ID,
          locale: NS,
        },
        ({ size }: any) => <SkillsNavIcon size={size ?? 16} />,
      ),
    ),
  );

  // Settings Page 2: MCP Servers (management + connectivity probe)
  ctx.effect(() =>
    ctx.slots.inject('settings.section', () =>
      ctx.slots.register(
        {
          name: 'settings.section',
          id: MCP_SECTION_ID,
          order: 25,
          label: () => t('settings.mcpNav'),
          locale: NS,
          inject: () => ({ ctx, t }),
        },
        McpSettingsPage,
      ),
    ),
  );
  ctx.effect(() =>
    ctx.slots.inject('settings.section.icon', () =>
      ctx.slots.register(
        {
          name: 'settings.section.icon',
          id: MCP_SECTION_ID,
          locale: NS,
        },
        ({ size }: any) => <McpNavIcon size={size ?? 16} />,
      ),
    ),
  );

  registerCommandFace(ctx, t);
}
