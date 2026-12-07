export type LanguageCode = 'english' | 'hindi' | 'hinglish';

export type TaskCategory =
  | 'general_conversation'
  | 'mathematics'
  | 'science'
  | 'coding'
  | 'deep_research'
  | 'creative'
  | 'document_analysis'
  | 'knowledge_retrieval'
  | 'planning_decision';

export type ComplexityLevel = 'low' | 'medium' | 'high';
export type ThinkingDepth = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';

export type ModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite'
  | 'local-deterministic';

export interface LanguageAnalysis {
  language: LanguageCode;
  confidence: number;
  devanagariRatio: number;
  hinglishHits: string[];
  guidance: string;
}

// Phase 3: 5-Layer Memory System
export type MemoryLayer =
  | 'short_term'
  | 'long_term'
  | 'project'
  | 'knowledge'
  | 'episodic';

export type MemoryCategory =
  | 'preference'
  | 'project'
  | 'instruction'
  | 'decision'
  | 'knowledge'
  | 'ongoing_task'
  | 'summary'
  | 'correction';

export interface MemoryRevision {
  previousContent: string;
  reason: string;
  revisedAt: string;
}

export interface MemoryProject {
  id: string;
  name: string;
  goal: string;
  architecture: string;
  status: 'active' | 'paused' | 'completed';
  createdAt: string;
}

export interface MemoryItem {
  id: string;
  layer?: MemoryLayer;
  projectId?: string;
  category: MemoryCategory;
  title: string;
  content: string;
  tags: string[];
  importance: 1 | 2 | 3 | 4 | 5;
  approved: boolean;
  sensitive?: boolean;
  encrypted?: boolean;
  embedding?: number[];
  revisions: MemoryRevision[];
  createdAt: string;
  updatedAt: string;
}

export interface FeedbackEntry {
  id: string;
  messageId: string;
  sessionId: string;
  category: TaskCategory;
  modelUsed: ModelId;
  rating: 'helpful' | 'incorrect' | 'needs_depth';
  correctionNote?: string;
  createdAt: string;
}

export type ToolRequirement =
  | 'web_research'
  | 'coding'
  | 'document_analysis'
  | 'image_understanding'
  | 'memory_retrieval'
  | 'calculations'
  | 'android_device'
  | 'computer_use';

export interface AmbiguityAnalysis {
  isAmbiguous: boolean;
  confidence: number;
  reasons: string[];
  clarifyingQuestions: string[];
}

export interface PlannedTaskStep {
  id: string;
  order: number;
  priority: 'critical' | 'high' | 'normal';
  title: string;
  tool: ToolRequirement;
  dependsOn?: string[];
  executionMode?: 'parallel' | 'sequential';
  requiresConfirmation?: boolean;
}

export interface SolutionApproach {
  name: string;
  providerModel: ModelId;
  accuracyScore: number;
  costTier: 'free_local' | 'low' | 'balanced';
  speedTier: 'fast' | 'medium' | 'thorough';
  reliabilityScore: number;
  tradeOffs: string;
  selected: boolean;
}

export interface AndroidCapabilityRequest {
  detected: boolean;
  action?:
    | 'alarm'
    | 'timer'
    | 'call'
    | 'sms'
    | 'reminder'
    | 'open_app'
    | 'device_setting'
    | 'camera'
    | 'navigation';
  target?: string;
  requiresConfirmation: boolean;
  runtimeStatus: 'requires_android_bridge' | 'not_applicable';
  summary?: string;
  androidIntentSpec?: string;
}

export interface MemorySuggestionCandidate {
  category: MemoryCategory;
  title: string;
  content: string;
  reasons: string[];
}

