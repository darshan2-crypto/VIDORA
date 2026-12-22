import type {
  AiProviderStatus,
  AiTrainingItem,
  ChallengeDetail,
  UploadedNotePdfInfo,
  ChallengeEvalResult,
  ChallengeListResponse,
  ChallengeRunResult,
  DashboardData,
  DebugAssistResponse,
  DiagnosticItem,
  LessonAssistResponse,
  LessonDetail,
  LessonSummary,
  SimulatorStatusInfo,
  Project,
  ProjectFile,
  RemoteAccessStatus,
  SimulationRecord,
  TemplateItem,
  User,
  UserSettings,
  WaveformData,
} from '@/types';

const TOKEN_STORAGE_KEY = 'verilogtutor_auth_token';
const DEVICE_ID_STORAGE_KEY = 'vidora_remote_device_id';
const DEVICE_TOKEN_STORAGE_KEY = 'vidora_remote_device_token';

let sessionDeviceId: string | null = null;
let sessionDeviceToken: string | null = null;

function generateRandomDeviceId(): string {
  const rnd =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 8)}`;
  return `dev-${rnd.slice(0, 24)}`;
}

export function getOrCreateDeviceId(): string {
  if (sessionDeviceId) return sessionDeviceId;
  try {
    let existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      sessionDeviceId = existing;
      return existing;
    }
    existing = generateRandomDeviceId();
    sessionDeviceId = existing;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, existing);
    return existing;
  } catch {
    sessionDeviceId = generateRandomDeviceId();
    return sessionDeviceId;
  }
}

export function getStoredDeviceToken(): string | null {
  try {
    return localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY) || sessionDeviceToken;
  } catch {
    return sessionDeviceToken;
  }
}

export function setStoredDeviceToken(token: string | null): void {
  sessionDeviceToken = token;
  try {
    if (token) localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(DEVICE_TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const API_BASE_URL = import.meta.env.PROD
  ? (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '')
  : '';

export function buildApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const rel = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${rel}`;
}

async function fetchAuthed(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getStoredToken();
  const deviceId = getOrCreateDeviceId();
  const deviceToken = getStoredDeviceToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  headers.set('X-Vidora-Device-Id', deviceId);
  if (deviceToken) {
    headers.set('X-Vidora-Device-Token', deviceToken);
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(buildApiUrl(path), { ...init, headers });
  } catch {
    throw new ApiError(
      0,
      'Cannot reach the VIDORA host server. Check your internet/Wi-Fi connection or make sure VIDORA is running on the main laptop.',
    );
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) msg = typeof errBody.detail === 'string' ? errBody.detail : JSON.stringify(errBody.detail);
      if (res.status === 403 && errBody?.accessCode && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vt:access-gate-changed', { detail: errBody }));
      }
    } catch {
      // fallback
    }
    throw new ApiError(res.status, msg);
  }
  return res;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetchAuthed(path, init);
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

async function requestBlob(path: string, init: RequestInit = {}): Promise<Blob> {
  const res = await fetchAuthed(path, init);
  return await res.blob();
}

