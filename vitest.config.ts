import { defineConfig } from 'vitest/config';

// Builders' git worktrees live under .claude/worktrees; only this checkout's tests run.
// Tests load through tsx rather than vite's module runner: the same code at about a quarter less CPU.
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], execArgv: ['--import', 'tsx'], experimental: { viteModuleRunner: false } } });