export interface RoutingDecision {
  category: TaskCategory;
  complexity: ComplexityLevel;
  selectedModel: ModelId;
  fallbackChain: ModelId[];
  thinkingDepth: ThinkingDepth;
  useSearchGrounding: boolean;
  useMultiStageReasoning: boolean;
  decomposedSteps: string[];
  adaptiveAdjustment?: string;
  rationale: string;
  intentSummary?: string;
  actualGoal?: string;
  approaches?: SolutionApproach[];
  mistakeWarnings?: string[];
  executionStrategy?: 'parallel' | 'sequential' | 'hybrid';
  requiresEssentialClarification?: boolean;
  ambiguity?: AmbiguityAnalysis;
  requiredTools?: ToolRequirement[];
  plannedTasks?: PlannedTaskStep[];
  androidCapability?: AndroidCapabilityRequest;
}

export interface SelfCheckFinding {
  check: string;
  status: 'passed' | 'warning' | 'failed';
  detail: string;
}

export interface SelfCheckReport {
  overallStatus: 'verified' | 'caution' | 'contradiction_detected' | 'uncertain';
  confidenceScore: number;
  calculatedChecks: Array<{ expression: string; expected: number; matchedInText: boolean }>;
  memoryContradictions: Array<{ memoryId: string; memoryTitle: string; detail: string }>;
  findings: SelfCheckFinding[];
  uncertaintyNotice: string | null;
  verifiedClaims?: string[];
  estimates?: string[];
  assumptions?: string[];
  unsupportedClaims?: string[];
}

export interface GroundingSource {
  title: string;
  url: string;
}

export interface ReasoningStage {
  stage: string;
  status: 'completed' | 'skipped' | 'warning';
  durationMs: number;
  summary: string;
}

export interface ProviderHealth {
  modelId: ModelId;
  label: string;
  role: string;
  status: 'healthy' | 'degraded' | 'offline';
  requests: number;
  failures: number;
  avgLatencyMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUsd: number;
  lastError?: string;
  lastCheckedAt: string;
}

export interface RouterConfig {
  primaryModel: ModelId;
  fallbackModel: ModelId;
  autoRoute: boolean;
  enableCache: boolean;
  timeoutMs: number;
  maxRetries: number;
  offlineMode: boolean;
}

export interface PermissionSettings {
  webSearchGrounding: boolean;
  memoryEnabled: boolean;
  memoryAutoSuggest: boolean;
  voiceTranscription: boolean;
  textToSpeech: boolean;
  documentAnalysis: boolean;
  agentExecution: boolean;
  requireConfirmForDestructiveMemory: boolean;
  visionAnalysis?: boolean;
  creativeGeneration?: boolean;
  computerUse?: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action:
    | 'chat_inference'
    | 'deep_research'
    | 'memory_create'
    | 'memory_update'
    | 'memory_delete'
    | 'memory_clear_all'
    | 'memory_export'
    | 'permission_change'
    | 'router_config_change'
    | 'feedback_recorded'
    | 'audio_transcribe'
    | 'audio_tts'
    | 'provider_fallback'
    | 'document_ingest'
    | 'document_delete'
    | 'document_generate'
    | 'agent_execute'
    | 'agent_approve'
    | 'code_apply'
    | 'security_scan'
    | 'security_backup'
    | 'security_threat'
    | 'vision_analyze'
    | 'decision_analyze'
    | 'decision_save'
    | 'creative_generate'
    | 'paper_trade'
    | 'computer_use_action'
    | 'computer_use_approve'
    | 'computer_use_stop'
    | 'computer_use_blocked';
  actor: 'user' | 'system_router' | 'self_check' | 'agent_engine';
  status: 'allowed' | 'blocked' | 'fallback' | 'error';
  detail: string;
  modelUsed?: ModelId;
  latencyMs?: number;
  tokensUsed?: number;
}

export interface AttachmentInput {
  name: string;
  mimeType: string;
  base64Data: string;
  sizeBytes: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  attachments?: Array<{ name: string; mimeType: string; sizeBytes: number }>;
  language?: LanguageAnalysis;
  routing?: RoutingDecision;
  reasoningStages?: ReasoningStage[];
  reasoningSummary?: string;
  selfCheck?: SelfCheckReport;
  sources?: GroundingSource[];
  recalledMemories?: Array<{ id: string; title: string; category: MemoryCategory; score: number }>;
  modelUsed?: ModelId;
  latencyMs?: number;
  tokensUsed?: number;
  cached?: boolean;
  fallbackUsed?: boolean;
  error?: string;
  memorySuggestion?: MemorySuggestionCandidate;
  tokenOptimizationNote?: string;
  androidActionPlan?: AndroidCapabilityRequest;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  rollingSummary?: string;
  summarizedUpToCount?: number;
}

