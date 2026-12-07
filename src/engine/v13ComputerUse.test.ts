import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildComputerTaskPlan,
  cancelComputerUseTask,
  classifyComputerActionRisk,
  detectUnsupportedDesktopGoal,
  recoverInterruptedComputerTask,
  validateComputerTargetUrl,
  verifyComputerActionEffect,
} from './computerUseEngine';
import { detectToolRequirements } from './taskRouter';
import { parseVoiceCommand } from './voiceEngine';
import { ComputerSessionManager } from '../server/computerRuntime';

test('SSRF and protocol guard blocks local/metadata/file URLs and allows public HTTPS & sandbox targets', () => {
  assert.equal(validateComputerTargetUrl('http://127.0.0.1:3000').valid, false);
  assert.equal(validateComputerTargetUrl('http://localhost:8080/admin').valid, false);
  assert.equal(validateComputerTargetUrl('http://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validateComputerTargetUrl('http://192.168.1.10/').valid, false);
  assert.equal(validateComputerTargetUrl('file:///etc/passwd').valid, false);
  assert.equal(validateComputerTargetUrl('javascript:alert(1)').valid, false);
  assert.equal(validateComputerTargetUrl('https://user:pass@example.com').valid, false);
  assert.equal(validateComputerTargetUrl('sandbox://unknown-target').valid, false);

  const safeSandbox = validateComputerTargetUrl('sandbox://browser-form');
  assert.equal(safeSandbox.valid, true);
  assert.equal(safeSandbox.isSandbox, true);

  const safePublic = validateComputerTargetUrl('https://example.org/docs');
  assert.equal(safePublic.valid, true);
  assert.equal(safePublic.isSandbox, false);
});

test('Human approval gates trigger on all sensitive & irreversible action categories', () => {
  const del = classifyComputerActionRisk({ action: 'delete_file', filePath: 'notes.txt' });
  assert.equal(del.requiresApproval, true);
  assert.equal(del.approvalCategory, 'delete_file');

  const msg = classifyComputerActionRisk({ action: 'click', targetLabel: 'Send Email' });
  assert.equal(msg.requiresApproval, true);
  assert.equal(msg.approvalCategory, 'send_message');

  const pub = classifyComputerActionRisk({ action: 'click', targetLabel: 'Publish Release' });
  assert.equal(pub.requiresApproval, true);
  assert.equal(pub.approvalCategory, 'publish_content');

  const pay = classifyComputerActionRisk({ action: 'click', targetLabel: 'Buy & Checkout' });
  assert.equal(pay.requiresApproval, true);
  assert.equal(pay.approvalCategory, 'make_purchase');

  const sec = classifyComputerActionRisk({ action: 'click', targetLabel: 'Update Security Settings' });
  assert.equal(sec.requiresApproval, true);
  assert.equal(sec.approvalCategory, 'change_security_settings');

  const irrev = classifyComputerActionRisk({ action: 'click', targetLabel: 'Reset Cache' });
  assert.equal(irrev.requiresApproval, true);
  assert.equal(irrev.approvalCategory, 'irreversible_action');

  const safe = classifyComputerActionRisk({ action: 'click', targetLabel: 'Preview Draft' });
  assert.equal(safe.requiresApproval, false);
  assert.equal(safe.riskLevel, 'safe');
});

test('Honest unsupported desktop detection flags native desktop GUI workflows', () => {
  const msg = detectUnsupportedDesktopGoal('Open Adobe Photoshop on Windows Desktop and export layer');
  assert.ok(msg && msg.toLowerCase().includes('unsupported'));

  const plan = buildComputerTaskPlan({
    goal: 'Switch desktop window to WhatsApp Desktop and send message',
  });
  assert.equal(plan.targetEnvironment, 'native_desktop');
  assert.equal(plan.steps[0].action, 'unsupported_desktop');
  assert.equal(plan.steps[0].status, 'unsupported');
});

test('Computer task planner builds multi-step browser & file workflow with approval checkpoints', () => {
  const plan = buildComputerTaskPlan({
    goal: 'Open sandbox://checkout-approval-demo, type "V13 Release", scroll down, and click "Publish Release"',
    targetUrl: 'sandbox://checkout-approval-demo',
  });

  assert.equal(plan.targetEnvironment, 'browser');
  assert.ok(plan.steps.some((s) => s.action === 'navigate'));
  assert.ok(plan.steps.some((s) => s.action === 'inspect_ui'));
  assert.ok(plan.steps.some((s) => s.action === 'type' && s.textInput === 'V13 Release'));
  assert.ok(plan.steps.some((s) => s.action === 'scroll'));
  const publishStep = plan.steps.find((s) => s.action === 'click');
  assert.ok(publishStep);
  assert.equal(publishStep.requiresApproval, true);
  assert.equal(publishStep.approvalCategory, 'publish_content');
});

test('Effect verification and task recovery/cancellation invariants', () => {
  const verifiedDiff = verifyComputerActionEffect(
    { url: 'sandbox://browser-form', screenshotHash: 'hash-1', domSignature: 'dom-1', title: 'Form', elements: [] },
    { url: 'sandbox://browser-form', screenshotHash: 'hash-2', domSignature: 'dom-2', title: 'Form', elements: [] },
    'click'
  );
  assert.equal(verifiedDiff.verified, true);
  assert.equal(verifiedDiff.domChanged, true);

  const noDiff = verifyComputerActionEffect(
    { url: 'sandbox://browser-form', screenshotHash: 'hash-1', domSignature: 'dom-1', title: 'Form', elements: [] },
    { url: 'sandbox://browser-form', screenshotHash: 'hash-1', domSignature: 'dom-1', title: 'Form', elements: [] },
    'click'
  );
  assert.equal(noDiff.verified, false);

  const plan = buildComputerTaskPlan({
    goal: 'Open sandbox://browser-form and click "Save Note"',
  });
  const recovered = recoverInterruptedComputerTask({
    id: 'cu-1',
    goal: 'Test',
    targetEnvironment: 'browser',
    status: 'running',
    steps: plan.steps.map((s, idx) => (idx === 0 ? { ...s, status: 'running' } : s)),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  assert.equal(recovered.status, 'interrupted');
  assert.equal(recovered.steps[0].status, 'failed');

  const cancelled = cancelComputerUseTask(recovered, 'Emergency Stop');
  assert.equal(cancelled.status, 'cancelled');
  assert.ok(cancelled.steps.every((s) => s.status === 'cancelled' || s.status === 'failed'));
});

test('Core Brain Task Router and Voice Engine route computer_use requests', () => {
  const tools = detectToolRequirements({
    query: 'Open website and fill form then click Save Note',
  });
  assert.ok(tools.includes('computer_use'));

  const voiceNav = parseVoiceCommand('Open computer');
  assert.equal(voiceNav.command, 'open_screen');
  assert.equal(voiceNav.targetScreen, 'computer');
});

test('ComputerSessionManager executes live headless Chromium & sandboxed file operations cleanly', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omegax-v13-'));
  const manager = new ComputerSessionManager(tmpDir);

  try {
    const caps = await manager.getCapabilities();
    assert.equal(caps.sandboxFileManagementSupported, true);
    assert.equal(caps.nativeDesktopGuiSupported, false);

    // Sandboxed file lifecycle
    const written = manager.writeSandboxFile('v13-check.txt', 'hello omegax');
    assert.equal(written.path, 'v13-check.txt');
    const files = manager.listSandboxFiles();
    assert.equal(files.length, 1);
    const read = manager.readSandboxFile('v13-check.txt');
    assert.equal(read.content, 'hello omegax');
    manager.deleteSandboxFile('v13-check.txt');
    assert.equal(manager.listSandboxFiles().length, 0);

    // Reject path traversal outside sandbox
    assert.throws(() => manager.writeSandboxFile('../../escape.txt', 'nope'));

    if (!caps.browserAutomationSupported) {
      t.diagnostic('Chromium not present in environment; skipping live browser test.');
      return;
    }

    const snap = await manager.openTarget('test-session', 'sandbox://browser-form');
    assert.ok(snap.screenshotBase64.length > 500);
    assert.ok(snap.elements.length >= 4);

    const typed = await manager.executeBrowserAction('test-session', {
      action: 'type',
      targetSelector: '#project-title',
      textInput: 'V13 Verified Run',
    });
    assert.equal(typed.verification.verified, true);

    const clicked = await manager.executeBrowserAction('test-session', {
      action: 'click',
      targetLabel: 'Save Note',
    });
    assert.equal(clicked.verification.verified, true);
    assert.ok(clicked.snapshot.visibleTextExcerpt.includes('V13 Verified Run'));

    const stopped = await manager.emergencyStopAll();
    assert.equal(stopped.closedPages, 1);
    assert.equal(manager.isEmergencyStopped(), true);
  } finally {
    await manager.emergencyStopAll();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
