import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const jsFiles = [];
function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'tests' || ent.name.startsWith('.')) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full);
    else if (ent.name.endsWith('.js')) jsFiles.push(full);
  }
}
walk(rootDir);
jsFiles.sort();

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test(`1. All ${jsFiles.length} ESM modules pass node --check`, () => {
  assert.ok(jsFiles.length >= 17, `expected >= 17 JS modules, got ${jsFiles.length}`);
  for (const f of jsFiles) {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  }
});

test('2. core/knowledge-access.js has ZERO imports (zero reverse dependencies)', () => {
  const kaSrc = fs.readFileSync(path.join(rootDir, 'core/knowledge-access.js'), 'utf8');
  const importMatches = kaSrc.match(/^\s*import\s+/gm) || [];
  assert.equal(importMatches.length, 0, 'core/knowledge-access.js MUST have zero imports');
});

test('3. Cross-module import/export symbol alignment & ZERO circular dependencies', () => {
  const exportsMap = new Map();
  const graph = new Map();

  for (const f of jsFiles) {
    const src = fs.readFileSync(f, 'utf8');
    const exps = new Set();
    for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) {
      exps.add(m[1]);
    }
    for (const m of src.matchAll(/export\s*\{([^}]+)\}(?:\s*from\s*['"][^'"]+['"])?/g)) {
      for (const part of m[1].split(',')) {
        const cleanPart = part.trim();
        if (!cleanPart) continue;
        const asMatch = cleanPart.match(/\bas\s+([A-Za-z_$][\w$]*)/);
        exps.add(asMatch ? asMatch[1] : cleanPart.split(/\s+/)[0]);
      }
    }
    exportsMap.set(f, exps);
    graph.set(f, []);
  }

  for (const f of jsFiles) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"](\.[^'"]+)['"]/g)) {
      const target = path.resolve(path.dirname(f), m[2]);
      assert.ok(exportsMap.has(target), `broken import target ${m[2]} in ${path.relative(rootDir, f)}`);
      graph.get(f).push(target);
      const targetExps = exportsMap.get(target);
      for (const part of m[1].split(',')) {
        const cleanPart = part.trim();
        if (!cleanPart) continue;
        const orig = cleanPart.split(/\s+as\s+/)[0].trim();
        assert.ok(targetExps.has(orig), `missing export "${orig}" from ${m[2]} imported by ${path.relative(rootDir, f)}`);
      }
    }
  }

  // DFS cycle detection
  const state = new Map(); // 0=unvisited, 1=visiting, 2=visited
  const stack = [];
  function dfs(node) {
    state.set(node, 1);
    stack.push(path.relative(rootDir, node));
    for (const nxt of (graph.get(node) || [])) {
      const st = state.get(nxt) || 0;
      if (st === 1) {
        throw new Error(`Circular dependency detected: ${[...stack, path.relative(rootDir, nxt)].join(' -> ')}`);
      }
      if (st === 0) dfs(nxt);
    }
    stack.pop();
    state.set(node, 2);
  }
  for (const f of jsFiles) {
    if ((state.get(f) || 0) === 0) dfs(f);
  }
});

test('4. manifest.json does NOT register tests/ and CSS braces are balanced', () => {
  const mf = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
  assert.ok(!JSON.stringify(mf).includes('tests/'), 'manifest.json must NOT register tests/');
  const css = fs.readFileSync(path.join(rootDir, 'style.css'), 'utf8');
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, 'style.css braces must balance');
});

console.log(`\nstatic-integrity.test.mjs: ${passed}/${passed} passed.`);
