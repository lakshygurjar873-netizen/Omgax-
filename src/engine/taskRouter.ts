import {
  AmbiguityAnalysis,
  AndroidCapabilityRequest,
  ComplexityLevel,
  FeedbackEntry,
  ModelId,
  PermissionSettings,
  PlannedTaskStep,
  RouterConfig,
  RoutingDecision,
  SolutionApproach,
  TaskCategory,
  ThinkingDepth,
  ToolRequirement,
} from './types';

interface CategoryRule {
  category: TaskCategory;
  patterns: RegExp[];
  keywords: string[];
  weight: number;
}

const CATEGORY_RULES: CategoryRule[] = [
  {
    category: 'document_analysis',
    patterns: [/\b(pdf|docx|xlsx|pptx|document|attachment|attached file|uploaded)\b/i],
    keywords: ['summarize file', 'extract from', 'analyze document', 'file padho', 'document dekho'],
    weight: 1.5,
  },
  {
    category: 'mathematics',
    patterns: [
      /\d+\s*[+\-*/^%]\s*\d+/,
      /\b(calculate|solve|equation|integral|derivative|matrix|probability|percentage|compound interest|algebra|geometry|calculus|factorial|prime|hisab|ganit)\b/i,
    ],
    keywords: ['sum', 'ratio', 'profit', 'loss', 'emi', 'sqrt', 'theorem', 'proof'],
    weight: 1.35,
  },
  {
    category: 'coding',
    patterns: [
      /```[\s\S]*```/,
      /\b(typescript|javascript|kotlin|python|rust|react|compose|sql|api|endpoint|bug|debug|refactor|function|class|algorithm|regex|gradle|docker|html|css)\b/i,
    ],
    keywords: ['code likho', 'program', 'compile', 'error fix', 'architecture', 'database schema', 'unit test'],
    weight: 1.3,
  },
  {
    category: 'deep_research',
    patterns: [
      /\b(latest|current|today's\s+(?:news|price|weather|score|rate|update)|2025|2026|news|research|verify|fact check|citations|sources|benchmark|compare market|state of the art)\b/i,
    ],
    keywords: ['deep research', 'research karo', 'taaza', 'recent', 'evidence', 'statistics', 'report', 'aaj ki news'],
    weight: 1.25,
  },
  {
    category: 'science',
    patterns: [
      /\b(physics|chemistry|biology|quantum|relativity|thermodynamics|genetics|neuroscience|astrophysics|molecule|electron|entropy|photosynthesis)\b/i,
    ],
    keywords: ['scientific', 'experiment', 'hypothesis', 'vigyan', 'reaction', 'force', 'energy'],
    weight: 1.2,
  },
  {
    category: 'planning_decision',
    patterns: [
      /\b(plan|roadmap|strategy|decision|trade-?off|pros and cons|prioritize|schedule|milestones|should i|choose between|faisla|yojana)\b/i,
    ],
    keywords: ['plan banao', 'decide', 'option a', 'budget', 'career', 'architecture choice'],
    weight: 1.15,
  },
  {
    category: 'knowledge_retrieval',
    patterns: [
      /\b(remember|recall|my preference|my project|what did we|earlier|saved memory|yaad hai|mera project|meri pasand)\b/i,
    ],
    keywords: ['according to my notes', 'from memory', 'last decision', 'stored'],
    weight: 1.25,
  },
  {
    category: 'creative',
    patterns: [
      /\b(story|poem|kahani|kavita|script|dialogue|tagline|slogan|brainstorm|creative|essay|speech|lyrics)\b/i,
    ],
    keywords: ['write a', 'likho ek', 'narrative', 'metaphor', 'pitch'],
    weight: 1.1,
  },
];

export function classifyTask(
  query: string,
  hasAttachments = false,
  forceDeepResearch = false
): { category: TaskCategory; scores: Record<TaskCategory, number> } {
  const scores: Record<TaskCategory, number> = {
    general_conversation: 0.4,
    mathematics: 0,
    science: 0,
    coding: 0,
    deep_research: 0,
    creative: 0,
    document_analysis: 0,
    knowledge_retrieval: 0,
    planning_decision: 0,
  };

  if (forceDeepResearch) {
    scores.deep_research += 5;
  }
  if (hasAttachments) {
    scores.document_analysis += 3.5;
  }

  const lower = query.toLowerCase();

  for (const rule of CATEGORY_RULES) {
    let score = 0;
    for (const pat of rule.patterns) {
      if (pat.test(query)) {
        score += 1.4 * rule.weight;
      }
    }
    for (const kw of rule.keywords) {
      if (lower.includes(kw)) {
        score += 0.9 * rule.weight;
      }
    }
    scores[rule.category] += Number(score.toFixed(2));
  }

  let bestCategory: TaskCategory = 'general_conversation';
  let bestScore = scores.general_conversation;

  for (const [cat, score] of Object.entries(scores) as Array<[TaskCategory, number]>) {
    if (score > bestScore) {
      bestScore = score;
      bestCategory = cat;
    }
  }

  return { category: bestCategory, scores };
}

export function estimateComplexity(query: string, category: TaskCategory, hasAttachments: boolean): ComplexityLevel {
  const words = query.trim().split(/\s+/).filter(Boolean).length;
  const clauses = query.split(/[.;?\n]|(?:\band\b|\baur\b|\blekin\b|\bbut\b|\bthen\b)/i).filter((s) => s.trim().length > 4).length;

  if (
    hasAttachments ||
    category === 'deep_research' ||
    category === 'planning_decision' ||
    words > 35 ||
    clauses >= 3
  ) {
    return 'high';
  }

  if (
    category === 'mathematics' ||
    category === 'coding' ||
    category === 'science' ||
    words > 12 ||
    clauses >= 2
  ) {
    return 'medium';
  }

  return 'low';
}

export function decomposeProblem(query: string, category: TaskCategory): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const parts = trimmed
    .split(/(?:\n+|;\s+|\?\s+|\band also\b|\baur phir\b)/i)
    .map((p) => p.trim())
    .filter((p) => p.length > 6);

  if (parts.length > 1) {
    return parts.slice(0, 5);
  }

  switch (category) {
    case 'mathematics':
      return [
        'Extract quantities, units, and constraints',
        'Formulate calculation steps and solve',
        'Independently verify numeric result',
      ];
    case 'coding':
      return [
        'Clarify input/output contract and edge cases',
        'Design modular architecture and implementation',
        'Review security, error handling, and testability',
      ];
    case 'deep_research':
      return [
        'Identify verifiable factual claims and timeframe',
        'Gather grounded web sources and cross-check',
        'Synthesize findings with explicit uncertainty bounds',
      ];
    case 'planning_decision':
      return [
        'Clarify goals, constraints, and decision criteria',
        'Evaluate trade-offs across viable options',
        'Recommend phased execution with risk mitigation',
      ];
    case 'document_analysis':
      return [
        'Parse uploaded document structure and key facts',
        'Extract data relevant to user query',
        'Summarize grounded findings without extrapolation',
      ];
    default:
      return ['Interpret user intent and context', 'Formulate clear, accurate response'];
  }
}

