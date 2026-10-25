import { defineConfig } from 'vitest/config';

// Builders' git worktrees live under .claude/worktrees; only this checkout's tests run.
export default defineConfig({ test: { include: ['tests/**/*.test.ts'] } });