// Phase 4: Deep Web Research Intelligence
export type ResearchMode =
  | 'quick'
  | 'standard'
  | 'deep'
  | 'academic'
  | 'technology'
  | 'news'
  | 'comparative';

export interface ResearchSourceQuality {
  title: string;
  url: string;
  domain: string;
  authorityScore: number;
  tier: 'primary' | 'authoritative' | 'secondary' | 'echo';
  corroboratedBy: number;
  publishedYear?: number;
  freshness?: 'current' | 'recent' | 'historical' | 'unknown';
  notes: string;
}

export interface ResearchRecord {
  id: string;
  query: string;
  mode: ResearchMode;
  subQueries: string[];
  informationGaps?: string[];
  conflictingClaims?: string[];
  outdatedWarning?: string;
  cachedHit?: boolean;
  report: string;
  sources: ResearchSourceQuality[];
  selfCheck: SelfCheckReport;
  latencyMs: number;
  tokensUsed: number;
  createdAt: string;
}

// Phase 5 & V8: Voice Intelligence
export type VoicePreset = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export interface VoicePreferences {
  voice: VoicePreset;
  speed: number;
  style: string;
  autoDetectLanguage: boolean;
  continuousMode: boolean;
  vadAutoStop: boolean;
  silenceTimeoutMs: number;
  saveTranscriptHistory: boolean;
  retentionDays: number;
  latencyBudgetMs: number;
}

export interface VoiceTranscriptSegment {
  text: string;
  language: LanguageCode;
}

export interface VoiceHistoryEntry {
  id: string;
  userText: string;
  assistantText: string;
  detectedLanguage: LanguageCode;
  commandTriggered?: string;
  segments?: VoiceTranscriptSegment[];
  latencyMs?: number;
  providerUsed?: string;
  createdAt: string;
}

// Phase 6 & V7: Document Intelligence
export interface DocumentChunk {
  id: string;
  index: number;
  page: number;
  heading: string;
  text: string;
}

export interface ExtractedTable {
  title: string;
  headers: string[];
  rows: string[][];
}

export interface DocumentEntity {
  type: 'person' | 'organization' | 'date' | 'amount' | 'clause' | 'metric';
  value: string;
  context: string;
}

export interface SpreadsheetColumnStats {
  column: string;
  numericCount: number;
  missingCount: number;
  inconsistentCount: number;
  min?: number;
  max?: number;
  mean?: number;
  sum?: number;
}

export interface SpreadsheetAnalysis {
  sheetName: string;
  sheetNames: string[];
  rowCount: number;
  columnCount: number;
  formulaCount: number;
  formulasSample: Array<{ cell: string; formula: string; value: string }>;
  missingCells: number;
  inconsistentColumns: string[];
  columnStats: SpreadsheetColumnStats[];
  chartSeries?: {
    label: string;
    values: Array<{ name: string; value: number }>;
  };
}

export interface DocumentDeepAnalysis {
  docId: string;
  generatedAt: string;
  contentHash: string;
  executiveSummary: string;
  keyPoints: string[];
  entities: DocumentEntity[];
  dates: string[];
  clauses: string[];
  contradictions: string[];
  spreadsheet?: SpreadsheetAnalysis;
  translatedSummary?: {
    targetLanguage: string;
    text: string;
  };
}

export interface GeneratedDocumentArtifact {
  id: string;
  title: string;
  format: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'pptx';
  fileName: string;
  sizeBytes: number;
  sha256: string;
  verified: boolean;
  downloadUrl: string;
  workspaceId: string;
  createdAt: string;
}