export function computeAdaptiveAdjustment(
  category: TaskCategory,
  feedback: FeedbackEntry[]
): { upgradeDepth: boolean; avoidFastModel: boolean; note?: string } {
  const relevant = feedback.filter((f) => f.category === category);
  if (relevant.length === 0) {
    return { upgradeDepth: false, avoidFastModel: false };
  }

  const fastFailures = relevant.filter(
    (f) => f.modelUsed === 'gemini-3.1-flash-lite' && (f.rating === 'incorrect' || f.rating === 'needs_depth')
  ).length;

  const totalNegatives = relevant.filter(
    (f) => f.rating === 'incorrect' || f.rating === 'needs_depth'
  ).length;

  if (fastFailures >= 1) {
    return {
      upgradeDepth: true,
      avoidFastModel: true,
      note: `Adaptive router promoted ${category} to deep reasoning based on ${fastFailures} prior fast-tier feedback correction(s).`,
    };
  }

  if (totalNegatives >= 2) {
    return {
      upgradeDepth: true,
      avoidFastModel: false,
      note: `Adaptive router increased verification depth for ${category} due to ${totalNegatives} historical correction(s).`,
    };
  }

  return { upgradeDepth: false, avoidFastModel: false };
}

export function detectAndroidDeviceIntent(query: string): AndroidCapabilityRequest {
  const cleaned = query.trim();
  if (!cleaned) {
    return { detected: false, requiresConfirmation: false, runtimeStatus: 'not_applicable' };
  }

  // Avoid false positives when the user is asking to write Android code / tutorials
  const isCodingDiscussion = /\b(kotlin|jetpack compose|android studio|gradle|room db|viewmodel|code|implement|build an android app|architecture)\b/i.test(cleaned);
  if (isCodingDiscussion) {
    return { detected: false, requiresConfirmation: false, runtimeStatus: 'not_applicable' };
  }

  const rules: Array<{
    action: NonNullable<AndroidCapabilityRequest['action']>;
    pattern: RegExp;
    intentSpec: string;
    label: string;
  }> = [
    {
      action: 'alarm',
      pattern: /\b(set\s+(?:an?\s+)?alarm|wake\s+me\s+up|alarm\s+laga|alarm\s+set|अलार्म)\b/i,
      intentSpec: 'android.intent.action.SET_ALARM',
      label: 'Set device alarm',
    },
    {
      action: 'timer',
      pattern: /\b(set\s+(?:a\s+)?timer|countdown\s+for|timer\s+laga|टाइमर)\b/i,
      intentSpec: 'android.intent.action.SET_TIMER',
      label: 'Set countdown timer',
    },
    {
      action: 'call',
      pattern: /\b(call\s+(?:mom|dad|home|\+?\d[\d\s-]{4,}|[A-Z][a-z]+)|phone\s+laga|dial\s+\d+|कॉल\s+करो)\b/i,
      intentSpec: 'android.intent.action.DIAL',
      label: 'Initiate phone call',
    },
    {
      action: 'sms',
      pattern: /\b(send\s+(?:an?\s+)?(?:sms|text\s+message|whatsapp)|text\s+(?:mom|dad|[A-Z][a-z]+)|message\s+bhej)\b/i,
      intentSpec: 'android.intent.action.SENDTO',
      label: 'Send SMS/message',
    },
    {
      action: 'reminder',
      pattern: /\b(remind\s+me|set\s+(?:a\s+)?reminder|yaad\s+dila|रिमाइंडर)\b/i,
      intentSpec: 'androidx.work.WorkManager / CalendarContract',
      label: 'Schedule device reminder',
    },
    {
      action: 'device_setting',
      pattern: /\b(turn\s+(?:on|off)\s+(?:wi-?fi|bluetooth|flashlight|torch|hotspot|dnd|do not disturb|gps|location)|toggle\s+(?:wi-?fi|bluetooth|flashlight)|brightness\s+(?:up|down|to))\b/i,
      intentSpec: 'android.settings.PANEL_SETTINGS / CameraManager',
      label: 'Modify Android device setting',
    },
    {
      action: 'open_app',
      pattern: /\b(open\s+(?:youtube|whatsapp|maps|chrome|settings|spotify|gmail|calendar|camera)|kholo\s+(?:whatsapp|youtube|maps))\b/i,
      intentSpec: 'PackageManager.getLaunchIntentForPackage',
      label: 'Launch installed Android app',
    },
    {
      action: 'navigation',
      pattern: /\b(navigate\s+to|directions\s+to|route\s+to)\b/i,
      intentSpec: 'geo:0,0?q=... (ACTION_VIEW)',
      label: 'Start GPS navigation',
    },
  ];

  for (const rule of rules) {
    const match = cleaned.match(rule.pattern);
    if (match) {
      return {
        detected: true,
        action: rule.action,
        target: match[0],
        requiresConfirmation: true,
        runtimeStatus: 'requires_android_bridge',
        summary: `${rule.label} (${match[0]}). Execution requires explicit user confirmation and the native Android Intent bridge.`,
        androidIntentSpec: rule.intentSpec,
      };
    }
  }

  return { detected: false, requiresConfirmation: false, runtimeStatus: 'not_applicable' };
}

