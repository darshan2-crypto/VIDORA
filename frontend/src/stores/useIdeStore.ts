import { create } from 'zustand';
import { api } from '@/services/api';
import type {
  DiagnosticItem,
  Project,
  ProjectFile,
  SimulationRecord,
  WaveformData,
} from '@/types';

export interface SyncedRtlSnapshot {
  projectId: string | null;
  projectName: string;
  filePath: string;
  content: string;
  files: Array<{ path: string; content: string }>;
  version: number;
}

const SYNCED_RTL_STORAGE_KEY = 'vidora_synced_rtl_v1';

export const BLANK_FILE_ID = 'scratch_main';

function isTestbenchPathOrCode(path: string, content: string): boolean {
  const base = path.replace(/\\/g, '/').split('/').pop() || path;
  if (/^(tb_|.*_tb\.(?:v|sv)$)/i.test(base)) return true;
  if (/\$dumpvars\b|\binitial\s+begin\b/.test(content) && !/\b(?:input|output|inout)\b/.test(content)) return true;
  return false;
}

export function getEffectiveFileContent(
  file: ProjectFile | undefined | null,
  unsavedContent: Record<string, string>,
  clearedFileIds: Record<string, boolean>,
): string {
  if (!file) return '';
  if (Object.prototype.hasOwnProperty.call(unsavedContent, file.id)) {
    return unsavedContent[file.id];
  }
  if (clearedFileIds[file.id]) {
    return '';
  }
  return file.content;
}

export function hasRunnableTestbench(files: Array<{ path: string; content: string }>): boolean {
  return files.some((f) => {
    const clean = f.content
      .replace(/\/\/[^\n]*/g, ' ')
      .replace(/\/\*[\s\S]*?\*\//g, ' ');
    if (!/\bmodule\s+[a-zA-Z_][a-zA-Z0-9_]*\b/.test(clean)) return false;
    return (
      /\binitial\b|\$dumpfile\b|\$dumpvars\b|\$finish\b|\$stop\b|\$monitor\b|\$display\b|always\s*#/.test(
        clean,
      )
    );
  });
}

