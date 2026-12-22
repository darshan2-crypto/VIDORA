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

function isTestbenchPathOrCode(path: string, content: string): boolean {
  const base = path.replace(/\\/g, '/').split('/').pop() || path;
  if (/^(tb_|.*_tb\.(?:v|sv)$)/i.test(base)) return true;
  if (/\$dumpvars\b|\binitial\s+begin\b/.test(content) && !/\b(?:input|output|inout)\b/.test(content)) return true;
  return false;
}

export function buildSyncedRtlSnapshot(
  proj: Project | null,
  activeFileId: string | null,
  unsavedContent: Record<string, string>,
  prevVersion: number,
): SyncedRtlSnapshot | null {
  if (!proj || proj.projectType === 'circuit') return null;
  const hdlFiles = (proj.files || [])
    .filter((f) => /\.(v|sv|vh|svh)$/i.test(f.path))
    .map((f) => ({ id: f.id, path: f.path, content: unsavedContent[f.id] ?? f.content }));
  if (hdlFiles.length === 0) return null;

  const activeFile = hdlFiles.find((f) => f.id === activeFileId);
  const chosen =
    (activeFile && !isTestbenchPathOrCode(activeFile.path, activeFile.content) ? activeFile : null) ||
    hdlFiles.find((f) => !isTestbenchPathOrCode(f.path, f.content)) ||
    activeFile ||
    hdlFiles[0];

  const snapshot: SyncedRtlSnapshot = {
    projectId: proj.id,
    projectName: proj.name,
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
  openFileIds: string[];
  activeFileId: string | null;
  unsavedContent: Record<string, string>;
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

  loadProjects: () => Promise<void>;
  ensureDefaultPlaygroundProject: (projectId?: string) => Promise<void>;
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
  resetSimulationState: () => void;
  clearConsole: () => void;
  setBottomTab: (tab: 'console' | 'tests' | 'debug' | 'waveform') => void;
  setSyncedRtlSource: (filePath: string, content: string) => void;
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

export const useIdeStore = create<IdeState>((set, get) => ({
  projects: [],
  activeProject: null,
  openFileIds: [],
  activeFileId: null,
  unsavedContent: {},
  syncedRtl: loadInitialSyncedRtl(),
  simulating: false,
  compiling: false,
  activeSimId: null,
  lastSimulation: null,
  consoleLines: ['[VIDORA] Ready. Open or create a project, then click Compile or Run Simulation.'],
  diagnostics: [],
  waveform: null,
  bottomTab: 'console',
  loadingProject: false,
  savingFileId: null,
  error: null,

  loadProjects: async () => {
    try {
      const res = await api.listProjects();
      set({ projects: res.projects, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to load projects' });
    }
  },

  ensureDefaultPlaygroundProject: async (projectId) => {
    if (bootLock) {
      await bootLock;
      if (projectId && get().activeProject?.id !== projectId) {
        await get().openProject(projectId);
      }
      return;
    }
    bootLock = (async () => {
      try {
        await get().loadProjects();
        if (projectId) {
          await get().openProject(projectId);
          return;
        }
        const current = get().activeProject;
        if (current) return;
        const firstRtl = get().projects.find((p) => p.projectType !== 'circuit');
        if (firstRtl) {
          await get().openProject(firstRtl.id);
        } else {
          await get().createAndOpenProject({
            name: 'Starter Counter Project',
            project_type: 'rtl',
            template: 'counter',
          });
        }
      } catch (err) {
        set({ error: err instanceof Error ? err.message : 'Sign in or open a project to start.' });
      } finally {
        bootLock = null;
      }
    })();
    return bootLock;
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
    set({ loadingProject: true, error: null });
    try {
      const proj = await api.getProject(projectId);
      const files = proj.files || [];
      const entry = files.find((f) => f.isEntrypoint) || files[0];
      const nextActiveId = entry ? entry.id : null;
      const syncedRtl = buildSyncedRtlSnapshot(proj, nextActiveId, {}, get().syncedRtl?.version ?? 0);
      set({
        activeProject: proj,
        openFileIds: files.slice(0, 4).map((f) => f.id),
        activeFileId: nextActiveId,
        unsavedContent: {},
        syncedRtl: syncedRtl ?? get().syncedRtl,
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
    const syncedRtl = buildSyncedRtlSnapshot(proj, nextActiveId, {}, get().syncedRtl?.version ?? 0);
    set({
      activeProject: proj,
      openFileIds: files.map((f) => f.id),
      activeFileId: nextActiveId,
      unsavedContent: {},
      syncedRtl: syncedRtl ?? get().syncedRtl,
      lastSimulation: null,
      waveform: null,
      diagnostics: [],
      bottomTab: 'console',
      consoleLines: [`[Project] Created "${proj.name}" (${files.length} files).`],
    });
    return proj;
  },

  selectFileTab: (fileId) => {
    const { openFileIds, activeProject, unsavedContent, syncedRtl } = get();
    const nextSynced = buildSyncedRtlSnapshot(activeProject, fileId, unsavedContent, syncedRtl?.version ?? 0);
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
    const proj = get().activeProject;
    const orig = proj?.files?.find((f) => f.id === fileId)?.content;
    set((state) => {
      const nextUnsaved = { ...state.unsavedContent };
      if (orig !== undefined && content === orig) {
        delete nextUnsaved[fileId];
      } else {
        nextUnsaved[fileId] = content;
      }
      const nextSynced = buildSyncedRtlSnapshot(
        state.activeProject,
        fileId,
        nextUnsaved,
        state.syncedRtl?.version ?? 0,
      );
      return { unsavedContent: nextUnsaved, syncedRtl: nextSynced ?? state.syncedRtl };
    });
  },

  saveFile: async (fileId) => {
    const { activeProject, unsavedContent } = get();
    if (!activeProject || !(fileId in unsavedContent)) return;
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
    const dirtyIds = Object.keys(get().unsavedContent);
    for (const fid of dirtyIds) {
      await get().saveFile(fid);
    }
  },

  addFile: async (path, content = '', language = 'verilog') => {
    const proj = get().activeProject;
    if (!proj) return null;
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
    if (!proj) return;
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
    if (!proj) return;
    await api.deleteFile(proj.id, fileId);
    get().closeFileTab(fileId);
    set((state) => {
      const nextUnsaved = { ...state.unsavedContent };
      delete nextUnsaved[fileId];
      return {
        unsavedContent: nextUnsaved,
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
    if (!proj) return;
    const updated = await api.updateProject(proj.id, partial);
    set({ activeProject: updated });
    await get().loadProjects();
  },

  compileProject: async () => {
    const { activeProject, unsavedContent, activeFileId } = get();
    if (!activeProject) return;
    await get().saveAllDirty();
    const hdlFileObjs = (activeProject.files || [])
      .filter((f) => /\.(v|sv|vh|svh)$/i.test(f.path))
      .map((f) => ({ id: f.id, path: f.path, content: unsavedContent[f.id] ?? f.content }));
    const files = hdlFileObjs.map((f) => ({ path: f.path, content: f.content }));

    const clientSimId = makeSimId();
    const resolvedTop = resolveTopModuleForExecution(activeProject.topModule, hdlFileObjs, activeFileId);
    set((state) => ({
      compiling: true,
      activeSimId: clientSimId,
      consoleLines: [...state.consoleLines, `[Compile] Running Icarus Verilog (-g${activeProject.languageStandard}, top=${resolvedTop || 'auto'})...`],
    }));

    try {
      const sim = await api.compileHdl({
        project_id: activeProject.id,
        client_sim_id: clientSimId,
        top_module: resolvedTop,
        standard: activeProject.languageStandard,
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
    const { activeProject, unsavedContent, activeFileId } = get();
    if (!activeProject) return;
    await get().saveAllDirty();
    const hdlFileObjs = (activeProject.files || [])
      .filter((f) => /\.(v|sv|vh|svh)$/i.test(f.path))
      .map((f) => ({ id: f.id, path: f.path, content: unsavedContent[f.id] ?? f.content }));
    const files = hdlFileObjs.map((f) => ({ path: f.path, content: f.content }));

    const clientSimId = makeSimId();
    const resolvedTop = resolveTopModuleForExecution(activeProject.topModule, hdlFileObjs, activeFileId);
    set((state) => ({
      simulating: true,
      activeSimId: clientSimId,
      consoleLines: [...state.consoleLines, `[Simulate] Compiling & running VVP (top=${resolvedTop || 'auto'})...`],
    }));

    try {
      const sim = await api.runHdl({
        project_id: activeProject.id,
        client_sim_id: clientSimId,
        top_module: resolvedTop,
        standard: activeProject.languageStandard,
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
  setBottomTab: (tab) => set({ bottomTab: tab }),
  setSyncedRtlSource: (filePath, content) => {
    const state = get();
    const matchingFile = state.activeProject?.files?.find((f) => f.path === filePath);
    if (matchingFile) {
      get().updateBuffer(matchingFile.id, content);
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
