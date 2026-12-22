import { create } from 'zustand';
import { api } from '@/services/api';
import type {
  DiagnosticItem,
  Project,
  ProjectFile,
  SimulationRecord,
  WaveformData,
} from '@/types';

interface IdeState {
  projects: Project[];
  activeProject: Project | null;
  openFileIds: string[];
  activeFileId: string | null;
  unsavedContent: Record<string, string>;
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
}

let bootLock: Promise<void> | null = null;
const cancelledSimIds = new Set<string>();
const makeSimId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `sim_${Date.now().toString(16)}_${Math.random().toString(16).slice(2, 14)}`;

export const useIdeStore = create<IdeState>((set, get) => ({
  projects: [],
  activeProject: null,
  openFileIds: [],
  activeFileId: null,
  unsavedContent: {},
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
        lastSimulation: null,
        waveform: null,
        diagnostics: [],
      });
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
      set({
        activeProject: proj,
        openFileIds: files.slice(0, 4).map((f) => f.id),
        activeFileId: entry ? entry.id : null,
        unsavedContent: {},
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
    set({
      activeProject: proj,
      openFileIds: files.map((f) => f.id),
      activeFileId: entry ? entry.id : null,
      unsavedContent: {},
      lastSimulation: null,
      waveform: null,
      diagnostics: [],
      bottomTab: 'console',
      consoleLines: [`[Project] Created "${proj.name}" (${files.length} files).`],
    });
    return proj;
  },

  selectFileTab: (fileId) => {
    const { openFileIds } = get();
    set({
      openFileIds: openFileIds.includes(fileId) ? openFileIds : [...openFileIds, fileId],
      activeFileId: fileId,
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
      return { unsavedContent: nextUnsaved };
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
    const { activeProject, unsavedContent } = get();
    if (!activeProject) return;
    await get().saveAllDirty();
    const files = (activeProject.files || [])
      .filter((f) => /\.(v|sv|vh|svh)$/i.test(f.path))
      .map((f) => ({ path: f.path, content: unsavedContent[f.id] ?? f.content }));

    const clientSimId = makeSimId();
    const resolvedTop = (() => {
      const cur = (activeProject.topModule || '').trim();
      const modNames = files.flatMap((f) =>
        Array.from(f.content.matchAll(/\bmodule\s+([a-zA-Z_][a-zA-Z0-9_]*)\b/g)).map((m) => m[1]),
      );
      if (cur && modNames.includes(cur)) return cur;
      const tbMod = modNames.find((n) => /tb/i.test(n)) || modNames[modNames.length - 1];
      return tbMod || cur;
    })();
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
    const { activeProject, unsavedContent } = get();
    if (!activeProject) return;
    await get().saveAllDirty();
    const files = (activeProject.files || [])
      .filter((f) => /\.(v|sv|vh|svh)$/i.test(f.path))
      .map((f) => ({ path: f.path, content: unsavedContent[f.id] ?? f.content }));

    const clientSimId = makeSimId();
    const resolvedTop = (() => {
      const cur = (activeProject.topModule || '').trim();
      const modNames = files.flatMap((f) =>
        Array.from(f.content.matchAll(/\bmodule\s+([a-zA-Z_][a-zA-Z0-9_]*)\b/g)).map((m) => m[1]),
      );
      if (cur && modNames.includes(cur)) return cur;
      const tbMod = modNames.find((n) => /tb/i.test(n)) || modNames[modNames.length - 1];
      return tbMod || cur;
    })();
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
}));
