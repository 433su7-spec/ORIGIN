import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(testsDir, '..');

const suites = readdirSync(testsDir)
  .filter(f => f.endsWith('.test.mjs'))
  .sort();

if (!suites.length) {
  console.error('No *.test.mjs suites found in tests/');
  process.exit(1);
}

let totalSuites = 0;
let passedSuites = 0;
let totalCases = 0;
const failures = [];

for (const file of suites) {
  totalSuites += 1;
  const fullPath = path.join(testsDir, file);
  console.log(`\n=== Running tests/${file} ===`);
  const res = spawnSync(process.execPath, [fullPath], {
    cwd: rootDir,
    encoding: 'utf-8',
    stdio: 'pipe',
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  const passMatches = (res.stdout || '').match(/^PASS:/gm);
  const suiteCases = passMatches ? passMatches.length : 0;
  totalCases += suiteCases;
  if (res.status === 0) {
    passedSuites += 1;
  } else {
    failures.push({ file, status: res.status });
  }
}

console.log(`\n========================================`);
console.log(`ORIGIN Test Runner Summary: ${passedSuites}/${totalSuites} suites passed (${totalCases} test cases).`);
console.log(`========================================`);

if (failures.length) {
  for (const f of failures) {
    console.error(`FAILED SUITE: tests/${f.file} (exit code ${f.status})`);
  }
  process.exit(1);
}
