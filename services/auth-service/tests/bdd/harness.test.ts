import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { runBdd } from '../../scripts/bdd-run';

/**
 * Issue #18, I1: `test:bdd` runs `cucumber-js`, which exits 0 when it parses
 * zero scenarios. With no step definitions bound, the command is permanently
 * green and measures nothing:
 *
 *   $ pnpm --filter @partspeddle/auth-service test:bdd
 *   0 scenarios
 *   $ echo $?
 *   0
 *
 * The runner wraps cucumber so that "nothing ran" is a failure. These tests are
 * the guard's own guard (R4): they must fail if the wrapper ever reports
 * success for a run that executed no scenarios.
 */

const FIXTURES = join(__dirname, 'fixtures');

describe('BDD runner refuses to pass on zero scenarios (Issue #18)', () => {
  it('fails when no feature files are matched at all', () => {
    // The real-mode reproduction: the fixture directory has an empty
    // `features/`, so cucumber parses nothing and exits 0.
    const result = runBdd({
      cwd: join(FIXTURES, 'no-features'),
      featurePaths: ['features'],
      importPaths: [],
    });

    expect(result.scenarios).toBe(0);
    // The whole point: cucumber itself exits 0 here; the wrapper must not.
    expect(result.cucumberExitCode).toBe(0);
    expect(result.exitCode).not.toBe(0);
    expect(result.reason).toMatch(/no scenarios/i);
  });

  it('passes when every scenario has bound steps', () => {
    const result = runBdd({
      cwd: join(FIXTURES, 'working'),
      featurePaths: ['features'],
      importPaths: ['steps'],
    });

    expect(result.scenarios).toBeGreaterThan(0);
    expect(result.cucumberExitCode).toBe(0);
    expect(result.exitCode).toBe(0);
  });

  it('propagates cucumber failure for a feature with undefined steps', () => {
    const result = runBdd({
      cwd: join(FIXTURES, 'working'),
      featurePaths: ['features'],
      importPaths: [],
    });

    expect(result.scenarios).toBeGreaterThan(0);
    expect(result.cucumberExitCode).not.toBe(0);
    expect(result.exitCode).toBe(result.cucumberExitCode);
  });
});
