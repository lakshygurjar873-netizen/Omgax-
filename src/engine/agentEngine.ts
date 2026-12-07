import {
  AgentRole,
  AgentStep,
  AgentTask,
  AgentToolName,
  AgentVerificationReport,
  ApprovalCategory,
  PermissionSettings,
} from './types';

export interface ToolDefinition {
  name: AgentToolName;
  label: string;
  description: string;
  requiresApproval: boolean;
  approvalCategory?: ApprovalCategory;
  availableInWebRuntime: boolean;
  permissionKey?: keyof PermissionSettings;
}

export const AGENT_TOOL_REGISTRY: Record<AgentToolName, ToolDefinition> = {
  memory_lookup: {
    name: 'memory_lookup',
    label: 'Memory Retrieval',
    description: 'Search approved personal, project, and knowledge memories.',
    requiresApproval: false,
    availableInWebRuntime: true,
    permissionKey: 'memoryEnabled',
  },
  calculate: {
    name: 'calculate',
    label: 'Deterministic Calculator',
    description: 'Evaluate exact arithmetic expressions safely.',
    requiresApproval: false,
    availableInWebRuntime: true,
  },
  web_search: {
    name: 'web_search',
    label: 'Grounded Web Search',
    description: 'Search live web sources with Google Search grounding.',
    requiresApproval: false,
    availableInWebRuntime: true,
    permissionKey: 'webSearchGrounding',
  },
  document_analyze: {
    name: 'document_analyze',
    label: 'Document RAG Reader',
    description: 'Retrieve relevant chunks and tables from uploaded documents.',
    requiresApproval: false,
    availableInWebRuntime: true,
    permissionKey: 'documentAnalysis',
  },
  code_analyze: {
    name: 'code_analyze',
    label: 'Workspace Code Inspector',
    description: 'Inspect permitted project source files and run static quality checks.',
    requiresApproval: false,
    availableInWebRuntime: true,
  },
  data_analysis: {
    name: 'data_analysis',
    label: 'Numeric & Table Data Analyzer',
    description: 'Analyze numeric series, budgets, and ingested tables deterministically.',
    requiresApproval: false,
    availableInWebRuntime: true,
  },
  image_understanding: {
    name: 'image_understanding',
    label: 'Multimodal Image Inspector',
    description: 'Analyze image documents uploaded into the Document Hub.',
    requiresApproval: false,
    availableInWebRuntime: true,
    permissionKey: 'documentAnalysis',
  },
  android_device: {
    name: 'android_device',
    label: 'Android Native Intent Bridge',
    description: 'Prepare Android OS intent payload (requires native Kotlin bridge + confirmation).',
    requiresApproval: true,
    approvalCategory: 'sensitive_device',
    availableInWebRuntime: false,
  },
  send_message: {
    name: 'send_message',
    label: 'Send Message / Email',
    description: 'Prepare external message/email dispatch (requires explicit approval & external connector).',
    requiresApproval: true,
    approvalCategory: 'messaging',
    availableInWebRuntime: false,
  },
  modify_file: {
    name: 'modify_file',
    label: 'Modify Sandboxed File',
    description: 'Write verified updates inside .omegax-workspace/ with rollback backup.',
    requiresApproval: true,
    approvalCategory: 'file_mutation',
    availableInWebRuntime: true,
  },
  financial_action: {
    name: 'financial_action',
    label: 'Financial / Purchase Gate',
    description: 'Blocked from live money movement; only simulated paper ledger is permitted with confirmation.',
    requiresApproval: true,
    approvalCategory: 'financial',
    availableInWebRuntime: false,
  },
  publish_content: {
    name: 'publish_content',
    label: 'Publish External Content',
    description: 'External publishing action (requires approval & external connector).',
    requiresApproval: true,
    approvalCategory: 'publishing',
    availableInWebRuntime: false,
  },
  create_memory_note: {
    name: 'create_memory_note',
    label: 'Save Persistent Memory Note',
    description: 'Persist a synthesized outcome or reminder to long-term memory.',
    requiresApproval: true,
    approvalCategory: 'memory_write',
    availableInWebRuntime: true,
    permissionKey: 'memoryEnabled',
  },
};

export function isToolPermitted(
  tool: AgentToolName,
  permissions: PermissionSettings
): { allowed: boolean; reason?: string } {
  if (!permissions.agentExecution) {
    return { allowed: false, reason: 'Autonomous agent execution is disabled in Security & Audit.' };
  }
  const def = AGENT_TOOL_REGISTRY[tool];
  if (def.permissionKey && !permissions[def.permissionKey]) {
    return {
      allowed: false,
      reason: `Tool "${def.label}" is blocked because "${def.permissionKey}" is disabled.`,
    };
  }
  return { allowed: true };
}

