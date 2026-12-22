export type LogicValue = '0' | '1' | 'x' | 'z';

export interface UserProfile {
  displayName: string;
  bio: string;
  institution: string;
  skillLevel: string;
}

export interface UserSettings {
  theme: string;
  editorFontSize: number;
  autosaveEnabled: boolean;
  autosaveIntervalMs: number;
  tabSize: number;
  verilogStandard: string;
  showMinimap: boolean;
  panelLayoutJson: string;
}

export interface User {
  id: string;
  email: string;
  username: string;
  isLocalDev: boolean;
  createdAt: string;
  profile: UserProfile;
  settings: UserSettings;
}

export interface ProjectFile {
  id: string;
  projectId: string;
  path: string;
  content: string;
  language: string;
  isEntrypoint: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  userId: string;
  name: string;
  description: string;
  projectType: 'rtl' | 'circuit' | 'learning';
  topModule: string;
  languageStandard: string;
  metadataJson: string;
  isArchived: boolean;
  fileCount: number;
  createdAt: string;
  updatedAt: string;
  files?: ProjectFile[];
}

export interface DiagnosticItem {
  source: 'compiler' | 'rtl_lint';
  severity: 'error' | 'warning' | 'info';
  file: string;
  line: number | null;
  title: string;
  message: string;
  explanation: string;
  suggestion: string;
}

export interface DebugAssistResponse {
  targetFile: string;
  editScope: string;
  providerUsed: string;
  explanation: string;
  summary: string;
  hasPatch: boolean;
  patchedContent: string | null;
  unifiedDiff: string;
  generatedCodeBlock?: string;
  diagnostics: DiagnosticItem[];
}

export interface SimulatorStatusInfo {
  hostOs?: string;
  configuredMode: string;
  selectedMode: string | null;
  available: boolean;
  version: string;
  iverilogPath?: string;
  vvpPath?: string;
  wslDistro?: string;
  wslDistros?: string[];
  dockerImage?: string;
  availableModes?: Record<string, { available: boolean; version: string }>;
  supportedStandards: string[];
  limitations: string[];
}

export interface WaveformTransition {
  time: number;
  value: string;
}

export interface WaveformSignal {
  id: string;
  vcdId: string;
  name: string;
  scope: string;
  fullName: string;
  width: number;
  type: string;
  msb?: number | null;
  lsb?: number | null;
  transitions: WaveformTransition[];
}

export interface WaveformData {
  timescale: string;
  date?: string;
  version?: string;
  startTime: number;
  endTime: number;
  truncated?: boolean;
  signals: WaveformSignal[];
}

export interface SimulationResult {
  success: boolean;
  exitCode: number;
  compileStdout: string;
  compileStderr: string;
  simStdout: string;
  simStderr: string;
  diagnostics: DiagnosticItem[];
  hasWaveform: boolean;
  waveformSummary: {
    timescale?: string;
    endTime?: number;
    signalCount?: number;
  };
  durationMs: number;
}

export interface SimulationRecord {
  id: string;
  projectId: string | null;
  engine: string;
  status: string;
  topModule: string;
  standard: string;
  createdAt: string;
  finishedAt: string | null;
  result: SimulationResult;
  waveform?: WaveformData | null;
}

export interface TemplateItem {
  id: string;
  name: string;
  description: string;
  topModule: string;
  files: Array<{
    path: string;
    language: string;
    isEntrypoint: boolean;
    content: string;
  }>;
}

export interface LessonSummary {
  id: string;
  slug: string;
  title: string;
  orderIndex: number;
  category: string;
  difficulty: string;
  estimatedMinutes: number;
  summary: string;
  progress: {
    status: 'not_started' | 'in_progress' | 'completed';
    quizScore: number | null;
  };
}

export interface LessonDeepDiveSection {
  title: string;
  body: string;
  key_takeaway?: string;
}

export interface LessonPitfall {
  mistake: string;
  consequence: string;
  fix: string;
}

export interface LessonDetailedNotes {
  title: string;
  summary_bullets: string[];
  table_headers: string[];
  table_rows: string[][];
  design_checklist: string[];
  annotated_template: string;
}

export interface LessonDetail extends LessonSummary {
  progress: {
    status: 'not_started' | 'in_progress' | 'completed';
    quizScore: number | null;
    notes?: string;
  };
  content: {
    explanation: string[];
    syntax_notes: string[];
    diagram_type: string;
    expected_behavior: string;
    code_example: string;
    playground_template: string;
    learning_objectives?: string[];
    deep_dive_sections?: LessonDeepDiveSection[];
    common_pitfalls?: LessonPitfall[];
    detailed_notes?: LessonDetailedNotes;
    interview_notes?: string[];
    related_challenge_slug?: string;
    suggested_questions?: string[];
    exercise: {
      prompt: string;
      options: string[];
      correct_index: number;
      explanation: string;
    };
  };
}

export interface UploadedNotePdfInfo {
  id: string;
  filename: string;
  sizeBytes: number;
  pageCount: number;
  extractedText: string;
  createdAt: string;
}

export interface AiTrainingItem {
  id: string;
  topic: string;
  answer: string;
  codeSnippet?: string;
  createdAt?: string;
}

export interface LessonAssistResponse {
  lessonSlug: string;
  lessonTitle: string;
  providerUsed: string;
  answer: string;
  codeSnippet: string;
  proposedLabCode?: string | null;
  followUpQuestions: string[];
}