export interface DocumentRecord {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  category: 'pdf' | 'office' | 'spreadsheet' | 'text' | 'image';
  pageCount: number;
  extractedText: string;
  chunks: DocumentChunk[];
  tables: ExtractedTable[];
  summary: string;
  ocrConfidence?: number;
  workspaceId?: string;
  contentHash?: string;
  parserUsed?: string;
  embeddedAssetsNote?: string;
  spreadsheet?: SpreadsheetAnalysis;
  analysis?: DocumentDeepAnalysis;
  createdAt: string;
}

// Phase 7: Autonomous Agent & Workflows
export type AgentRole =
  | 'research'
  | 'coding'
  | 'document'
  | 'learning'
  | 'planning'
  | 'data_analysis'
  | 'personal_assistant';

export type AgentToolName =
  | 'web_search'
  | 'memory_lookup'
  | 'calculate'
  | 'document_analyze'
  | 'code_analyze'
  | 'data_analysis'
  | 'image_understanding'
  | 'android_device'
  | 'send_message'
  | 'modify_file'
  | 'financial_action'
  | 'publish_content'
  | 'create_memory_note';

export type ApprovalCategory =
  | 'messaging'
  | 'file_mutation'
  | 'financial'
  | 'publishing'
  | 'sensitive_device'
  | 'memory_write';

export interface AgentStep {
  id: string;
  order: number;
  title: string;
  agentRole: AgentRole;
  tool: AgentToolName;
  inputSummary: string;
  dependsOn?: string[];
  executionMode?: 'parallel' | 'sequential';
  idempotencyKey?: string;
  retryCount?: number;
  requiresApproval: boolean;
  approvalCategory?: ApprovalCategory;
  status: 'pending' | 'awaiting_approval' | 'running' | 'completed' | 'failed' | 'cancelled';
  output?: string;
  error?: string;
  durationMs?: number;
}

export interface AgentVerificationReport {
  goalAchieved: boolean;
  completedCount: number;
  pendingCount: number;
  failedCount: number;
  unavailableCount: number;
  summary: string;
}

export interface AgentTask {
  id: string;
  goal: string;
  status: 'planned' | 'awaiting_approval' | 'running' | 'interrupted' | 'completed' | 'failed' | 'cancelled';
  steps: AgentStep[];
  finalSummary?: string;
  verificationReport?: AgentVerificationReport;
  maxSteps?: number;
  executionTimeLimitMs?: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  goalTemplate: string;
  enabled: boolean;
  lastRunAt?: string;
}

// Phase 8 & V6: Coding Intelligence & Multi-Language Studio
export type SupportedCodeLanguage =
  | 'kotlin'
  | 'java'
  | 'python'
  | 'javascript'
  | 'typescript'
  | 'cpp'
  | 'html'
  | 'css'
  | 'sql'
  | 'other';

export interface CodeQualityFinding {
  id: string;
  severity: 'high' | 'medium' | 'low';
  kind: 'duplication' | 'performance' | 'error_handling' | 'maintainability';
  location: string;
  title: string;
  suggestion: string;
}

export interface StackTraceFrame {
  raw: string;
  file?: string;
  line?: number;
  symbol?: string;
}

export interface StackTraceAnalysis {
  runtime: 'node_ts' | 'jvm_kotlin' | 'python' | 'unknown';
  errorType: string;
  message: string;
  frames: StackTraceFrame[];
  rootCauseHint: string;
  suggestedFixSteps: string[];
}

export interface AndroidAnalysisReport {
  isAndroidFile: boolean;
  artifactType: 'kotlin_compose' | 'gradle' | 'manifest' | 'none';
  detectedFeatures: string[];
  permissionsFound: string[];
  recommendations: string[];
  apkGenerationNote: string;
}

export interface ArchitectureSummary {
  totalFiles: number;
  languages: Record<string, number>;
  modules: Array<{ area: string; fileCount: number; sampleFiles: string[] }>;
  topDependencies: string[];
  edgeCount: number;
}