export function detectToolRequirements(params: {
  query: string;
  hasDocumentAttachments?: boolean;
  hasImageAttachments?: boolean;
  forceDeepResearch?: boolean;
  androidCapability?: AndroidCapabilityRequest;
}): ToolRequirement[] {
  const { query, hasDocumentAttachments, hasImageAttachments, forceDeepResearch, androidCapability } = params;
  const tools = new Set<ToolRequirement>();

  if (
    forceDeepResearch ||
    /\b(latest|current|today|today's|2025|2026|news|research|verify|fact check|citations|sources|benchmark|taaza|aaj ki news|search online|web search|live price|weather|stock price)\b/i.test(query)
  ) {
    tools.add('web_research');
  }

  if (
    /```[\s\S]*```/.test(query) ||
    /\b(typescript|javascript|kotlin|python|rust|react|compose|sql|api|endpoint|bug|debug|refactor|function|class|algorithm|regex|gradle|docker|code|program|unit test|compile)\b/i.test(query)
  ) {
    tools.add('coding');
  }

  if (
    hasDocumentAttachments ||
    /\b(pdf|docx|xlsx|pptx|csv|document|uploaded file|attached file|summarize file|file padho|document dekho)\b/i.test(query)
  ) {
    tools.add('document_analysis');
  }

  if (
    hasImageAttachments ||
    /\b(image|photo|picture|screenshot|diagram|chart|ocr|scan this image|read text from image|tasveer|photo dekho|what is in this image)\b/i.test(query)
  ) {
    tools.add('image_understanding');
  }

  if (
    /\b(remember|recall|my preference|my project|what did we|earlier|saved memory|according to my notes|last decision|stored|yaad hai|mera project|meri pasand)\b/i.test(query)
  ) {
    tools.add('memory_retrieval');
  }

  if (
    /\d+\s*[+\-*/^%×÷]\s*\d+/.test(query) ||
    /\d+(?:\.\d+)?\s*%\s*of\s*\d+/i.test(query) ||
    /\b(calculate|solve|equation|integral|derivative|matrix|probability|percentage|compound interest|emi|sqrt|hisab|ganit|budget|kharch)\b/i.test(query)
  ) {
    tools.add('calculations');
  }

  if (androidCapability?.detected) {
    tools.add('android_device');
  }

  if (
    /\b(browser|click|type into|fill form|navigate to|webpage|ui element|automate computer|desktop|scroll page|open website|computer use)\b/i.test(
      query
    )
  ) {
    tools.add('computer_use');
  }

  return Array.from(tools);
}

export function detectIntentAndAmbiguity(params: {
  query: string;
  category: TaskCategory;
  requiredTools: ToolRequirement[];
  hasAttachments?: boolean;
  hasHistory?: boolean;
}): { intentSummary: string; ambiguity: AmbiguityAnalysis } {
  const cleaned = params.query.trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  const reasons: string[] = [];
  const clarifyingQuestions: string[] = [];

  const isGreeting = /^(hi|hello|hey|namaste|good morning|good evening|thanks|thank you|shukriya|ok|okay)[!.\s]*$/i.test(cleaned);

  // 1. Deictic/pronoun-only reference with no attachments and no prior conversation context
  if (
    !params.hasHistory &&
    !params.hasAttachments &&
    words.length <= 7 &&
    /\b(it|this|that|them|these|those|isko|usko|yeh|woh)\b/i.test(cleaned) &&
    !isGreeting
  ) {
    reasons.push('References an unspecified subject ("it/this/that") without prior turn or attachment.');
    clarifyingQuestions.push('Which specific file, error message, or topic are you referring to?');
  }

  // 2. Ultra-short non-math, non-greeting command
  if (
    !isGreeting &&
    words.length <= 2 &&
    !params.requiredTools.includes('calculations') &&
    !params.hasAttachments
  ) {
    reasons.push('Prompt is very brief and lacks explicit goal or constraints.');
    clarifyingQuestions.push('What exact outcome, format, or constraint would you like me to focus on?');
  }

  // 3. Missing numeric parameters for financial/calculation formulas
  if (
    /\b(calculate|compute)\s+(emi|loan|interest|tax|roi)\b/i.test(cleaned) &&
    (cleaned.match(/\d+/g)?.length ?? 0) < 2
  ) {
    reasons.push('Calculation formula requested without required numeric inputs (amount, rate, or duration).');
    clarifyingQuestions.push('Please share the principal amount, rate (%), and time period to compute an exact result.');
  }

  // 4. Missing time or target for Android alarm/call/reminder
  if (
    params.requiredTools.includes('android_device') &&
    /\b(set\s+(?:an?\s+)?alarm|remind\s+me)\b/i.test(cleaned) &&
    !/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)?|tomorrow|today|minute|hour|kal|aaj|baje)\b/i.test(cleaned)
  ) {
    reasons.push('Device scheduling action detected without a specific time or date.');
    clarifyingQuestions.push('What exact time or date should this alarm or reminder be scheduled for?');
  }

  // 5. Conflicting instructions in the same prompt
  const wantsOffline = /\b(offline only|no internet|local only)\b/i.test(cleaned);
  const wantsLiveWeb = /\b(latest live|real-?time search|web search|today's live price)\b/i.test(cleaned);
  if (wantsOffline && wantsLiveWeb) {
    reasons.push('Prompt asks for both offline-only execution and live real-time web lookup.');
    clarifyingQuestions.push('Should I answer using local/offline reasoning only, or perform a live grounded web search?');
  }

  const isAmbiguous = reasons.length > 0;
  const confidence = isAmbiguous ? Number(Math.max(0.35, 0.72 - reasons.length * 0.15).toFixed(2)) : 0.91;

  const toolText = params.requiredTools.length > 0
    ? `Tools: ${params.requiredTools.join(', ')}`
    : 'Direct reasoning';
  const intentSummary = `${params.category.replace(/_/g, ' ')} (${toolText})${isAmbiguous ? ' — clarification recommended' : ''}`;

  return {
    intentSummary,
    ambiguity: {
      isAmbiguous,
      confidence,
      reasons,
      clarifyingQuestions: clarifyingQuestions.slice(0, 3),
    },
  };
}