export interface RtlMetrics {
  codeLines: number;
  moduleCount: number;
  inputPorts: number;
  outputPorts: number;
  flipFlopSignals: number;
  combBlocks: number;
  alwaysBlocks: number;
  caseBlocks: number;
  latencyMs: number;
  summary: string;
}

export interface AiProviderStatus {
  configuredDefaultProvider: string;
  configuredModel: string;
  backendHasApiKey: boolean;
  localOllamaAvailable: boolean;
  ollamaModels: string[];
  recommendedOllamaModel: string;
  builtinCapabilities: string[];
  presets: Record<string, { label: string; defaultModel: string; defaultBaseUrl: string; requiresKey: boolean }>;
}

export interface ChallengeSummary {
  id: string;
  slug: string;
  title: string;
  orderIndex: number;
  difficulty: string;
  category: string;
  tags?: string[];
  bookmarked?: boolean;
  relatedSlugs?: string[];
  totalSubmissions?: number;
  acceptanceRate?: number | null;
  userStatus: {
    status: string;
    score: number;
    passedCases: number;
    totalCases: number;
  };
}

export interface ChallengeListResponse {
  challenges: ChallengeSummary[];
  dailyChallengeSlug?: string;
  streakDays?: number;
  solvedCount?: number;
  totalCount?: number;
}

export interface ChallengeSubmissionItem {
  id: string;
  status: string;
  passedCases: number;
  totalCases: number;
  score: number;
  submittedCode?: string;
  compileOutput?: string;
  simOutput?: string;
  hasWaveform?: boolean;
  rtlMetrics?: RtlMetrics;
  testResults?: Array<{ id: string; name: string; passed: boolean }>;
  createdAt: string;
}

export interface ChallengeDetail {
  id: string;
  slug: string;
  title: string;
  orderIndex: number;
  difficulty: string;
  category: string;
  problemStatement: string;
  inputSpec: string;
  outputSpec: string;
  expectedBehavior: string;
  starterCode: string;
  evaluationCriteria: string;
  tags?: string[];
  examples?: Array<{ input: string; output: string; explanation: string }>;
  constraints?: string[];
  hints?: string[];
  editorial?: {
    approachTitle: string;
    overview: string;
    complexity: string;
    steps: string[];
    referencePattern: string;
    referenceSolution?: string;
  };
  sampleTestbench?: string;
  relatedLessonSlug?: string;
  bookmarked?: boolean;
  userNote?: string;
  relatedProblems?: Array<{ slug: string; title: string; difficulty: string }>;
  totalSubmissions?: number;
  acceptanceRate?: number | null;
  submissions: ChallengeSubmissionItem[];
}

export interface StructuredSampleCaseResult {
  id: number;
  input: string;
  actual: string;
  expected: string;
  status: 'pass' | 'fail' | 'info';
}

export interface ChallengeRunResult {
  challengeId: string;
  status: string;
  success: boolean;
  usingCustomTestbench: boolean;
  compileOutput: string;
  simOutput: string;
  simStderr: string;
  caseResults?: StructuredSampleCaseResult[];
  rtlMetrics?: RtlMetrics;
  diagnostics: DiagnosticItem[];
  waveform: WaveformData | null;
  durationMs: number;
  backendMode: string;
}

export interface ChallengeEvalResult {
  submissionId: string;
  challengeId: string;
  status: string;
  passedCases: number;
  totalCases: number;
  score: number;
  testCases: Array<{ id: string; name: string; passed: boolean }>;
  compileOutput: string;
  simOutput: string;
  simStderr: string;
  rtlMetrics?: RtlMetrics;
  diagnostics: DiagnosticItem[];
  waveform: WaveformData | null;
  durationMs: number;
  backendMode: string;
}

export interface DashboardData {
  user: User;
  recentProjects: Array<{
    id: string;
    name: string;
    description: string;
    projectType: 'rtl' | 'circuit' | 'learning';
    topModule: string;
    languageStandard: string;
    fileCount: number;
    updatedAt: string;
  }>;
  recentSimulations: Array<{
    id: string;
    projectId: string | null;
    engine: string;
    status: string;
    topModule: string;
    durationMs: number;
    createdAt: string;
  }>;
  learningProgress: {
    completedLessons: number;
    totalLessons: number;
  };
  challengeProgress: {
    passedChallenges: number;
    totalChallenges: number;
  };
  challengesPreview?: Array<{
    id: string;
    slug: string;
    title: string;
    difficulty: string;
    passed: boolean;
  }>;
  recentActivity: Array<{
    type: string;
    id: string;
    title: string;
    meta: string;
    timestamp: string;
  }>;
}

export interface RemoteAccessDevice {
  deviceId: string;
  label: string;
  ip: string;
  networkKind: string;
  userAgentSummary: string;
  status: 'pending' | 'approved' | 'revoked' | string;
  passcodeVerified: boolean;
  requestedAt: string;
  lastSeenAt: string;
}

export interface RemoteAccessStatus {
  isOwnerHost: boolean;
  allowed: boolean;
  accessCode: string;
  message: string;
  networkKind: string;
  clientIp: string;
  remoteAccessEnabled: boolean;
  requireExplicitApproval: boolean;
  requirePasscode: boolean;
  publicUrl: string;
  lanUrls?: string[];
  tunnelRestarting?: boolean;
  deviceId: string | null;
  deviceToken: string | null;
  deviceStatus: string;
  devices: RemoteAccessDevice[];
}
