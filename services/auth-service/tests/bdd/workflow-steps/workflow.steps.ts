import { Given, Then, When } from '@cucumber/cucumber';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { strict as assert } from 'node:assert';
import { runBdd } from '../../../scripts/bdd-run';

// Exercise the real wrapper and workflow run block, not stand-in implementations.
// Cucumber runs from the auth-service directory.
const authDir = process.cwd();
const root = resolve(authDir, '../..');
const fixtures = resolve(authDir, 'tests/bdd/fixtures');
let featureDir = '';
let importPaths: string[] = [];
let prBody = '';
let dependency = '';
let exitCode: number | null = null;
let output = '';

function command(program: string, args: string[], options: { input?: string } = {}) {
  const result = spawnSync(program, args, { cwd: root, encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  return result;
}

function firstGuardRunBlock(): string {
  const lines = readFileSync(resolve(root, '.github/workflows/workflow-guard.yml'), 'utf8').split(
    '\n',
  );
  const start = lines.findIndex((line) => line.trim() === 'run: |');
  assert.notEqual(start, -1, 'workflow has no run block');
  const block: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && !line.startsWith('          ')) break;
    block.push(line.slice(10));
  }
  assert.ok(block.length > 0, 'workflow run block is empty');
  return block.join('\n');
}

Given('a package whose test:bdd matches no feature files', function () {
  featureDir = resolve(fixtures, 'no-features');
  importPaths = [];
});

Given('a package whose test:bdd matches a working feature', function () {
  featureDir = resolve(fixtures, 'working');
  importPaths = ['steps'];
});

When('the test:bdd script runs', function () {
  const result = runBdd({ cwd: featureDir, featurePaths: ['features'], importPaths });
  exitCode = result.exitCode;
  output = result.output;
});

Given('a pull request body with the no-close marker and no closing keyword', function () {
  prBody = 'References #7. This does not close any issue.';
});

Given('a pull request body without a closing decision', function () {
  prBody = 'References #7.';
});

When('the workflow guard evaluates it', function () {
  const result = spawnSync('bash', ['-c', firstGuardRunBlock()], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PR_BODY: prBody },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'workflow guard must remain advisory');
  output = `${result.stdout}${result.stderr}`;
});

Then('no missing-closing-keyword warning is emitted', function () {
  assert.doesNotMatch(output, /declares neither a closing keyword/);
});

Then('a missing-closing-keyword warning is emitted', function () {
  assert.match(output, /declares neither a closing keyword/);
});

Given('a merge commit that is not an ancestor of HEAD', function () {
  // Create an unreferenced merge object, never a branch or a working-tree change.
  const tree = command('git', ['rev-parse', 'HEAD^{tree}']);
  const head = command('git', ['rev-parse', 'HEAD']);
  assert.equal(tree.status, 0);
  assert.equal(head.status, 0);
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Workflow test',
    GIT_AUTHOR_EMAIL: 'workflow-test@example.invalid',
    GIT_COMMITTER_NAME: 'Workflow test',
    GIT_COMMITTER_EMAIL: 'workflow-test@example.invalid',
  };
  // Do not depend on HEAD^: GitHub Actions normally uses a shallow checkout.
  const other = spawnSync('git', ['commit-tree', tree.stdout.trim(), '-m', 'ancestry fixture'], {
    cwd: root,
    encoding: 'utf8',
    env,
  });
  if (other.error) throw other.error;
  assert.equal(other.status, 0, other.stderr);
  const merge = spawnSync(
    'git',
    [
      'commit-tree',
      tree.stdout.trim(),
      '-p',
      head.stdout.trim(),
      '-p',
      other.stdout.trim(),
      '-m',
      'ancestry negative control',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  if (merge.error) throw merge.error;
  assert.equal(merge.status, 0, merge.stderr);
  dependency = merge.stdout.trim();
});

Given('a commit that is an ancestor of HEAD', function () {
  const head = command('git', ['rev-parse', 'HEAD']);
  assert.equal(head.status, 0);
  dependency = head.stdout.trim();
});

When('the dependency predicate runs', function () {
  const result = command('git', ['merge-base', '--is-ancestor', dependency, 'HEAD']);
  exitCode = result.status;
  output = result.stderr;
});

Then('the exit code is non-zero', function () {
  assert.equal(exitCode, 1, `expected ordinary failure (1), got ${exitCode}: ${output}`);
});

Then('the exit code is zero', function () {
  assert.equal(exitCode, 0, `expected success, got ${exitCode}: ${output}`);
});