export function extractActualGoal(query: string, category: TaskCategory): string {
  const cleaned = query.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Clarify user request';

  const goalTriggers = [
    /(?:i want to|i need to|help me|goal is to|objective is to|mujhe|chahta hoon|chahiye)\s+([^.!?\n]{8,140})/i,
    /(?:so that|in order to|taaki)\s+([^.!?\n]{8,140})/i,
  ];

  for (const pat of goalTriggers) {
    const match = cleaned.match(pat);
    if (match?.[1]) {
      return `Core Goal: ${match[1].trim()} (${category.replace(/_/g, ' ')})`;
    }
  }

  const firstClause = cleaned.split(/[.;?\n]/)[0]?.trim() || cleaned;
  const snippet = firstClause.length > 130 ? `${firstClause.slice(0, 127)}...` : firstClause;
  return `Core Goal (${category.replace(/_/g, ' ')}): ${snippet}`;
}

export function collectRelevantFeedbackWarnings(
  category: TaskCategory,
  query: string,
  feedback: FeedbackEntry[]
): string[] {
  const lowerQuery = query.toLowerCase();
  const warnings: string[] = [];

  for (const entry of feedback) {
    if (entry.rating === 'helpful') continue;
    const sameCategory = entry.category === category;
    const note = entry.correctionNote?.trim();
    if (!note) continue;
    const noteWords = note.toLowerCase().split(/\W+/).filter((w) => w.length >= 4);
    const sharesTopic = noteWords.some((w) => lowerQuery.includes(w));
    if (sameCategory || sharesTopic) {
      warnings.push(`Avoid past mistake (${entry.category}): ${note}`);
    }
  }

  return Array.from(new Set(warnings)).slice(0, 4);
}

