import { uid, now } from './store.js';

export function createWorkflowRun(w, name, trigger = 'manual') {
  const run = {
    id: uid('run'),
    name: String(name || 'workflow'),
    trigger,
    tick: w?.tick ?? 0,
    startedAt: now(),
    finishedAt: null,
    status: 'running',
    nodes: [],
  };
  if (w) {
    w.workflowRuns ||= [];
    w.workflowRuns.unshift(run);
    if (w.workflowRuns.length > 25) w.workflowRuns.length = 25;
  }
  return run;
}

export async function runNode(run, key, label, fn, inputSummary = '') {
  const node = {
    key,
    label,
    status: 'running',
    startedAt: now(),
    durationMs: 0,
    inputSummary: String(inputSummary || '').slice(0, 400),
    outputSummary: '',
    error: '',
  };
  run.nodes.push(node);
  const t0 = Date.now();
  try {
    const out = await fn();
    node.durationMs = Date.now() - t0;
    node.status = 'completed';
    if (typeof out?.__summary === 'string') node.outputSummary = out.__summary.slice(0, 500);
    else if (out && typeof out === 'object') node.outputSummary = JSON.stringify(out).slice(0, 300);
    else node.outputSummary = String(out ?? 'OK').slice(0, 300);
    return out;
  } catch (e) {
    node.durationMs = Date.now() - t0;
    node.status = 'failed';
    node.error = String(e?.message || e).slice(0, 500);
    throw e;
  }
}

export function finishWorkflowRun(run, status = 'completed', summary = '') {
  run.status = status;
  run.finishedAt = now();
  if (summary) run.summary = String(summary).slice(0, 400);
  return run;
}
