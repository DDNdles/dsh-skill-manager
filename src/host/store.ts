import fs from 'node:fs';
import path from 'node:path';
import { EMPTY_STATE, sanitizeState } from '../core/policy.js';
import type { SkillManagerState } from '../core/types.js';

const STATE_FILE_NAME = 'state.json';

export class SkillManagerStore {
  private readonly filePath: string | null;
  private state: SkillManagerState;

  constructor(dataDir: string) {
    if (!dataDir || dataDir === ':memory:') {
      this.filePath = null;
      this.state = structuredClone(EMPTY_STATE);
      return;
    }
    this.filePath = path.join(dataDir, STATE_FILE_NAME);
    this.state = this.loadFromDisk();
  }

  getState(): SkillManagerState {
    return this.state;
  }

  update(mutator: (current: SkillManagerState) => SkillManagerState): SkillManagerState {
    const next = sanitizeState(mutator(this.state));
    this.state = next;
    this.saveToDisk(next);
    return this.state;
  }

  private loadFromDisk(): SkillManagerState {
    if (!this.filePath) return structuredClone(EMPTY_STATE);
    try {
      if (!fs.existsSync(this.filePath)) return structuredClone(EMPTY_STATE);
      const raw = fs.readFileSync(this.filePath, 'utf8');
      return sanitizeState(JSON.parse(raw));
    } catch {
      return structuredClone(EMPTY_STATE);
    }
  }

  private saveToDisk(state: SkillManagerState): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const serialized = `${JSON.stringify(state, null, 2)}\n`;
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    try {
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Fallback for Windows transient rename locks.
      fs.writeFileSync(this.filePath, serialized, { encoding: 'utf8', mode: 0o600 });
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch {
        // Ignore cleanup failure.
      }
    }
  }
}