export type CodingWorkflowStage =
  | 'understand'
  | 'inspect'
  | 'plan'
  | 'generate'
  | 'apply'
  | 'build'
  | 'test'
  | 'verify'
  | 'report';

export interface CodeChangeRecord {
  id: string;
  filePath: string;
  summary: string;
  previousContent: string;
  updatedContent: string;
  appliedAt: string;
}

// Phase 9: Education & Tutor
export interface TopicMastery {
  id: string;
  subject: string;
  topic: string;
  masteryScore: number;
  attempts: number;
  intervalDays: number;
  nextReviewAt: string;
  lastMistakeNote?: string;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  topic: string;
}

export interface StudyPlanItem {
  id: string;
  subject: string;
  topic: string;
  targetDate: string;
  durationMinutes: number;
  completed: boolean;
}

// Phase 10 & V10: Security Intelligence
export interface SecurityFinding {
  id: string;
  severity: 'high' | 'medium' | 'low' | 'info';
  category: string;
  location: string;
  title: string;
  evidence: string;
  remediation: string;
}

export interface SecurityScanReport {
  id: string;
  scannedAt: string;
  filesScanned: number;
  findings: SecurityFinding[];
  postureSummary: string;
}

export interface SecurityThreatEvent {
  id: string;
  timestamp: string;
  severity: 'high' | 'medium' | 'low';
  category:
    | 'rate_limit'
    | 'path_traversal'
    | 'malicious_upload'
    | 'prompt_injection'
    | 'origin_violation'
    | 'auth_failure'
    | 'permission_block';
  source: string;
  detail: string;
  blocked: boolean;
}

export interface DependencyRiskFinding {
  packageName: string;
  versionSpec: string;
  risk: 'high' | 'medium' | 'low' | 'info';
  reason: string;
}

export interface SecurityBackupManifest {
  id: string;
  createdAt: string;
  sha256: string;
  itemCount: number;
  encryptedMemoryCount: number;
  fileName: string;
}

// V9: Computer Vision Intelligence
export type VisionAnalysisMode =
  | 'general'
  | 'objects'
  | 'ocr'
  | 'diagram_math'
  | 'compare'
  | 'specialized';

export type VisionSpecializedDomain =
  | 'none'
  | 'plant'
  | 'component'
  | 'product'
  | 'vehicle'
  | 'educational';

export interface VisionBoundingBox {
  label: string;
  confidence?: number;
  uncertain?: boolean;
  box2d: [number, number, number, number]; // normalized [ymin, xmin, ymax, xmax] 0-1000
  note?: string;
}

export interface VisionRecord {
  id: string;
  title: string;
  mode: VisionAnalysisMode;
  domain: VisionSpecializedDomain;
  imageWidth?: number;
  imageHeight?: number;
  summary: string;
  visibleFacts: string[];
  uncertainObservations: string[];
  ocrText?: string;
  ocrLanguage?: LanguageCode;
  objects: VisionBoundingBox[];
  objectCounts: Record<string, number>;
  disclaimer?: string;
  latencyMs: number;
  savedToMemory?: boolean;
  createdAt: string;
}

// V11: Evidence-Based Decision Intelligence
export interface DecisionCriterion {
  id: string;
  name: string;
  weight: number; // 1-10
}

export interface DecisionOption {
  id: string;
  name: string;
  description: string;
  pros: string[];
  cons: string[];
  estimatedCost: string;
  dependencies: string[];
  limitations: string[];
  scores: Record<string, number>; // criterionId -> 1..10
  weightedScore?: number;
}

export interface DecisionScenario {
  caseType: 'best' | 'expected' | 'worst';
  summary: string;
  keyDrivers: string[];
  likelihoodNote: string;
}

export interface DecisionOutcomeRecord {
  id: string;
  recordedAt: string;
  chosenOptionId: string;
  actualOutcome: string;
  assumptionAccuracy: 'accurate' | 'partially_accurate' | 'missed';
  lessonsLearned: string;
}