export function analyzeSolutionApproaches(params: {
  category: TaskCategory;
  complexity: ComplexityLevel;
  selectedModel: ModelId;
  useSearchGrounding: boolean;
  offlineMode: boolean;
  requiredTools: ToolRequirement[];
}): SolutionApproach[] {
  const approaches: SolutionApproach[] = [
    {
      name: 'Local Deterministic Engine',
      providerModel: 'local-deterministic',
      accuracyScore: params.category === 'mathematics' ? 98 : 58,
      costTier: 'free_local',
      speedTier: 'fast',
      reliabilityScore: 99,
      tradeOffs: 'Zero API cost and works offline, but limited to deterministic arithmetic and stored memory.',
      selected: params.selectedModel === 'local-deterministic',
    },
    {
      name: 'Fast Low-Latency Pass',
      providerModel: 'gemini-3.1-flash-lite',
      accuracyScore: params.complexity === 'low' ? 91 : 74,
      costTier: 'low',
      speedTier: 'fast',
      reliabilityScore: 92,
      tradeOffs: 'Lowest cloud latency and token cost; less depth for multi-constraint synthesis or coding.',
      selected: !params.offlineMode && params.selectedModel === 'gemini-3.1-flash-lite',
    },
    {
      name: params.useSearchGrounding
        ? 'Deep Grounded Multi-Stage Reasoning'
        : 'Deep Modular Multi-Stage Reasoning',
      providerModel: 'gemini-4-hydrogen',
      accuracyScore: 95,
      costTier: 'balanced',
      speedTier: params.complexity === 'high' ? 'thorough' : 'medium',
      reliabilityScore: 95,
      tradeOffs:
        params.requiredTools.length > 0
          ? `Highest accuracy and verification across ${params.requiredTools.join(', ')}; higher latency than fast pass.`
          : 'Highest reasoning depth and self-check coverage; higher latency than fast pass.',
      selected: !params.offlineMode && params.selectedModel === 'gemini-4-hydrogen',
    },
  ];

  return approaches;
}