export function buildAgentPlan(
  goal: string,
  saveResultToMemory = false,
  maxSteps = 8
): AgentTask {
  const cleanGoal = goal.trim();
  const lower = cleanGoal.toLowerCase();
  const parallelCandidates: Array<{
    title: string;
    agentRole: AgentRole;
    tool: AgentToolName;
    inputSummary: string;
  }> = [];
  const sequentialCandidates: Array<{
    title: string;
    agentRole: AgentRole;
    tool: AgentToolName;
    inputSummary: string;
  }> = [];

  parallelCandidates.push({
    title: 'Retrieve relevant memory context',
    agentRole: 'personal_assistant',
    tool: 'memory_lookup',
    inputSummary: cleanGoal,
  });

  if (/\d+\s*[+\-*/%]\s*\d+|calculate|budget|hisab|cost/.test(lower)) {
    parallelCandidates.push({
      title: 'Run verified arithmetic check',
      agentRole: 'data_analysis',
      tool: 'calculate',
      inputSummary: cleanGoal,
    });
  }
  if (/\b(data|table|csv|metrics|statistics|analyze numbers|trend)\b/.test(lower)) {
    parallelCandidates.push({
      title: 'Analyze structured tables & numeric series',
      agentRole: 'data_analysis',
      tool: 'data_analysis',
      inputSummary: cleanGoal,
    });
  }
  if (/\b(document|file|pdf|csv|report|uploaded)\b/.test(lower)) {
    parallelCandidates.push({
      title: 'Query uploaded documents',
      agentRole: 'document',
      tool: 'document_analyze',
      inputSummary: cleanGoal,
    });
  }
  if (/\b(image|photo|screenshot|ocr|diagram)\b/.test(lower)) {
    parallelCandidates.push({
      title: 'Inspect uploaded image assets',
      agentRole: 'document',
      tool: 'image_understanding',
      inputSummary: cleanGoal,
    });
  }
  if (/\b(code|bug|architecture|file|typescript|kotlin|security|scan)\b/.test(lower)) {
    parallelCandidates.push({
      title: 'Inspect workspace code & structure',
      agentRole: 'coding',
      tool: 'code_analyze',
      inputSummary: cleanGoal,
    });
  }
  if (/\b(research|web|latest|news|verify|market|stock|compare)\b/.test(lower)) {
    parallelCandidates.push({
      title: 'Execute grounded web research',
      agentRole: 'research',
      tool: 'web_search',
      inputSummary: cleanGoal,
    });
  }

  // Human-approval gated sensitive operations (prioritized within maxSteps budget)
  if (/\b(send\s+(?:an?\s+)?(?:email|sms|message|whatsapp)|email\s+bhej|message\s+send)\b/.test(lower)) {
    sequentialCandidates.push({
      title: 'Draft external message (Approval Required)',
      agentRole: 'personal_assistant',
      tool: 'send_message',
      inputSummary: cleanGoal,
    });
  }
  if (/\b(delete\s+file|modify\s+file|update\s+file|write\s+file|overwrite)\b/.test(lower)) {
    sequentialCandidates.push({
      title: 'Modify sandboxed file (Approval Required)',
      agentRole: 'coding',
      tool: 'modify_file',
      inputSummary: cleanGoal,
    });
  }
  if (/\b(buy|sell|purchase|pay|transfer\s+money|checkout|order\s+product)\b/.test(lower)) {
    sequentialCandidates.push({
      title: 'Financial / Purchase Action Gate (Approval Required)',
      agentRole: 'planning',
      tool: 'financial_action',
      inputSummary: cleanGoal,
    });
  }
  if (/\b(publish|post\s+online|tweet|deploy\s+publicly)\b/.test(lower)) {
    sequentialCandidates.push({
      title: 'Publish Content Gate (Approval Required)',
      agentRole: 'planning',
      tool: 'publish_content',
      inputSummary: cleanGoal,
    });
  }
  if (/\b(set\s+alarm|turn\s+on\s+wi-?fi|call\s+|android\s+setting|toggle\s+bluetooth)\b/.test(lower)) {
    sequentialCandidates.push({
      title: 'Prepare Android Device Action (Approval Required)',
      agentRole: 'personal_assistant',
      tool: 'android_device',
      inputSummary: cleanGoal,
    });
  }

  if (saveResultToMemory || /\b(save|remember|note|schedule|plan|roadmap)\b/.test(lower)) {
    sequentialCandidates.push({
      title: 'Save verified outcome to Memory Brain',
      agentRole: 'planning',
      tool: 'create_memory_note',
      inputSummary: `Store result for: ${cleanGoal.slice(0, 60)}`,
    });
  }

  const reservedSequential = sequentialCandidates.slice(0, Math.max(0, maxSteps - 1));
  const parallelBudget = Math.max(1, maxSteps - reservedSequential.length);
  const keptParallel = parallelCandidates.slice(0, parallelBudget);

  const steps: AgentStep[] = [];
  let order = 1;
  const seenKeys = new Set<string>();
  const independentIds: string[] = [];

  for (const cand of keptParallel) {
    const key = `${cand.tool}::${cand.inputSummary.slice(0, 60).toLowerCase()}`;
    if (seenKeys.has(key) || steps.length >= maxSteps) continue;
    seenKeys.add(key);
    const def = AGENT_TOOL_REGISTRY[cand.tool];
    const id = `step-${Date.now()}-${order}`;
    steps.push({
      id,
      order: order++,
      title: cand.title,
      agentRole: cand.agentRole,
      tool: cand.tool,
      inputSummary: cand.inputSummary,
      dependsOn: [],
      executionMode: 'parallel',
      idempotencyKey: key,
      retryCount: 0,
      requiresApproval: def.requiresApproval,
      approvalCategory: def.approvalCategory,
      status: 'pending',
    });
    independentIds.push(id);
  }

  for (const cand of reservedSequential) {
    const key = `${cand.tool}::${cand.inputSummary.slice(0, 60).toLowerCase()}`;
    if (seenKeys.has(key) || steps.length >= maxSteps) continue;
    seenKeys.add(key);
    const def = AGENT_TOOL_REGISTRY[cand.tool];
    const id = `step-${Date.now()}-${order}`;
    steps.push({
      id,
      order: order++,
      title: cand.title,
      agentRole: cand.agentRole,
      tool: cand.tool,
      inputSummary: cand.inputSummary,
      dependsOn: [...independentIds],
      executionMode: 'sequential',
      idempotencyKey: key,
      retryCount: 0,
      requiresApproval: def.requiresApproval,
      approvalCategory: def.approvalCategory,
      status: 'pending',
    });
  }

  const hasPendingApproval = steps.some((s) => s.requiresApproval);
  const now = new Date().toISOString();

  return {
    id: `agent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    goal: cleanGoal,
    status: hasPendingApproval ? 'awaiting_approval' : 'planned',
    steps,
    maxSteps,
    executionTimeLimitMs: 45000,
    createdAt: now,
    updatedAt: now,
  };
}

export function recoverInterruptedTask(task: AgentTask): AgentTask {
  if (task.status !== 'running') return task;
  const now = new Date().toISOString();
  return {
    ...task,
    status: 'interrupted',
    steps: task.steps.map((s) => (s.status === 'running' ? { ...s, status: 'pending' } : s)),
    updatedAt: now,
  };
}

export function detectDuplicateStepExecution(step: AgentStep, completedKeys: Set<string>): boolean {
  const key = step.idempotencyKey ?? `${step.tool}::${step.inputSummary.slice(0, 60).toLowerCase()}`;
  return step.status === 'completed' || completedKeys.has(key);
}

export function verifyAgentOutcome(task: AgentTask): AgentVerificationReport {
  const completedCount = task.steps.filter((s) => s.status === 'completed').length;
  const pendingCount = task.steps.filter(
    (s) => s.status === 'pending' || s.status === 'awaiting_approval' || s.status === 'running'
  ).length;
  const failedCount = task.steps.filter((s) => s.status === 'failed').length;
  const unavailableCount = task.steps.filter(
    (s) => !AGENT_TOOL_REGISTRY[s.tool].availableInWebRuntime
  ).length;

  const goalAchieved =
    task.steps.length > 0 &&
    failedCount === 0 &&
    pendingCount === 0 &&
    completedCount === task.steps.length &&
    unavailableCount === 0;

  let summary = `Verified ${completedCount}/${task.steps.length} step(s) completed.`;
  if (unavailableCount > 0) {
    summary = `${summary} ${unavailableCount} step(s) require external/native connectors unavailable in this web sandbox.`;
  } else if (failedCount > 0) {
    summary = `${summary} ${failedCount} step(s) failed and prevented full goal completion.`;
  } else if (pendingCount > 0) {
    summary = `${summary} ${pendingCount} step(s) still awaiting execution or approval.`;
  }

  return {
    goalAchieved,
    completedCount,
    pendingCount,
    failedCount,
    unavailableCount,
    summary,
  };
}