export interface DecisionAnalysisRecord {
  id: string;
  title: string;
  question: string;
  objective: string;
  constraints: string[];
  criteria: DecisionCriterion[];
  options: DecisionOption[];
  recommendedOptionId: string;
  facts: string[];
  assumptions: string[];
  userPreferences: string[];
  uncertainties: string[];
  missingInformation: string[];
  evidenceSources: GroundingSource[];
  contradictionFlags: string[];
  scenarios: DecisionScenario[];
  nextSteps: string[];
  explanationMarkdown: string;
  outcomes: DecisionOutcomeRecord[];
  savedToMemoryId?: string;
  linkedAgentTaskId?: string;
  createdAt: string;
  updatedAt: string;
}

// V12: AI Creative Studio
export type CreativeProviderId =
  | 'gemini-image'
  | 'gemini-image-hd'
  | 'gemini-video-omni'
  | 'gemini-tts'
  | 'lyria-music'
  | 'gemini-script'
  | 'local-canvas-editor';

export type CreativeAssetType =
  | 'image'
  | 'video'
  | 'audio'
  | 'music'
  | 'script'
  | 'storyboard'
  | 'subtitles'
  | 'presentation';

export interface CreativeStoryboardScene {
  sceneNumber: number;
  title: string;
  visualPrompt: string;
  narrationText: string;
  dialogueText?: string;
  cameraDirection: string;
  durationSec: number;
  startSec: number;
  endSec: number;
}

export interface CreativeAsset {
  id: string;
  type: CreativeAssetType;
  title: string;
  provider: CreativeProviderId;
  modelId: string;
  aiGenerated: boolean;
  mimeType: string;
  fileName: string;
  downloadUrl?: string;
  dataUrlPreview?: string;
  textContent?: string;
  durationSec?: number;
  sizeBytes: number;
  sha256: string;
  validated: boolean;
  status: 'ready' | 'interrupted' | 'failed';
  error?: string;
  createdAt: string;
}

