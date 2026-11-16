import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * BDD runner that refuses to pass when nothing ran.
 *
 * Issue #18 / invariant I1: `cucumber-js` exits **0** when it parses zero
 * scenarios. Combined with features living in `tests/bdd/features` while
 * cucumber's default path is `features/`, `pnpm test:bdd` reported success
 * forever:
 *
 *   $ pnpm --filter @partspeddle/auth-service test:bdd
 *   0 scenarios
 *   0 steps
 *   $ echo $?
 *   0
 *
 * Note the distinction that makes this guard necessary:
 *
 *   - features found, steps undefined  -> cucumber exits 1  (already safe)
 *   - no features matched at all       -> cucumber exits 0  (the defect)
 *
 * So the only condition this wrapper adds is "zero scenarios is a failure".
 * Everything else is cucumber's own verdict, passed through untouched.
 */

export interface RunBddOptions {
  /** Directory cucumber runs in; feature and step paths are resolved from here. */
  cwd: string;
  /** Feature paths/globs, passed positionally (v10 has no `--paths` flag). */
  featurePaths: string[];
  /** Step definition directories, passed via `--import`. */
  importPaths?: string[];
}

export interface RunBddResult {
  /** Scenarios cucumber actually parsed. Zero is the failure this wrapper adds. */
  scenarios: number;
  /** Cucumber's own exit code, before the zero-scenario guard. */
  cucumberExitCode: number;
  /** Process exit code the caller should propagate. */
  exitCode: number;
  /** Why the code is what it is; surfaced in the CLI output. */
  reason: string;
  /** Combined stdout/stderr, for diagnostics in test failures. */
  output: string;
}

/**
 * Resolve cucumber's CLI entry.
 *
 * `@cucumber/cucumber/bin/cucumber.js` is not in the package's `exports`, so it
 * cannot be `require.resolve`d directly; the package.json can, and the bin sits
 * next to it.
 */
export function cucumberBin(): string {
  const requireFromHere = createRequire(import.meta.url);
  const pkg = requireFromHere.resolve('@cucumber/cucumber/package.json');
  return join(dirname(pkg), 'bin', 'cucumber.js');
}

/** Count scenarios in cucumber's JSON report. Missing report means none ran. */
function countScenarios(reportPath: string): number {
  if (!existsSync(reportPath)) return 0;

  const features = JSON.parse(readFileSync(reportPath, 'utf8')) as Array<{
    elements?: Array<{ type?: string }>;
  }>;

  return features.reduce(
    (total, feature) =>
      total + (feature.elements ?? []).filter((element) => element.type === 'scenario').length,
    0,
  );
}

/**
 * How many `.feature` files a declared feature path actually reaches.
 *
 * A path that reaches nothing is the defect this wrapper already guards against
 * for scenarios, one level up: cucumber runs whatever it did find and exits 0,
 * so a directory that stops resolving drops whole feature files in silence.
 * That is not hypothetical — `../../docs/workflow/features` resolved on Linux
 * and not on macOS, and the run reported 12 scenarios where 18 were declared.
 */
export function countFeatureFiles(featurePath: string): number {
  if (!existsSync(featurePath)) return 0;
  if (statSync(featurePath).isFile()) return featurePath.endsWith('.feature') ? 1 : 0;
  let total = 0;
  for (const entry of readdirSync(featurePath, { withFileTypes: true })) {
    total += countFeatureFiles(join(featurePath, entry.name));
  }
  return total;
}

export function runBdd({ cwd, featurePaths, importPaths = [] }: RunBddOptions): RunBddResult {
  const workDir = mkdtempSync(join(tmpdir(), 'pp-bdd-'));
  const reportPath = join(workDir, 'report.json');

  try {
    // A declared path that reaches no feature file would let cucumber run a
    // subset of the suite and exit 0. Refuse, rather than report a green subset.
    const unreachable = featurePaths.filter(
      (featurePath) => countFeatureFiles(resolve(cwd, featurePath)) === 0,
    );
    // Only a *partial* loss is refused here. If every path is unreachable,
    // cucumber parses zero scenarios and the zero-scenario guard below reports
    // it already — one refusal, one message, and its existing test stays honest.
    if (unreachable.length > 0 && unreachable.length < featurePaths.length) {
      return {
        scenarios: 0,
        cucumberExitCode: 1,
        exitCode: 1,
        reason:
          `feature path(s) reached no .feature files: ${unreachable.join(', ')} — ` +
          'cucumber would have run the remainder and exited 0',
        output: '',
      };
    }
    // `--import tsx` lets cucumber load .ts step definitions that import src/*.ts
    // directly, so the BDD suite exercises the same modules production runs.
    const args = [
      '--import',
      'tsx',
      cucumberBin(),
      ...featurePaths,
      '--format',
      `json:${reportPath}`,
    ];
    for (const importPath of importPaths) {
      args.push('--import', importPath);
    }

    const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    const scenarios = countScenarios(reportPath);
    const cucumberExit = result.status ?? 1;

    // The whole point of this wrapper. A run that parsed nothing proves nothing,
    // regardless of what cucumber's own exit code says.
    if (scenarios === 0) {
      return {
        scenarios,
        cucumberExitCode: cucumberExit,
        exitCode: 1,
        reason:
          'no scenarios were parsed — cucumber exits 0 in this case, so this run would ' +
          'otherwise report success while testing nothing',
        output,
      };
    }

    return {
      scenarios,
      cucumberExitCode: cucumberExit,
      exitCode: cucumberExit,
      reason: cucumberExit === 0 ? `${scenarios} scenario(s) passed` : 'cucumber reported failures',
      output,
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/* ── CLI ─────────────────────────────────────────────────────────────────────
 * `pnpm test:bdd` runs this file. Defaults point at where the features and
 * steps actually live, which is the other half of the fix: the old script ran
 * cucumber's default `features/` path and matched nothing.
 */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Absolute paths on purpose. A leading `..` inside a path cucumber has to
  // match is not reliable across hosts (it resolved here and not on macOS), and
  // a relative path also silently depends on which directory the package
  // manager picked as cwd.
  const scriptDir = dirname(fileURLToPath(import.meta.url)); // services/auth-service/scripts
  const pkgRoot = resolve(scriptDir, '..'); // services/auth-service
  const repoRoot = resolve(pkgRoot, '../..');
  const result = runBdd({
    cwd: process.cwd(),
    featurePaths: [
      resolve(pkgRoot, 'tests/bdd/features'),
      resolve(repoRoot, 'docs/workflow/features'),
    ],
    importPaths: [
      resolve(pkgRoot, 'tests/bdd/steps/**/*.ts'),
      resolve(pkgRoot, 'tests/bdd/workflow-steps/**/*.ts'),
    ],
  });

  process.stdout.write(result.output);

  if (result.exitCode !== 0) {
    process.stderr.write(`\n✖ BDD: ${result.reason}\n`);
  } else {
    process.stdout.write(`✔ BDD: ${result.reason}\n`);
  }

  process.exit(result.exitCode);
}