export function buildSyncedRtlSnapshot(
  proj: Project | null,
  scratchFiles: ProjectFile[],
  activeFileId: string | null,
  unsavedContent: Record<string, string>,
  clearedFileIds: Record<string, boolean>,
  prevVersion: number,
): SyncedRtlSnapshot | null {
  if (proj && proj.projectType === 'circuit') return null;
  const sourceList = proj ? (proj.files || []) : scratchFiles;
  const hdlFiles = sourceList
    .filter((f) => /\.(v|sv|vh|svh)$/i.test(f.path))
    .map((f) => ({ id: f.id, path: f.path, content: getEffectiveFileContent(f, unsavedContent, clearedFileIds) }));
  if (hdlFiles.length === 0 || hdlFiles.every((f) => f.content.trim().length === 0)) {
    return null;
  }

  const activeFile = hdlFiles.find((f) => f.id === activeFileId);
  const chosen =
    (activeFile && activeFile.content.trim() && !isTestbenchPathOrCode(activeFile.path, activeFile.content)
      ? activeFile
      : null) ||
    hdlFiles.find((f) => f.content.trim() && !isTestbenchPathOrCode(f.path, f.content)) ||
    activeFile ||
    hdlFiles[0];

  const snapshot: SyncedRtlSnapshot = {
    projectId: proj?.id ?? null,
    projectName: proj?.name ?? 'Custom Verilog RTL',
    filePath: chosen.path,
    content: chosen.content,
    files: hdlFiles.map(({ path, content }) => ({ path, content })),
    version: prevVersion + 1,
  };
  try {
    localStorage.setItem(SYNCED_RTL_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
  return snapshot;
}

function loadInitialSyncedRtl(): SyncedRtlSnapshot | null {
  try {
    const raw = localStorage.getItem(SYNCED_RTL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SyncedRtlSnapshot;
      if (parsed && typeof parsed.content === 'string') return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

interface IdeState {
  projects: Project[];
  activeProject: Project | null;
  scratchSessionId: number;
  scratchFiles: ProjectFile[];
  scratchTopModule: string;
  scratchStandard: string;
  openFileIds: string[];
  activeFileId: string | null;
  unsavedContent: Record<string, string>;
  clearedFileIds: Record<string, boolean>;
  syncedRtl: SyncedRtlSnapshot | null;
  simulating: boolean;
  compiling: boolean;
  activeSimId: string | null;
  lastSimulation: SimulationRecord | null;
  consoleLines: string[];
  diagnostics: DiagnosticItem[];
  waveform: WaveformData | null;
  bottomTab: 'console' | 'tests' | 'debug' | 'waveform';
  loadingProject: boolean;
  savingFileId: string | null;
  error: string | null;
  editorNotice: string | null;

  loadProjects: () => Promise<void>;
  openBlankPlayground: (standard?: string) => Promise<void>;
  openProject: (projectId: string) => Promise<void>;
  openSimulation: (simId: string) => Promise<void>;
  clearActiveProjectIfDeleted: (projectId: string) => void;
  syncProjectMeta: (updated: Project) => void;
  createAndOpenProject: (payload: {
    name: string;
    description?: string;
    project_type?: 'rtl' | 'circuit' | 'learning';
    template?: string;
    top_module?: string;
    language_standard?: string;
    files?: Array<{ path: string; content: string; language?: string; is_entrypoint?: boolean }>;
  }) => Promise<Project>;
  saveBlankWorkspaceAsProject: (name: string) => Promise<Project>;
  selectFileTab: (fileId: string) => void;
  closeFileTab: (fileId: string) => void;
  updateBuffer: (fileId: string, content: string) => void;
  saveFile: (fileId: string) => Promise<void>;
  saveAllDirty: () => Promise<void>;
  addFile: (path: string, content?: string, language?: string) => Promise<ProjectFile | null>;
  renameFile: (fileId: string, newPath: string) => Promise<void>;
  removeFile: (fileId: string) => Promise<void>;
  updateProjectMeta: (partial: Partial<{ name: string; top_module: string; language_standard: string }>) => Promise<void>;
  compileProject: () => Promise<void>;
  runSimulation: () => Promise<void>;
  stopSimulation: () => Promise<void>;
  resetEditorAndSession: () => void;
  revertActiveFileToSaved: () => void;
  resetSimulationState: () => void;
  clearConsole: () => void;
  clearEditorNotice: () => void;
  setBottomTab: (tab: 'console' | 'tests' | 'debug' | 'waveform') => void;
  setSyncedRtlSource: (filePath: string, content: string) => void;
  refreshSyncedRtlFromWorkspace: () => void;
}

let bootLock: Promise<void> | null = null;
const cancelledSimIds = new Set<string>();
const makeSimId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `sim_${Date.now().toString(16)}_${Math.random().toString(16).slice(2, 14)}`;

export function resolveTopModuleForExecution(
  activeProjectTopModule: string | undefined,
  files: Array<{ id: string; path: string; content: string }>,
  activeFileId: string | null,
): string {
  const cur = (activeProjectTopModule || '').trim();
  const mods: Array<{
    name: string;
    fileId: string;
    path: string;
    body: string;
    isTb: boolean;
    isEmpty: boolean;
  }> = [];

  for (const f of files) {
    const clean = f.content
      .replace(/\/\/[^\n]*/g, ' ')
      .replace(/\/\*[\s\S]*?\*\//g, ' ');
    for (const m of clean.matchAll(/\bmodule\s+([a-zA-Z_][a-zA-Z0-9_]*)\b([\s\S]*?)\bendmodule\b/g)) {
      const name = m[1];
      const body = m[2] || '';
      const strippedBody = body.replace(/\s+/g, '').replace(/^\([^)]*\);?/, '');
      const hasTbConstructs = /\binitial\b|\$dumpfile|\$monitor|\$display|\$stop|\$finish|\$shm_open/.test(body);
      mods.push({
        name,
        fileId: f.id,
        path: f.path,
        body,
        isTb: /tb/i.test(name) || /tb_|_tb|test/i.test(f.path) || hasTbConstructs,
        isEmpty: strippedBody.length === 0,
      });
    }
  }

  if (mods.length === 0) return cur;

  const activeMods = activeFileId ? mods.filter((m) => m.fileId === activeFileId) : [];
  const activeNonEmptyTbs = activeMods.filter((m) => m.isTb && !m.isEmpty);
  // 1. If the open file contains an active testbench and configured top_module isn't in this file, prefer it
  if (activeNonEmptyTbs.length > 0) {
    if (cur && activeNonEmptyTbs.some((m) => m.name === cur)) return cur;
    return activeNonEmptyTbs[activeNonEmptyTbs.length - 1].name;
  }

  // 2. If the open file is a DUT module, prefer a testbench that instantiates it (unless configured top already matches)
  const activeDut = activeMods.find((m) => !m.isTb);
  if (activeDut) {
    const curMod = mods.find((m) => m.name === cur);
    const curInstantiatesActive =
      curMod && new RegExp(`\\b${activeDut.name}\\b\\s+(?:#\\s*\\([^;]*\\)\\s*)?[a-zA-Z_]\\w*\\s*\\(`).test(curMod.body);
    if (cur && curInstantiatesActive) return cur;
    const matchingTb = mods.find(
      (m) =>
        m.isTb &&
        !m.isEmpty &&
        new RegExp(`\\b${activeDut.name}\\b\\s+(?:#\\s*\\([^;]*\\)\\s*)?[a-zA-Z_]\\w*\\s*\\(`).test(m.body),
    );
    if (matchingTb) return matchingTb.name;
  }

  // 3. Respect configured topModule when present & valid
  const curMod = cur ? mods.find((m) => m.name === cur) : undefined;
  if (curMod && !curMod.isEmpty) return cur;

  // 4. Prefer any non-empty testbench, then any testbench, then active module, then last module
  const firstGoodTb = mods.find((m) => m.isTb && !m.isEmpty);
  if (firstGoodTb) return firstGoodTb.name;
  const anyTb = mods.find((m) => m.isTb);
  if (anyTb) return anyTb.name;
  if (activeMods.length > 0) return activeMods[0].name;
  return mods[mods.length - 1].name;
}

function createBlankScratchFile(standard = '2005'): ProjectFile {
  return {
    id: BLANK_FILE_ID,
    projectId: '',
    path: 'main.v',
    content: '',
    language: standard === 'sv2012' ? 'systemverilog' : 'verilog',
    isEntrypoint: true,
    createdAt: '',
    updatedAt: '',
  };
}

export const useIdeStore = create<IdeState>((set, get) => ({
  projects: [],
  activeProject: null,
  scratchSessionId: 1,
  scratchFiles: [createBlankScratchFile('2005')],
  scratchTopModule: '',
  scratchStandard: '2005',
  openFileIds: [BLANK_FILE_ID],
  activeFileId: BLANK_FILE_ID,
  unsavedContent: {},
  clearedFileIds: {},
  syncedRtl: loadInitialSyncedRtl(),
  simulating: false,
  compiling: false,
  activeSimId: null,
  lastSimulation: null,
  consoleLines: ['[VIDORA] Blank RTL workspace ready. Write any Verilog/SystemVerilog code or open a saved project.'],
  diagnostics: [],
  waveform: null,
  bottomTab: 'console',
  loadingProject: false,
  savingFileId: null,
  error: null,
  editorNotice: null,

  loadProjects: async () => {
    try {
      const res = await api.listProjects();
      set({ projects: res.projects, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to load projects' });
    }
  },

  openBlankPlayground: async (standard = '2005') => {
    if (bootLock) {
      await bootLock;
      return;
    }
    bootLock = (async () => {
      try {
        localStorage.removeItem(SYNCED_RTL_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
      const blankFile = createBlankScratchFile(standard);
      set((state) => ({
        scratchSessionId: state.scratchSessionId + 1,
        activeProject: null,
        scratchFiles: [blankFile],
        scratchTopModule: '',
        scratchStandard: standard,
        openFileIds: [BLANK_FILE_ID],
        activeFileId: BLANK_FILE_ID,
        unsavedContent: {},
        clearedFileIds: {},
        syncedRtl: null,
        lastSimulation: null,
        waveform: null,
        diagnostics: [],
        bottomTab: 'console',
        loadingProject: false,
        error: null,
        editorNotice: null,
        consoleLines: [
          '[VIDORA] Blank RTL workspace ready. Write any Verilog/SystemVerilog code or select a saved project.',
        ],
      }));
      await get().loadProjects();
    })();
    return bootLock.finally(() => {
      bootLock = null;
    });
  },

  clearActiveProjectIfDeleted: (projectId) => {
    const active = get().activeProject;
    if (active && active.id === projectId) {
      set({
        activeProject: null,
        openFileIds: [],
        activeFileId: null,
        unsavedContent: {},
        syncedRtl: null,
        lastSimulation: null,
        waveform: null,
        diagnostics: [],
      });
      try {
        localStorage.removeItem(SYNCED_RTL_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    set((s) => ({ projects: s.projects.filter((p) => p.id !== projectId) }));
  },

  syncProjectMeta: (updated) => {
    set((s) => ({
      activeProject: s.activeProject?.id === updated.id ? { ...s.activeProject, ...updated, files: s.activeProject.files } : s.activeProject,
      projects: s.projects.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)),
    }));
  },

  openSimulation: async (simId) => {
    try {
      const sim = await api.getSimulation(simId);
      if (sim.projectId && get().activeProject?.id !== sim.projectId) {
        await get().openProject(sim.projectId);
      }
      const r = sim.result;
      const lines: string[] = [
        `[History] Loaded simulation ${sim.id.slice(0, 8)} (${sim.status}, ${r.durationMs} ms).`,
      ];
      if (r.compileStdout) lines.push(r.compileStdout);
      if (r.compileStderr) lines.push(r.compileStderr);
      if (r.simStdout) lines.push(r.simStdout);
      if (r.simStderr) lines.push(r.simStderr);
      set({
        lastSimulation: sim,
        diagnostics: r.diagnostics,
        waveform: sim.waveform ?? null,
        consoleLines: lines,
        bottomTab: sim.waveform && sim.waveform.signals.length > 0 ? 'waveform' : 'console',
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to load simulation trace' });
    }
  },

  openProject: async (projectId) => {
    set({ loadingProject: true, error: null, editorNotice: null });
    try {
      const hasProj = get().projects.some((p) => p.id === projectId);
      const [proj] = await Promise.all([
        api.getProject(projectId),
        hasProj ? Promise.resolve() : get().loadProjects(),
      ]);
      const files = proj.files || [];
      const entry = files.find((f) => f.isEntrypoint) || files[0];
      const nextActiveId = entry ? entry.id : null;
      const syncedRtl = buildSyncedRtlSnapshot(proj, [], nextActiveId, {}, {}, get().syncedRtl?.version ?? 0);
      if (!syncedRtl) {
        try {
          localStorage.removeItem(SYNCED_RTL_STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      set({
        activeProject: proj,
        scratchTopModule: proj.topModule || '',
        openFileIds: files.slice(0, 6).map((f) => f.id),
        activeFileId: nextActiveId,
        unsavedContent: {},
        clearedFileIds: {},
        syncedRtl,
        lastSimulation: null,
        waveform: null,
        diagnostics: [],
        bottomTab: 'console',
        loadingProject: false,
        consoleLines: [`[Project] Opened "${proj.name}" (${files.length} files, top: ${proj.topModule || 'auto'}).`],
      });
    } catch (err) {
      set({ loadingProject: false, error: err instanceof Error ? err.message : 'Failed to open project' });
    }
  },

  createAndOpenProject: async (payload) => {
    const proj = await api.createProject(payload);
    await get().loadProjects();
    const files = proj.files || [];
    const entry = files.find((f) => f.isEntrypoint) || files[0];
    const nextActiveId = entry ? entry.id : null;
    const syncedRtl = buildSyncedRtlSnapshot(proj, [], nextActiveId, {}, {}, get().syncedRtl?.version ?? 0);
    if (!syncedRtl) {
      try {
        localStorage.removeItem(SYNCED_RTL_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    set({
      activeProject: proj,
      scratchTopModule: proj.topModule || '',
      openFileIds: files.map((f) => f.id),
      activeFileId: nextActiveId,
      unsavedContent: {},
      clearedFileIds: {},
      syncedRtl,
      lastSimulation: null,
      waveform: null,
      diagnostics: [],
      bottomTab: 'console',
      editorNotice: null,
      consoleLines: [`[Project] Created "${proj.name}" (${files.length} files).`],
    });
    return proj;
  },

  saveBlankWorkspaceAsProject: async (name) => {
    const { scratchFiles, unsavedContent, clearedFileIds, scratchTopModule, scratchStandard, activeFileId } = get();
    const filesPayload = scratchFiles.map((f) => ({
      path: f.path,
      content: getEffectiveFileContent(f, unsavedContent, clearedFileIds),
      language: f.language || (/\.(sv|svh)$/i.test(f.path) ? 'systemverilog' : 'verilog'),
      is_entrypoint: Boolean(f.isEntrypoint),
    }));
    const resolvedTop =
      scratchTopModule ||
      resolveTopModuleForExecution('', filesPayload.map((f, i) => ({ id: scratchFiles[i]?.id || `f_${i}`, path: f.path, content: f.content })), activeFileId);
    return await get().createAndOpenProject({
      name: name.trim(),
      project_type: 'rtl',
      top_module: resolvedTop,
      language_standard: scratchStandard,
      files: filesPayload,
    });
  },

  selectFileTab: (fileId) => {
    const { openFileIds, activeProject, scratchFiles, unsavedContent, clearedFileIds, syncedRtl } = get();
    const nextSynced = buildSyncedRtlSnapshot(
      activeProject,
      scratchFiles,
      fileId,
      unsavedContent,
      clearedFileIds,
      syncedRtl?.version ?? 0,
    );
    set({
      openFileIds: openFileIds.includes(fileId) ? openFileIds : [...openFileIds, fileId],
      activeFileId: fileId,
      syncedRtl: nextSynced ?? syncedRtl,
    });
  },

  closeFileTab: (fileId) => {
    const { openFileIds, activeFileId } = get();
    const next = openFileIds.filter((id) => id !== fileId);
    let nextActive = activeFileId;
    if (activeFileId === fileId) {
      nextActive = next.length > 0 ? next[next.length - 1] : null;
    }
    set({ openFileIds: next, activeFileId: nextActive });
  },

  updateBuffer: (fileId, content) => {
    set((state) => {
      const nextCleared = { ...state.clearedFileIds };
      delete nextCleared[fileId];

      if (!state.activeProject) {
        const nextScratchFiles = state.scratchFiles.map((f) =>
          f.id === fileId ? { ...f, content } : f,
        );
        const nextUnsaved = { ...state.unsavedContent };
        delete nextUnsaved[fileId];
        const nextSynced = buildSyncedRtlSnapshot(
          null,
          nextScratchFiles,
          fileId,
          nextUnsaved,
          nextCleared,
          state.syncedRtl?.version ?? 0,
        );
        if (!nextSynced) {
          try {
            localStorage.removeItem(SYNCED_RTL_STORAGE_KEY);
          } catch {
            // ignore
          }
        }
        return {
          scratchFiles: nextScratchFiles,
          unsavedContent: nextUnsaved,
          clearedFileIds: nextCleared,
          editorNotice: null,
          syncedRtl: nextSynced,
        };
      }

      const orig = state.activeProject.files?.find((f) => f.id === fileId)?.content;
      const nextUnsaved = { ...state.unsavedContent };
      if (orig !== undefined && content === orig) {
        delete nextUnsaved[fileId];
      } else {
        nextUnsaved[fileId] = content;
      }
      const nextSynced = buildSyncedRtlSnapshot(
        state.activeProject,
        state.scratchFiles,
        fileId,
        nextUnsaved,
        nextCleared,
        state.syncedRtl?.version ?? 0,
      );
      if (!nextSynced) {
        try {
          localStorage.removeItem(SYNCED_RTL_STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      return {
        unsavedContent: nextUnsaved,
        clearedFileIds: nextCleared,
        editorNotice: null,
        syncedRtl: nextSynced,
      };
    });
  },

  saveFile: async (fileId) => {
    const { activeProject, unsavedContent, clearedFileIds } = get();
    if (!activeProject || clearedFileIds[fileId] || !(fileId in unsavedContent)) return;
    const savedSnapshot = unsavedContent[fileId];
    set({ savingFileId: fileId });
    try {
      const updated = await api.updateFile(activeProject.id, fileId, { content: savedSnapshot });
      set((state) => {
        const nextUnsaved = { ...state.unsavedContent };
        if (nextUnsaved[fileId] === savedSnapshot) {
          delete nextUnsaved[fileId];
        }
        const nextProj = state.activeProject
          ? {
              ...state.activeProject,
              files: (state.activeProject.files || []).map((f) => (f.id === fileId ? updated : f)),
            }
          : null;
        return { activeProject: nextProj, unsavedContent: nextUnsaved, savingFileId: null };
      });
    } catch (err) {
      set({ savingFileId: null, error: err instanceof Error ? err.message : 'Save failed' });
    }
  },

  saveAllDirty: async () => {
    const { activeProject, unsavedContent, clearedFileIds } = get();
    if (!activeProject) return;
    const dirtyIds = Object.keys(unsavedContent).filter((fid) => !clearedFileIds[fid]);
    for (const fid of dirtyIds) {
      await get().saveFile(fid);
    }
  },

  addFile: async (path, content = '', language = 'verilog') => {
    const proj = get().activeProject;
    if (!proj) {
      const cleanPath = path.trim();
      if (!cleanPath) return null;
      const existing = get().scratchFiles.find((f) => f.path === cleanPath);
      if (existing) {
        throw new Error(`File '${cleanPath}' already exists in workspace.`);
      }
      const created: ProjectFile = {
        id: `scratch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        projectId: '',
        path: cleanPath,
        content,
        language,
        isEntrypoint: false,
        createdAt: '',
        updatedAt: '',
      };
      set((state) => ({
        scratchFiles: [...state.scratchFiles, created],
        openFileIds: [...state.openFileIds, created.id],
        activeFileId: created.id,
        editorNotice: null,
      }));
      return created;
    }
    const created = await api.createFile(proj.id, { path, content, language });
    set((state) => ({
      activeProject: state.activeProject
        ? { ...state.activeProject, files: [...(state.activeProject.files || []), created] }
        : null,
      openFileIds: [...state.openFileIds, created.id],
      activeFileId: created.id,
    }));
    return created;
  },

  renameFile: async (fileId, newPath) => {
    const proj = get().activeProject;
    if (!proj) {
      const cleanPath = newPath.trim();
      if (!cleanPath) return;
      set((state) => ({
        scratchFiles: state.scratchFiles.map((f) =>
          f.id === fileId
            ? { ...f, path: cleanPath, language: /\.(sv|svh)$/i.test(cleanPath) ? 'systemverilog' : 'verilog' }
            : f,
        ),
      }));
      return;
    }
    const updated = await api.updateFile(proj.id, fileId, { path: newPath });
    set((state) => ({
      activeProject: state.activeProject
        ? {
            ...state.activeProject,
            files: (state.activeProject.files || []).map((f) => (f.id === fileId ? updated : f)),
          }
        : null,
    }));
  },

  removeFile: async (fileId) => {
    const proj = get().activeProject;
    if (!proj) {
      get().closeFileTab(fileId);
      set((state) => {
        const nextUnsaved = { ...state.unsavedContent };
        delete nextUnsaved[fileId];
        const nextCleared = { ...state.clearedFileIds };
        delete nextCleared[fileId];
        return {
          unsavedContent: nextUnsaved,
          clearedFileIds: nextCleared,
          scratchFiles: state.scratchFiles.filter((f) => f.id !== fileId),
        };
      });
      return;
    }
    await api.deleteFile(proj.id, fileId);
    get().closeFileTab(fileId);
    set((state) => {
      const nextUnsaved = { ...state.unsavedContent };
      delete nextUnsaved[fileId];
      const nextCleared = { ...state.clearedFileIds };
      delete nextCleared[fileId];
      return {
        unsavedContent: nextUnsaved,
        clearedFileIds: nextCleared,
        activeProject: state.activeProject
          ? {
              ...state.activeProject,
              files: (state.activeProject.files || []).filter((f) => f.id !== fileId),
            }
          : null,
      };
    });
  },

  updateProjectMeta: async (partial) => {
    const proj = get().activeProject;
    if (!proj) {
      set((state) => ({
        scratchTopModule: partial.top_module !== undefined ? partial.top_module : state.scratchTopModule,
        scratchStandard: partial.language_standard !== undefined ? partial.language_standard : state.scratchStandard,
      }));
      return;
    }
    const updated = await api.updateProject(proj.id, partial);
    set({ activeProject: updated });
    await get().loadProjects();
  },

  compileProject: async () => {
    const {
      activeProject,
      scratchFiles,
      scratchTopModule,
      scratchStandard,
      unsavedContent,
      clearedFileIds,
      activeFileId,
    } = get();
    if (activeProject) {
      await get().saveAllDirty();
    }
    const sourceFiles = activeProject ? (activeProject.files || []) : scratchFiles;
    const hdlFileObjs = sourceFiles
      .filter((f) => /\.(v|sv|vh|svh)$/i.test(f.path))
      .map((f) => ({ id: f.id, path: f.path, content: getEffectiveFileContent(f, unsavedContent, clearedFileIds) }));
    const nonEmptyFiles = hdlFileObjs.filter((f) => f.content.trim().length > 0);
    if (nonEmptyFiles.length === 0) {
      set((state) => ({
        lastSimulation: null,
        diagnostics: [],
        bottomTab: 'console',
        consoleLines: [
          ...state.consoleLines,
          '[Compile] Editor is empty. Enter Verilog or SystemVerilog code before compiling.',
        ],
      }));
      return;
    }
    const files = nonEmptyFiles.map((f) => ({ path: f.path, content: f.content }));
    const standard = activeProject ? activeProject.languageStandard : scratchStandard;
    const configuredTop = activeProject ? activeProject.topModule : scratchTopModule;
    const resolvedTop = resolveTopModuleForExecution(configuredTop, nonEmptyFiles, activeFileId);
    const clientSimId = makeSimId();

    set((state) => ({
      compiling: true,
      activeSimId: clientSimId,
      consoleLines: [...state.consoleLines, `[Compile] Running Icarus Verilog (-g${standard}, top=${resolvedTop || 'auto'})...`],
    }));

    try {
      const sim = await api.compileHdl({
        project_id: activeProject ? activeProject.id : null,
        client_sim_id: clientSimId,
        top_module: resolvedTop,
        standard,
        files,
      });
      if (cancelledSimIds.has(clientSimId)) {
        cancelledSimIds.delete(clientSimId);
        return;
      }
      const r = sim.result;
      const lines: string[] = [];
      if (r.compileStdout) lines.push(r.compileStdout);
      if (r.compileStderr) lines.push(r.compileStderr);
      lines.push(
        r.success
          ? `[Compile] SUCCEEDED in ${r.durationMs} ms.`
          : `[Compile] FAILED (${sim.status}, exit=${r.exitCode}).`,
      );
      set((state) => ({
        compiling: false,
        activeSimId: null,
        lastSimulation: sim,
        diagnostics: r.diagnostics,
        consoleLines: [...state.consoleLines, ...lines],
        bottomTab: r.diagnostics.length > 0 && !r.success ? 'debug' : 'console',
      }));
    } catch (err) {
      cancelledSimIds.delete(clientSimId);
      set((state) => ({
        compiling: false,
        activeSimId: null,
        consoleLines: [...state.consoleLines, `[Compile Error] ${err instanceof Error ? err.message : String(err)}`],
      }));
    }
  },

  runSimulation: async () => {
    const {
      activeProject,
      scratchFiles,
      scratchTopModule,
      scratchStandard,
      unsavedContent,
      clearedFileIds,
      activeFileId,
    } = get();
    if (activeProject) {
      await get().saveAllDirty();
    }
    const sourceFiles = activeProject ? (activeProject.files || []) : scratchFiles;
    const hdlFileObjs = sourceFiles
      .filter((f) => /\.(v|sv|vh|svh)$/i.test(f.path))
      .map((f) => ({ id: f.id, path: f.path, content: getEffectiveFileContent(f, unsavedContent, clearedFileIds) }));
    const nonEmptyFiles = hdlFileObjs.filter((f) => f.content.trim().length > 0);
    if (nonEmptyFiles.length === 0) {
      set((state) => ({
        lastSimulation: null,
        waveform: null,
        diagnostics: [],
        bottomTab: 'console',
        consoleLines: [
          ...state.consoleLines,
          '[Simulate] Editor is empty. Enter a Verilog module and testbench before running simulation.',
        ],
      }));
      return;
    }

    const files = nonEmptyFiles.map((f) => ({ path: f.path, content: f.content }));
    const standard = activeProject ? activeProject.languageStandard : scratchStandard;
    const configuredTop = activeProject ? activeProject.topModule : scratchTopModule;
    const resolvedTop = resolveTopModuleForExecution(configuredTop, nonEmptyFiles, activeFileId);
    const hasTb = hasRunnableTestbench(files);
    const clientSimId = makeSimId();

    if (!hasTb) {
      set((state) => ({
        simulating: true,
        activeSimId: clientSimId,
        consoleLines: [
          ...state.consoleLines,
          `[Simulate] Checking compilation with Icarus Verilog (-g${standard}, top=${resolvedTop || 'auto'})...`,
        ],
      }));
      try {
        const compiled = await api.compileHdl({
          project_id: activeProject ? activeProject.id : null,
          client_sim_id: clientSimId,
          top_module: resolvedTop,
          standard,
          files,
        });
        if (cancelledSimIds.has(clientSimId)) {
          cancelledSimIds.delete(clientSimId);
          return;
        }
        const r = compiled.result;
        const lines: string[] = [];
        if (r.compileStdout) lines.push(r.compileStdout);
        if (r.compileStderr) lines.push(r.compileStderr);
        if (!r.success) {
          lines.push(`[Compile] FAILED (${compiled.status}, exit=${r.exitCode}).`);
          set((state) => ({
            simulating: false,
            activeSimId: null,
            lastSimulation: compiled,
            diagnostics: r.diagnostics,
            waveform: null,
            consoleLines: [...state.consoleLines, ...lines],
            bottomTab: r.diagnostics.length > 0 ? 'debug' : 'console',
          }));
          return;
        }
        lines.push(`[Compile] SUCCEEDED in ${r.durationMs} ms.`);
        lines.push(
          '[Simulate] A testbench is needed to run a simulation (no initial/stimulus/$finish block detected).',
        );
        lines.push(
          '[Simulate] Add a testbench file with input stimulus, $dumpfile("dump.vcd"), $dumpvars, and $finish (or use Debug Assistant -> Generate Testbench).',
        );
        const tbNeededDiag: DiagnosticItem = {
          source: 'rtl_lint',
          severity: 'info',
          file: nonEmptyFiles[0]?.path || 'main.v',
          line: 1,
          title: 'Testbench Needed for Simulation',
          message: 'Module compiled cleanly, but no runnable testbench stimulus was detected.',
          explanation:
            'Design modules (DUT) define hardware behavior and ports, while a testbench module drives input stimulus over time using initial/always blocks and ends with $finish.',
          suggestion:
            'Add a testbench file (+ New File -> tb_top.v) or open Debug Assistant -> Generate Testbench to create one automatically.',
        };
        set((state) => ({
          simulating: false,
          activeSimId: null,
          lastSimulation: { ...compiled, status: 'testbench_required' },
          diagnostics: [...r.diagnostics, tbNeededDiag],
          waveform: null,
          consoleLines: [...state.consoleLines, ...lines],
          bottomTab: 'console',
        }));
      } catch (err) {
        cancelledSimIds.delete(clientSimId);
        set((state) => ({
          simulating: false,
          activeSimId: null,
          consoleLines: [...state.consoleLines, `[Simulation Error] ${err instanceof Error ? err.message : String(err)}`],
        }));
      }
      return;
    }

    set((state) => ({
      simulating: true,
      activeSimId: clientSimId,
      consoleLines: [...state.consoleLines, `[Simulate] Compiling & running VVP (top=${resolvedTop || 'auto'})...`],
    }));

    try {
      const sim = await api.runHdl({
        project_id: activeProject ? activeProject.id : null,
        client_sim_id: clientSimId,
        top_module: resolvedTop,
        standard,
        files,
      });
      if (cancelledSimIds.has(clientSimId)) {
        cancelledSimIds.delete(clientSimId);
        return;
      }
      const r = sim.result;
      const lines: string[] = [];
      if (r.compileStdout) lines.push(r.compileStdout);
      if (r.compileStderr) lines.push(r.compileStderr);
      if (r.simStdout) lines.push(r.simStdout);
      if (r.simStderr) lines.push(r.simStderr);
      lines.push(
        r.success
          ? `[Simulate] COMPLETED in ${r.durationMs} ms.${sim.waveform ? ` VCD loaded (${sim.waveform.signals.length} signals, end=${sim.waveform.endTime}${sim.waveform.timescale}).` : ''}`
          : `[Simulate] STOPPED (${sim.status}, exit=${r.exitCode}).`,
      );
      if (r.success && (!sim.waveform || sim.waveform.signals.length === 0)) {
        lines.push('[Waveform] Warning: No VCD signals were generated. Verify Top Module and $dumpfile/$dumpvars in your testbench.');
      } else if (
        r.success &&
        sim.waveform &&
        sim.waveform.signals.length === 1 &&
        sim.waveform.signals[0].transitions.length <= 1
      ) {
        lines.push(
          `[Waveform] Warning: Only 1 static signal ('${sim.waveform.signals[0].fullName}') captured in VCD. Check if $dumpvars targets your testbench module name.`,
        );
      }
      set((state) => ({
        simulating: false,
        activeSimId: null,
        lastSimulation: sim,
        diagnostics: r.diagnostics,
        waveform: sim.waveform ?? null,
        consoleLines: [...state.consoleLines, ...lines],
        bottomTab:
          r.success && sim.waveform && sim.waveform.signals.length > 0
            ? 'waveform'
            : r.diagnostics.some((d) => d.severity === 'error' || d.title.includes('$dumpvars'))
              ? 'debug'
              : 'console',
      }));
    } catch (err) {
      cancelledSimIds.delete(clientSimId);
      set((state) => ({
        simulating: false,
        activeSimId: null,
        consoleLines: [...state.consoleLines, `[Simulation Error] ${err instanceof Error ? err.message : String(err)}`],
      }));
    }
  },

  stopSimulation: async () => {
    const { activeSimId, lastSimulation, simulating, compiling } = get();
    const targetId = activeSimId || (simulating || compiling ? lastSimulation?.id : null);
    if (targetId) {
      cancelledSimIds.add(targetId);
      try {
        await api.cancelSimulation(targetId);
      } catch {
        // ignore if already finished
      }
    }
    set((state) => ({
      simulating: false,
      compiling: false,
      activeSimId: null,
      consoleLines: [...state.consoleLines, '[Control] Simulation cancelled.'],
    }));
  },

  resetEditorAndSession: () => {
    try {
      localStorage.removeItem(SYNCED_RTL_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    set((state) => {
      const targetId = state.activeFileId || state.openFileIds[0] || (state.activeProject?.files?.[0]?.id ?? state.scratchFiles[0]?.id ?? null);
      const nextCleared = { ...state.clearedFileIds };
      if (targetId) {
        nextCleared[targetId] = true;
      }
      const nextScratchFiles = state.activeProject
        ? state.scratchFiles
        : (state.scratchFiles.length > 0
            ? state.scratchFiles.map((f) => (f.id === targetId ? { ...f, content: '' } : f))
            : [createBlankScratchFile(state.scratchStandard)]);
      const nextOpen =
        state.openFileIds.length > 0
          ? state.openFileIds
          : nextScratchFiles.length > 0
            ? [nextScratchFiles[0].id]
            : [];
      const nextActive = targetId || (nextOpen[0] ?? null);
      return {
        scratchFiles: nextScratchFiles,
        openFileIds: nextOpen,
        activeFileId: nextActive,
        unsavedContent: {},
        clearedFileIds: nextCleared,
        lastSimulation: null,
        waveform: null,
        diagnostics: [],
        syncedRtl: null,
        bottomTab: 'console',
        consoleLines: ['[Reset] Editor cleared successfully.'],
        editorNotice: 'Editor cleared successfully.',
      };
    });
  },

  revertActiveFileToSaved: () => {
    set((state) => {
      if (!state.activeProject || !state.activeFileId) return state;
      const nextUnsaved = { ...state.unsavedContent };
      delete nextUnsaved[state.activeFileId];
      const nextCleared = { ...state.clearedFileIds };
      delete nextCleared[state.activeFileId];
      const nextSynced = buildSyncedRtlSnapshot(
        state.activeProject,
        state.scratchFiles,
        state.activeFileId,
        nextUnsaved,
        nextCleared,
        state.syncedRtl?.version ?? 0,
      );
      return {
        unsavedContent: nextUnsaved,
        clearedFileIds: nextCleared,
        syncedRtl: nextSynced,
        editorNotice: 'Reverted active file to last saved version.',
        consoleLines: [...state.consoleLines, '[Project] Reverted active file to last saved version.'],
      };
    });
  },

  resetSimulationState: () => {
    set({
      lastSimulation: null,
      waveform: null,
      diagnostics: [],
      consoleLines: ['[Reset] Simulation state and waveform buffer reset.'],
      bottomTab: 'console',
    });
  },

  clearConsole: () => set({ consoleLines: [] }),
  clearEditorNotice: () => set({ editorNotice: null }),
  setBottomTab: (tab) => set({ bottomTab: tab }),
  refreshSyncedRtlFromWorkspace: () => {
    const state = get();
    const nextSynced = buildSyncedRtlSnapshot(
      state.activeProject,
      state.scratchFiles,
      state.activeFileId,
      state.unsavedContent,
      state.clearedFileIds,
      state.syncedRtl?.version ?? 0,
    );
    if (!nextSynced) {
      try {
        localStorage.removeItem(SYNCED_RTL_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    set({ syncedRtl: nextSynced });
  },
  setSyncedRtlSource: (filePath, content) => {
    const state = get();
    const matchingSaved = state.activeProject?.files?.find((f) => f.path === filePath);
    if (matchingSaved) {
      get().updateBuffer(matchingSaved.id, content);
      return;
    }
    const matchingScratch = !state.activeProject ? state.scratchFiles.find((f) => f.path === filePath) : undefined;
    if (matchingScratch) {
      get().updateBuffer(matchingScratch.id, content);
      return;
    }
    const prevFiles = state.syncedRtl?.files || [];
    const nextFiles = prevFiles.some((f) => f.path === filePath)
      ? prevFiles.map((f) => (f.path === filePath ? { ...f, content } : f))
      : [{ path: filePath, content }, ...prevFiles];
    const nextSnapshot: SyncedRtlSnapshot = {
      projectId: state.syncedRtl?.projectId ?? state.activeProject?.id ?? null,
      projectName: state.syncedRtl?.projectName ?? state.activeProject?.name ?? 'Custom Verilog RTL',
      filePath,
      content,
      files: nextFiles,
      version: (state.syncedRtl?.version ?? 0) + 1,
    };
    try {
      localStorage.setItem(SYNCED_RTL_STORAGE_KEY, JSON.stringify(nextSnapshot));
    } catch {
      // ignore
    }
    set({ syncedRtl: nextSnapshot });
  },
}));