export interface CreativeProject {
  id: string;
  title: string;
  concept: string;
  language: LanguageCode;
  stylePreset: string;
  aspectRatio: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
  characterGuide?: string;
  scenes: CreativeStoryboardScene[];
  assets: CreativeAsset[];
  srtContent?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreativeCostEstimate {
  provider: CreativeProviderId;
  modelId: string;
  billingTier: 'free_tier' | 'paid_key_required';
  estimatedUsdRange: string;
  summary: string;
  requiresPaidKeyConfirmation: boolean;
}

// Phase 11: Indian Market Intelligence & Paper Trading
export interface PaperOrder {
  id: string;
  symbol: string;
  exchange: 'NSE' | 'BSE';
  side: 'BUY' | 'SELL';
  quantity: number;
  priceInr: number;
  totalInr: number;
  note: string;
  simulated: true;
  createdAt: string;
}

export interface PaperPosition {
  symbol: string;
  exchange: 'NSE' | 'BSE';
  quantity: number;
  avgPriceInr: number;
  lastReferencePriceInr: number;
}

export interface PaperPortfolioState {
  initialCapitalInr: number;
  cashBalanceInr: number;
  positions: PaperPosition[];
  orders: PaperOrder[];
  watchlist: string[];
}

// V13: Autonomous Computer Intelligence
export type ComputerActionType =
  | 'navigate'
  | 'screenshot'
  | 'inspect_ui'
  | 'click'
  | 'type'
  | 'scroll'
  | 'press_key'
  | 'list_files'
  | 'read_file'
  | 'write_file'
  | 'delete_file'
  | 'code_inspect'
  | 'unsupported_desktop';

export type ComputerRiskLevel = 'safe' | 'requires_approval' | 'blocked' | 'unsupported';

export type ComputerApprovalCategory =
  | 'delete_file'
  | 'send_message'
  | 'publish_content'
  | 'make_purchase'
  | 'change_security_settings'
  | 'irreversible_action';

export interface ComputerCapabilityStatus {
  browserAutomationSupported: boolean;
  browserRuntimeDetail: string;
  sandboxFileManagementSupported: boolean;
  sandboxRoot: string;
  codingEnvironmentSupported: boolean;
  nativeDesktopGuiSupported: boolean;
  nativeDesktopDetail: string;
  emergencyStopped: boolean;
}

export interface ComputerUiElement {
  id: string;
  role: 'button' | 'input' | 'link' | 'menu' | 'form' | 'heading' | 'text' | 'checkbox' | 'select' | 'window';
  label: string;
  selector?: string;
  value?: string;
  box2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000
  clickable: boolean;
  riskTag?: ComputerApprovalCategory;
}

export interface ComputerScreenAnalysis {
  applicationName: string;
  screenTitle: string;
  layoutSummary: string;
  detectedElements: ComputerUiElement[];
  visibleTextSummary: string;
  changesSincePrevious: string[];
  uncertainties: string[];
  analysisSource: 'gemini_multimodal' | 'chromium_dom_inspector' | 'hybrid';
}

export interface ComputerActionVerification {
  verified: boolean;
  summary: string;
  urlChanged: boolean;
  domChanged: boolean;
  screenshotHashChanged: boolean;
  beforeHash: string;
  afterHash: string;
  beforeUrl: string;
  afterUrl: string;
}

export interface ComputerUseStep {
  id: string;
  order: number;
  title: string;
  action: ComputerActionType;
  targetUrl?: string;
  targetSelector?: string;
  targetLabel?: string;
  textInput?: string;
  scrollDeltaY?: number;
  filePath?: string;
  riskLevel: ComputerRiskLevel;
  requiresApproval: boolean;
  approvalCategory?: ComputerApprovalCategory;
  approvalReason?: string;
  approved?: boolean;
  status: 'pending' | 'running' | 'awaiting_approval' | 'completed' | 'failed' | 'cancelled' | 'unsupported';
  output?: string;
  error?: string;
  verification?: ComputerActionVerification;
  retryCount?: number;
  durationMs?: number;
}

export interface ComputerUseTask {
  id: string;
  goal: string;
  targetEnvironment: 'browser' | 'files' | 'coding' | 'mixed' | 'native_desktop';
  targetUrl?: string;
  status: 'planned' | 'running' | 'awaiting_approval' | 'completed' | 'failed' | 'cancelled' | 'interrupted' | 'unsupported';
  steps: ComputerUseStep[];
  unsupportedReason?: string;
  memoryHints?: string[];
  finalSummary?: string;
  savedToMemoryId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ComputerSessionSnapshot {
  sessionId: string;
  url: string;
  title: string;
  viewport: { width: number; height: number };
  screenshotBase64: string;
  screenshotHash: string;
  domSignature: string;
  elements: ComputerUiElement[];
  visibleTextExcerpt: string;
  analysis?: ComputerScreenAnalysis;
  lastVerification?: ComputerActionVerification;
  capturedAt: string;
}

export interface OmegaxPersistentState {
  sessions: ChatSession[];
  memories: MemoryItem[];
  memoryProjects: MemoryProject[];
  feedback: FeedbackEntry[];
  auditLogs: AuditLogEntry[];
  routerConfig: RouterConfig;
  permissions: PermissionSettings;
  providerHealth: Record<ModelId, ProviderHealth>;
  researchHistory: ResearchRecord[];
  voiceHistory: VoiceHistoryEntry[];
  voicePreferences?: VoicePreferences;
  documents: DocumentRecord[];
  generatedDocuments?: GeneratedDocumentArtifact[];
  agentTasks: AgentTask[];
  workflows: WorkflowTemplate[];
  codeChanges: CodeChangeRecord[];
  topicMastery: TopicMastery[];
  studyPlan: StudyPlanItem[];
  securityScans: SecurityScanReport[];
  securityThreats?: SecurityThreatEvent[];
  securityBackups?: SecurityBackupManifest[];
  visionHistory?: VisionRecord[];
  decisions?: DecisionAnalysisRecord[];
  creativeProjects?: CreativeProject[];
  computerUseTasks?: ComputerUseTask[];
  computerEmergencyStopped?: boolean;
  paperPortfolio: PaperPortfolioState;
}

