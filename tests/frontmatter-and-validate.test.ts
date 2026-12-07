import { describe, expect, test } from 'vitest';
import { parseSkillDocument, renderSkillMarkdown } from '../src/core/frontmatter.js';
import {
  classifyMcpFailure,
  parseMcpImportJson,
  redactSensitiveRecord,
  validateAndNormalizeMcpInput,
} from '../src/core/mcp-validate.js';

describe('SKILL.md frontmatter parsing and rendering', () => {
  test('parses valid frontmatter with DSH fields and round-trips cleanly', () => {
    const markdown = renderSkillMarkdown({
      name: 'release-check',
      description: 'Verify build artifacts before cutting a release.',
      whenToUse: 'Use before running npm publish or tagging a release.',
      modelInvocable: false,
      userInvocable: true,
      content: '# Release Checklist\n\nRun `npm run verify`.',
    });

    const parsed = parseSkillDocument(markdown);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.name).toBe('release-check');
    expect(parsed.description).toBe('Verify build artifacts before cutting a release.');
    expect(parsed.whenToUse).toBe('Use before running npm publish or tagging a release.');
    expect(parsed.invocation.modelInvocable).toBe(false);
    expect(parsed.invocation.userInvocable).toBe(true);
    expect(parsed.body).toContain('# Release Checklist');
  });

  test('rejects missing frontmatter, legacy fields, missing description, and invalid names', () => {
    const noFm = parseSkillDocument('# Just markdown');
    expect(noFm.ok).toBe(false);
    if (!noFm.ok) expect(noFm.code).toBe('missing-frontmatter');

    const legacy = parseSkillDocument('---\nname: demo\ndescription: hi\nmodelInvocable: true\n---\nBody');
    expect(legacy.ok).toBe(false);
    if (!legacy.ok) expect(legacy.code).toBe('invalid-invocation');

    const badName = parseSkillDocument('---\nname: Bad_Name\ndescription: hi\n---\nBody');
    expect(badName.ok).toBe(false);
    if (!badName.ok) expect(badName.code).toBe('invalid-name');

    const missingDesc = parseSkillDocument('---\nname: demo\n---\nBody');
    expect(missingDesc.ok).toBe(false);
    if (!missingDesc.ok) expect(missingDesc.code).toBe('missing-fields');
  });
});

describe('MCP validation, redaction, failure classification, and JSON import', () => {
  test('validates Streamable HTTP and Stdio configs and preserves secrets on edit', () => {
    const http = validateAndNormalizeMcpInput({
      name: 'docs_mcp',
      transport: 'streamable-http',
      url: 'https://mcp.example.com/v1',
      headers: { Authorization: 'Bearer super-secret-token' },
    });
    expect(http.name).toBe('docs_mcp');
    expect(http.entry.transport).toBe('streamable-http');
    expect(http.entry.url).toBe('https://mcp.example.com/v1');

    // Editing with redacted placeholder preserves existing secret
    const redacted = redactSensitiveRecord(http.entry.headers);
    expect(redacted.Authorization).not.toContain('super-secret-token');

    const updated = validateAndNormalizeMcpInput(
      {
        name: 'docs_mcp',
        transport: 'streamable-http',
        url: 'https://mcp.example.com/v2',
        headers: { Authorization: redacted.Authorization },
      },
      http.entry,
    );
    expect(updated.entry.headers?.Authorization).toBe('Bearer super-secret-token');

    // Preserves DSH `${credential:...}` syntax without masking it
    const cred = redactSensitiveRecord({ Authorization: 'Bearer ${credential:github_token}' });
    expect(cred.Authorization).toBe('Bearer ${credential:github_token}');

    // Stdio config
    const stdio = validateAndNormalizeMcpInput({
      name: 'local-tool',
      transport: 'stdio',
      command: 'node',
      args: ['server.mjs', '--port', '0'],
      env: { API_KEY: 'secret-123' },
    });
    expect(stdio.entry.command).toBe('node');
    expect(stdio.entry.args).toEqual(['server.mjs', '--port', '0']);
  });

  test('rejects invalid server names and missing required transport fields', () => {
    expect(() =>
      validateAndNormalizeMcpInput({
        name: 'bad name!',
        transport: 'stdio',
        command: 'node',
      }),
    ).toThrow(/Invalid MCP server name/i);

    expect(() =>
      validateAndNormalizeMcpInput({
        name: 'http-no-url',
        transport: 'streamable-http',
        url: 'ftp://invalid.example.com',
      }),
    ).toThrow(/http:\/\/ or https:\/\//);

    expect(() =>
      validateAndNormalizeMcpInput({
        name: 'stdio-no-cmd',
        transport: 'stdio',
        command: '',
      }),
    ).toThrow(/command/i);
  });

  test('classifies common MCP transport/auth/process failure categories', () => {
    expect(classifyMcpFailure('HTTP 401 Unauthorized')).toBe('auth');
    expect(classifyMcpFailure('Request timed out after 10000ms')).toBe('timeout');
    expect(classifyMcpFailure('connect ECONNREFUSED 127.0.0.1:3425')).toBe('connection-refused');
    expect(classifyMcpFailure('spawn npx ENOENT')).toBe('command-not-found');
    expect(classifyMcpFailure('Invalid JSON-RPC response payload')).toBe('protocol');
    expect(classifyMcpFailure('child process stayed open', 'cleanup')).toBe('cleanup');
  });

  test('imports standard mcpServers JSON snippets for both HTTP and Stdio', () => {
    const imported = parseMcpImportJson(
      JSON.stringify({
        mcpServers: {
          magpie: {
            url: 'http://127.0.0.1:3425/mcp/magpie/hub/dsh',
            headers: { 'X-Client': 'dsh' },
          },
          filesystem: {
            command: 'npx',
            args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'],
            env: { LOG_LEVEL: 'info' },
          },
        },
      }),
    );

    expect(imported).toHaveLength(2);
    expect(imported[0]).toMatchObject({
      name: 'magpie',
      transport: 'streamable-http',
      url: 'http://127.0.0.1:3425/mcp/magpie/hub/dsh',
    });
    expect(imported[1]).toMatchObject({
      name: 'filesystem',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'],
    });
  });
});