export const api = {
  health: () =>
    request<{
      status: string;
      environment: string;
      localDevMode: boolean;
      simulatorAvailable: boolean;
      simulatorMode: string;
      simulatorVersion: string;
    }>('/api/health'),

  simulatorStatus: () => request<SimulatorStatusInfo>('/api/simulator/status'),
  updateSimulatorConfig: async (payload: {
    simulator_mode: 'auto' | 'wsl' | 'native' | 'docker';
    wsl_distro?: string;
    iverilog_path?: string;
    vvp_path?: string;
    docker_sim_image?: string;
  }) => {
    const info = await request<SimulatorStatusInfo>('/api/simulator/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    window.dispatchEvent(new CustomEvent('vt:sim-status-updated', { detail: info }));
    return info;
  },

  // Auth & Users
  register: (payload: { email: string; username: string; password: string; display_name?: string }) =>
    request<{ accessToken: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { identifier: string; password: string }) =>
    request<{ accessToken: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  recoverRequest: (email: string) =>
    request<{ ok: boolean; message: string; devResetToken?: string }>('/api/auth/recover-request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  recoverReset: (token: string, new_password: string) =>
    request<{ ok: boolean; message: string }>('/api/auth/recover-reset', {
      method: 'POST',
      body: JSON.stringify({ token, new_password }),
    }),

  me: () => request<{ user: User }>('/api/auth/me'),

  updateProfile: (payload: { display_name?: string; bio?: string; institution?: string; skill_level?: string }) =>
    request<User>('/api/users/profile', { method: 'PUT', body: JSON.stringify(payload) }),

  updateSettings: (payload: Partial<{
    theme: string;
    editor_font_size: number;
    autosave_enabled: boolean;
    autosave_interval_ms: number;
    tab_size: number;
    verilog_standard: string;
    show_minimap: boolean;
    panel_layout_json: string;
  }>) => request<UserSettings>('/api/users/settings', { method: 'PUT', body: JSON.stringify(payload) }),

  dashboard: () => request<DashboardData>('/api/users/dashboard'),

  // Templates & Projects
  listTemplates: () => request<{ templates: TemplateItem[] }>('/api/templates'),
  listProjects: () => request<{ projects: Project[] }>('/api/projects'),
  getProject: (id: string) => request<Project>(`/api/projects/${id}`),
  createProject: (payload: {
    name: string;
    description?: string;
    project_type?: 'rtl' | 'circuit' | 'learning';
    top_module?: string;
    language_standard?: string;
    template?: string;
    files?: Array<{ path: string; content: string; language?: string; is_entrypoint?: boolean }>;
  }) => request<Project>('/api/projects', { method: 'POST', body: JSON.stringify(payload) }),

  updateProject: (
    id: string,
    payload: Partial<{ name: string; description: string; top_module: string; language_standard: string; metadata_json: string }>,
  ) => request<Project>(`/api/projects/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),

  deleteProject: (id: string) => request<{ ok: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),
  duplicateProject: (id: string) => request<Project>(`/api/projects/${id}/duplicate`, { method: 'POST' }),

  exportProjectZip: async (id: string, filenameFallback = 'project.zip') => {
    const blob = await requestBlob(`/api/projects/${id}/export`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filenameFallback;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  importProject: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<Project>('/api/projects/import', { method: 'POST', body: fd });
  },

  createFile: (projectId: string, payload: { path: string; content: string; language?: string; is_entrypoint?: boolean }) =>
    request<ProjectFile>(`/api/projects/${projectId}/files`, { method: 'POST', body: JSON.stringify(payload) }),

  updateFile: (
    projectId: string,
    fileId: string,
    payload: Partial<{ path: string; content: string; language: string; is_entrypoint: boolean }>,
  ) => request<ProjectFile>(`/api/projects/${projectId}/files/${fileId}`, { method: 'PUT', body: JSON.stringify(payload) }),

  deleteFile: (projectId: string, fileId: string) =>
    request<{ ok: boolean }>(`/api/projects/${projectId}/files/${fileId}`, { method: 'DELETE' }),

  // HDL Simulation & Debug
  compileHdl: (payload: { project_id?: string | null; client_sim_id?: string; top_module: string; standard: string; files: Array<{ path: string; content: string }> }) =>
    request<SimulationRecord>('/api/simulations/compile', { method: 'POST', body: JSON.stringify(payload) }),

  runHdl: (payload: { project_id?: string | null; client_sim_id?: string; top_module: string; standard: string; files: Array<{ path: string; content: string }> }) =>
    request<SimulationRecord>('/api/simulations/run', { method: 'POST', body: JSON.stringify(payload) }),

  listSimulations: () => request<{ simulations: SimulationRecord[] }>('/api/simulations'),
  getSimulation: (id: string) => request<SimulationRecord>(`/api/simulations/${id}`),
  getSimulationWaveform: (id: string) => request<{ simulationId: string; waveform: WaveformData }>(`/api/simulations/${id}/waveform`),
  downloadSimulationVcd: async (id: string) => {
    const blob = await requestBlob(`/api/simulations/${id}/waveform?raw=true`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sim_${id.slice(0, 8)}.vcd`;
    a.click();
    URL.revokeObjectURL(url);
  },
  getChallengeSubmissionWaveform: (submissionId: string) =>
    request<{ submissionId: string; waveform: WaveformData }>(`/api/challenges/submissions/${submissionId}/waveform`),
  cancelSimulation: (id: string) => request<{ ok: boolean; cancelled: boolean; status: string }>(`/api/simulations/${id}/cancel`, { method: 'POST' }),
  getAiStatus: () => request<AiProviderStatus>('/api/ai/status'),
  testAiConnection: (payload: { provider: string; model?: string; base_url?: string; api_key?: string }) =>
    request<{ ok: boolean; provider: string; model?: string; message: string }>('/api/ai/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listAiTraining: () => request<{ items: AiTrainingItem[] }>('/api/ai/training'),
  addAiTraining: (payload: { topic: string; answer: string; code_snippet?: string }) =>
    request<{ item: AiTrainingItem; items: AiTrainingItem[] }>('/api/ai/training', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAiTraining: (itemId: string) =>
    request<{ items: AiTrainingItem[] }>(`/api/ai/training/${itemId}`, {
      method: 'DELETE',
    }),
  analyzeDebug: (payload: { files: Array<{ path: string; content: string }>; compile_stderr?: string; sim_stderr?: string }) =>
    request<{ diagnostics: DiagnosticItem[] }>('/api/debug/analyze', { method: 'POST', body: JSON.stringify(payload) }),
  assistDebug: (payload: {
    target_file_path: string;
    target_file_content: string;
    context_files?: Array<{ path: string; content: string }>;
    compile_stderr?: string;
    sim_stderr?: string;
    sim_stdout?: string;
    user_question?: string;
    assist_mode?: 'debug' | 'explain' | 'testbench' | 'waveform' | 'socratic' | 'optimize' | 'general';
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    waveform_summary?: Record<string, unknown>;
    challenge_context?: Record<string, unknown>;
    provider?: string;
    model?: string;
    base_url?: string;
    api_key?: string;
  }) => request<DebugAssistResponse>('/api/debug/assist', { method: 'POST', body: JSON.stringify(payload) }),

  // Visual Circuits
  validateCircuit: (nodes: unknown[], edges: unknown[]) =>
    request<{ valid: boolean; errors: Array<{ code: string; message: string }>; warnings: Array<{ code: string; message: string }> }>(
      '/api/circuits/validate',
      { method: 'POST', body: JSON.stringify({ nodes, edges }) },
    ),
  simulateCircuit: (nodes: unknown[], edges: unknown[], ticks = 16) =>
    request<{ valid: boolean; finalStates: Record<string, string>; waveform: WaveformData | null }>(
      '/api/circuits/simulate',
      { method: 'POST', body: JSON.stringify({ nodes, edges, ticks }) },
    ),
  exportCircuitVerilog: (nodes: unknown[], edges: unknown[], module_name = 'visual_circuit') =>
    request<{ valid: boolean; verilog: string }>('/api/circuits/export-verilog', {
      method: 'POST',
      body: JSON.stringify({ nodes, edges, module_name }),
    }),

  // Learning & Challenges
  listLessons: () => request<{ lessons: LessonSummary[] }>('/api/lessons'),
  getLesson: (id: string) => request<LessonDetail>(`/api/lessons/${id}`),
  updateLessonProgress: (id: string, payload: { status: 'not_started' | 'in_progress' | 'completed'; quiz_score?: number; notes?: string }) =>
    request<{ lessonId: string; status: string; quizScore: number | null; notes?: string }>(`/api/lessons/${id}/progress`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  assistLessonDoubt: (
    id: string,
    payload: {
      question: string;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      lab_code?: string;
      lab_challenge_title?: string;
      lab_compile_error?: string;
      lab_sim_output?: string;
      lab_failed_cases?: string[];
      provider?: string;
      model?: string;
      base_url?: string;
      api_key?: string;
    },
  ) => request<LessonAssistResponse>(`/api/lessons/${id}/assist`, { method: 'POST', body: JSON.stringify(payload) }),

  listChallenges: () => request<ChallengeListResponse>('/api/challenges'),
  listMySubmissions: () =>
    request<{
      submissions: Array<{
        id: string;
        challengeId: string;
        challengeSlug: string;
        challengeTitle: string;
        status: string;
        passedCases: number;
        totalCases: number;
        score: number;
        hasWaveform?: boolean;
        createdAt: string;
      }>;
    }>('/api/challenges/submissions/me'),
  getChallenge: (id: string) => request<ChallengeDetail>(`/api/challenges/${id}`),
  toggleChallengeBookmark: (id: string) =>
    request<{ challengeId: string; slug: string; bookmarked: boolean }>(`/api/challenges/${id}/bookmark`, { method: 'POST' }),
  saveChallengeNote: (id: string, note: string) =>
    request<{ challengeId: string; slug: string; note: string }>(`/api/challenges/${id}/note`, {
      method: 'PUT',
      body: JSON.stringify({ note }),
    }),
  uploadNotePdf: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<UploadedNotePdfInfo>('/api/notes/pdf', { method: 'POST', body: fd });
  },
  fetchNotePdfBlob: (attId: string) => requestBlob(`/api/notes/pdf/${attId}`),
  deleteNotePdf: (attId: string) => request<{ deleted: boolean; id: string }>(`/api/notes/pdf/${attId}`, { method: 'DELETE' }),
  exportNotesPdfBlob: (payload: { title: string; notes: unknown[]; scratchpad: string }) =>
    requestBlob('/api/notes/export-pdf', { method: 'POST', body: JSON.stringify(payload) }),
  runChallenge: (
    id: string,
    payload: {
      code: string;
      standard?: string;
      custom_testbench?: string;
      structured_cases?: Array<{ inputs: Record<string, string>; expected: Record<string, string> }>;
    },
  ) => request<ChallengeRunResult>(`/api/challenges/${id}/run`, { method: 'POST', body: JSON.stringify(payload) }),
  submitChallenge: (id: string, payload: { code: string; standard?: string }) =>
    request<ChallengeEvalResult>(`/api/challenges/${id}/submit`, { method: 'POST', body: JSON.stringify(payload) }),

  getAccessStatus: async (): Promise<RemoteAccessStatus> => {
    const res = await request<RemoteAccessStatus>('/api/access/status');
    setStoredDeviceToken(res.deviceToken || null);
    return res;
  },
  requestAccessApproval: async (label: string): Promise<RemoteAccessStatus> => {
    const res = await request<RemoteAccessStatus>('/api/access/request', {
      method: 'POST',
      body: JSON.stringify({ label }),
    });
    setStoredDeviceToken(res.deviceToken || null);
    return res;
  },
  unlockAccessPasscode: async (passcode: string, label: string): Promise<RemoteAccessStatus> => {
    const res = await request<RemoteAccessStatus>('/api/access/unlock', {
      method: 'POST',
      body: JSON.stringify({ passcode, label }),
    });
    setStoredDeviceToken(res.deviceToken || null);
    return res;
  },
  updateAccessConfig: (payload: {
    remote_access_enabled?: boolean;
    require_explicit_approval?: boolean;
    require_passcode?: boolean;
    new_passcode?: string;
  }) =>
    request<RemoteAccessStatus>('/api/access/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  decideAccessDevice: (deviceId: string, action: 'approve' | 'revoke' | 'remove') =>
    request<RemoteAccessStatus>(`/api/access/devices/${encodeURIComponent(deviceId)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
  restartPublicTunnel: () =>
    request<RemoteAccessStatus>('/api/access/tunnel/restart', {
      method: 'POST',
    }),
};