export function buildPrioritizedPlan(params: {
  category: TaskCategory;
  requiredTools: ToolRequirement[];
  decomposedSteps: string[];
  ambiguity: AmbiguityAnalysis;
  androidCapability: AndroidCapabilityRequest;
}): PlannedTaskStep[] {
  const steps: PlannedTaskStep[] = [];
  let order = 1;
  const independentSeedIds: string[] = [];

  if (params.ambiguity.isAmbiguous) {
    const id = `plan-${order}`;
    steps.push({
      id,
      order,
      priority: 'critical',
      title: `Resolve ambiguity: ${params.ambiguity.clarifyingQuestions[0] ?? 'Clarify missing constraints'}`,
      tool: params.requiredTools[0] ?? 'memory_retrieval',
      dependsOn: [],
      executionMode: 'sequential',
    });
    independentSeedIds.push(id);
    order += 1;
  }

  if (params.requiredTools.includes('memory_retrieval')) {
    const id = `plan-${order}`;
    steps.push({
      id,
      order,
      priority: 'high',
      title: 'Retrieve relevant user-approved memory and constraints',
      tool: 'memory_retrieval',
      dependsOn: [],
      executionMode: 'parallel',
    });
    independentSeedIds.push(id);
    order += 1;
  }

  if (params.requiredTools.includes('android_device') && params.androidCapability.detected) {
    const id = `plan-${order}`;
    steps.push({
      id,
      order,
      priority: 'critical',
      title: `Prepare confirmation gate for Android action (${params.androidCapability.action})`,
      tool: 'android_device',
      dependsOn: [],
      executionMode: 'sequential',
      requiresConfirmation: true,
    });
    order += 1;
  }

  const primaryTool: ToolRequirement =
    params.requiredTools.find((t) => t !== 'memory_retrieval' && t !== 'android_device') ??
    (params.category === 'coding'
      ? 'coding'
      : params.category === 'mathematics'
        ? 'calculations'
        : params.category === 'document_analysis'
          ? 'document_analysis'
          : params.category === 'deep_research'
            ? 'web_research'
            : 'memory_retrieval');

  let prevSubStepId: string | null = null;
  for (const [idx, sub] of params.decomposedSteps.slice(0, 4).entries()) {
    const id = `plan-${order}`;
    const dependsOn =
      idx === 0
        ? [...independentSeedIds]
        : prevSubStepId
          ? [prevSubStepId]
          : [...independentSeedIds];
    steps.push({
      id,
      order,
      priority: idx === 0 ? 'high' : 'normal',
      title: sub,
      tool: primaryTool,
      dependsOn,
      executionMode: idx === 0 && independentSeedIds.length === 0 ? 'parallel' : 'sequential',
    });
    prevSubStepId = id;
    order += 1;
  }

  if (params.requiredTools.includes('calculations') && primaryTool !== 'calculations') {
    steps.push({
      id: `plan-${order}`,
      order,
      priority: 'high',
      title: 'Independently verify numeric expressions and totals',
      tool: 'calculations',
      dependsOn: prevSubStepId ? [prevSubStepId] : [],
      executionMode: 'sequential',
    });
  }

  return steps;
}

export function routeTask(params: {
  query: string;
  hasAttachments?: boolean;
  attachmentMimeTypes?: string[];
  hasHistory?: boolean;
  forceDeepResearch?: boolean;
  routerConfig: RouterConfig;
  permissions: PermissionSettings;
  feedback?: FeedbackEntry[];
}): RoutingDecision {
  const hasAttachments = params.hasAttachments ?? (params.attachmentMimeTypes?.length ?? 0) > 0;
  const mimeTypes = params.attachmentMimeTypes ?? [];
  const hasImageAttachments = mimeTypes.some((m) => m.startsWith('image/'));
  const hasDocumentAttachments =
    mimeTypes.some((m) => !m.startsWith('image/')) || (hasAttachments && mimeTypes.length === 0);

  const forceDeepResearch = params.forceDeepResearch ?? false;
  const { category } = classifyTask(params.query, hasAttachments, forceDeepResearch);
  const complexity = estimateComplexity(params.query, category, hasAttachments);
  const decomposedSteps = decomposeProblem(params.query, category);
  const adaptive = computeAdaptiveAdjustment(category, params.feedback ?? []);

  const androidCapability = detectAndroidDeviceIntent(params.query);
  const requiredTools = detectToolRequirements({
    query: params.query,
    hasDocumentAttachments,
    hasImageAttachments,
    forceDeepResearch,
    androidCapability,
  });
  const { intentSummary, ambiguity } = detectIntentAndAmbiguity({
    query: params.query,
    category,
    requiredTools,
    hasAttachments,
    hasHistory: params.hasHistory,
  });
  const plannedTasks = buildPrioritizedPlan({
    category,
    requiredTools,
    decomposedSteps,
    ambiguity,
    androidCapability,
  });
  const actualGoal = extractActualGoal(params.query, category);
  const mistakeWarnings = collectRelevantFeedbackWarnings(category, params.query, params.feedback ?? []);
  const hasParallelSteps = plannedTasks.some((p) => p.executionMode === 'parallel');
  const hasSequentialSteps = plannedTasks.some((p) => p.executionMode === 'sequential');
  const executionStrategy: 'parallel' | 'sequential' | 'hybrid' =
    hasParallelSteps && hasSequentialSteps ? 'hybrid' : hasParallelSteps ? 'parallel' : 'sequential';
  const requiresEssentialClarification = ambiguity.isAmbiguous && ambiguity.confidence <= 0.6;

  if (params.routerConfig.offlineMode) {
    const approaches = analyzeSolutionApproaches({
      category,
      complexity,
      selectedModel: 'local-deterministic',
      useSearchGrounding: false,
      offlineMode: true,
      requiredTools,
    });
    return {
      category,
      complexity,
      selectedModel: 'local-deterministic',
      fallbackChain: [],
      thinkingDepth: 'MINIMAL',
      useSearchGrounding: false,
      useMultiStageReasoning: true,
      decomposedSteps,
      adaptiveAdjustment: adaptive.note,
      rationale: 'Offline mode enabled; routed to Local Deterministic Intelligence Engine.',
      intentSummary,
      actualGoal,
      approaches,
      mistakeWarnings,
      executionStrategy,
      requiresEssentialClarification,
      ambiguity,
      requiredTools,
      plannedTasks,
      androidCapability,
    };
  }

  let selectedModel: ModelId = params.routerConfig.primaryModel;
  let thinkingDepth: ThinkingDepth = 'MEDIUM';

  if (params.routerConfig.autoRoute) {
    if (
      complexity === 'high' ||
      category === 'deep_research' ||
      category === 'coding' ||
      category === 'mathematics' ||
      category === 'planning_decision' ||
      category === 'document_analysis' ||
      hasImageAttachments ||
      requiredTools.includes('image_understanding') ||
      adaptive.avoidFastModel
    ) {
      selectedModel = 'gemini-4-hydrogen';
      thinkingDepth =
        complexity === 'high' || adaptive.upgradeDepth ? 'XHIGH' : 'HIGH';
    } else if (category === 'general_conversation' && complexity === 'low') {
      selectedModel = 'gemini-3.1-flash-lite';
      thinkingDepth = 'MINIMAL';
    } else {
      selectedModel = 'gemini-4-hydrogen';
      thinkingDepth = 'MEDIUM';
    }
  } else {
    selectedModel = params.routerConfig.primaryModel;
    thinkingDepth =
      selectedModel === 'gemini-3.1-flash-lite'
        ? 'MINIMAL'
        : complexity === 'high'
          ? 'XHIGH'
          : 'HIGH';
  }

  const useSearchGrounding =
    params.permissions.webSearchGrounding &&
    (category === 'deep_research' ||
      forceDeepResearch ||
      requiredTools.includes('web_research')) &&
    selectedModel !== 'local-deterministic';

  const candidates: ModelId[] = [
    selectedModel,
    params.routerConfig.fallbackModel,
    'gemini-3.1-flash-lite',
    'gemini-4-hydrogen',
    'local-deterministic',
  ];
  const fallbackChain = Array.from(new Set(candidates)).filter((m) => m !== selectedModel);

  const useMultiStageReasoning =
    complexity !== 'low' ||
    category === 'mathematics' ||
    category === 'coding' ||
    category === 'deep_research' ||
    category === 'planning_decision' ||
    ambiguity.isAmbiguous ||
    androidCapability.detected;

  const approaches = analyzeSolutionApproaches({
    category,
    complexity,
    selectedModel,
    useSearchGrounding,
    offlineMode: false,
    requiredTools,
  });

  return {
    category,
    complexity,
    selectedModel,
    fallbackChain,
    thinkingDepth,
    useSearchGrounding,
    useMultiStageReasoning,
    decomposedSteps,
    adaptiveAdjustment: adaptive.note,
    rationale: `Classified as ${category.replace('_', ' ')} (${complexity} complexity) -> ${selectedModel} (${thinkingDepth})${useSearchGrounding ? ' with Google Search grounding' : ''}${requiredTools.length ? ` | Tools: ${requiredTools.join(', ')}` : ''}.`,
    intentSummary,
    actualGoal,
    approaches,
    mistakeWarnings,
    executionStrategy,
    requiresEssentialClarification,
    ambiguity,
    requiredTools,
    plannedTasks,
    androidCapability,
  };
}
