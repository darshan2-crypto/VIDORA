import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';
import {
  Activity,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  Edit3,
  FileCode2,
  FilePlus2,
  FolderPlus,
  GitBranch,
  Hammer,
  ListChecks,
  PanelBottomClose,
  PanelBottomOpen,
  Play,
  RotateCcw,
  Save,
  Search,
  Square,
  Terminal,
  Trash2,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { AppShell } from '@/layouts/AppShell';
import { DebugAssistantPanel } from '@/components/debug/DebugAssistantPanel';
import { WaveformViewer } from '@/components/waveform/WaveformViewer';
import { api } from '@/services/api';
import { useAuthStore } from '@/stores/useAuthStore';
import { useIdeStore } from '@/stores/useIdeStore';
import type { TemplateItem } from '@/types';
import {
  extractVerilogModules,
  extractVerilogSignals,
  registerVerilogLanguage,
} from '@/utils/verilogHighlight';

const LAYOUT_KEY = 'verilogtutor_ide_layout_v1';

function loadSavedLayout(): { leftW: number; rightW: number; bottomH: number } {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (raw) return { leftW: 230, rightW: 260, bottomH: 270, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return { leftW: 230, rightW: 260, bottomH: 270 };
}

export const PlaygroundPage: React.FC = () => {
  const { projectId } = useParams<{ projectId?: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const simParam = searchParams.get('sim');
  const { user, updateSettings } = useAuthStore();
  const {
    projects,
    activeProject,
    openFileIds,
    activeFileId,
    unsavedContent,
    compiling,
    simulating,
    lastSimulation,
    consoleLines,
    diagnostics,
    waveform,
    bottomTab,
    error: ideError,
    openProject,
    openSimulation,
    createAndOpenProject,
    selectFileTab,
    closeFileTab,
    updateBuffer,
    saveFile,
    saveAllDirty,
    addFile,
    renameFile,
    removeFile,
    updateProjectMeta,
    compileProject,
    runSimulation,
    stopSimulation,
    resetSimulationState,
    clearConsole,
    setBottomTab,
    ensureDefaultPlaygroundProject,
  } = useIdeStore();

  const initialLayout = useMemo(() => loadSavedLayout(), []);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [showLeft, setShowLeft] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 768 : true));
  const [showRight, setShowRight] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));
  const [showBottom, setShowBottom] = useState(true);
  const [leftWidth, setLeftWidth] = useState(initialLayout.leftW);
  const [rightWidth, setRightWidth] = useState(initialLayout.rightW);
  const [bottomHeight, setBottomHeight] = useState(initialLayout.bottomH);
  const [newFilePrompt, setNewFilePrompt] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamePath, setRenamePath] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showNewProjModal, setShowNewProjModal] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjTpl, setNewProjTpl] = useState('half_adder');
  const [insertTplId, setInsertTplId] = useState('');
  const [simOsMode, setSimOsMode] = useState<'auto' | 'wsl' | 'native' | 'docker'>('auto');
  const [localDiagnostics, setLocalDiagnostics] = useState(diagnostics);
  const [topModuleDraft, setTopModuleDraft] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [localFontSize, setLocalFontSize] = useState<number>(14);
  const [localTheme, setLocalTheme] = useState<string>('verilogtutor-dark');
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const topDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fontDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        LAYOUT_KEY,
        JSON.stringify({ leftW: leftWidth, rightW: rightWidth, bottomH: bottomHeight }),
      );
    } catch {
      // ignore
    }
  }, [leftWidth, rightWidth, bottomHeight]);

  useEffect(() => {
    setLocalDiagnostics(diagnostics);
  }, [diagnostics]);

  useEffect(() => {
    api.listTemplates().then((r) => setTemplates(r.templates)).catch(() => {});
    api.simulatorStatus().then((s) => {
      setSimOsMode((s.configuredMode as 'auto' | 'wsl' | 'native' | 'docker') || 'auto');
    }).catch(() => {});
  }, []);

  useEffect(() => {
    setTopModuleDraft(activeProject?.topModule || '');
  }, [activeProject?.id, activeProject?.topModule]);

  useEffect(() => {
    if (user?.settings) {
      setLocalFontSize(user.settings.editorFontSize);
      setLocalTheme(user.settings.theme);
    }
  }, [user?.settings?.editorFontSize, user?.settings?.theme]);

  useEffect(() => {
    ensureDefaultPlaygroundProject(projectId).then(() => {
      if (simParam) {
        openSimulation(simParam);
        const next = new URLSearchParams(searchParams);
        next.delete('sim');
        setSearchParams(next, { replace: true });
      }
    });
  }, [projectId, simParam, ensureDefaultPlaygroundProject, openSimulation, searchParams, setSearchParams]);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNewProjModal(false);
        setRenamingId(null);
        setConfirmDeleteId(null);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, []);

  // Autosave when enabled
  const autosaveEnabled = user?.settings.autosaveEnabled ?? true;
  const autosaveMs = user?.settings.autosaveIntervalMs ?? 2000;
  useEffect(() => {
    if (!autosaveEnabled) return;
    if (Object.keys(unsavedContent).length === 0) return;
    const timer = setTimeout(() => {
      saveAllDirty();
    }, autosaveMs);
    return () => clearTimeout(timer);
  }, [unsavedContent, autosaveEnabled, autosaveMs, saveAllDirty]);

  const files = activeProject?.files ?? [];
  const activeFile = files.find((f) => f.id === activeFileId) ?? null;
  const activeCode = activeFile ? (unsavedContent[activeFile.id] ?? activeFile.content) : '';
  const hasAnyDirty = Object.keys(unsavedContent).length > 0;

  const parsedModules = useMemo(() => {
    return files.flatMap((f) => {
      const src = unsavedContent[f.id] ?? f.content;
      return extractVerilogModules(src).map((m) => ({ ...m, filePath: f.path }));
    });
  }, [files, unsavedContent]);

  const parsedSignals = useMemo(() => extractVerilogSignals(activeCode), [activeCode]);

  const testLogLines = useMemo(() => {
    const raw = lastSimulation?.result.simStdout || '';
    return raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && (/pass|fail|error|finish|vt_case/i.test(l) || l.includes('->')));
  }, [lastSimulation]);

  const startDrag = (axis: 'left' | 'right' | 'bottom', e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = leftWidth;
    const origRight = rightWidth;
    const origBottom = bottomHeight;

    const onMove = (ev: MouseEvent) => {
      if (axis === 'left') setLeftWidth(Math.max(170, Math.min(400, origLeft + (ev.clientX - startX))));
      if (axis === 'right') setRightWidth(Math.max(190, Math.min(420, origRight - (ev.clientX - startX))));
      if (axis === 'bottom') setBottomHeight(Math.max(150, Math.min(520, origBottom - (ev.clientY - startY))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleEditorMount: OnMount = (editor, monaco) => {
    registerVerilogLanguage(monaco);
    monaco.editor.setTheme(user?.settings.theme || 'verilogtutor-dark');
    editorRef.current = editor;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const id = useIdeStore.getState().activeFileId;
      if (id) useIdeStore.getState().saveFile(id);
    });
  };

  const resolveTargetFile = (targetPath: string) => {
    const norm = targetPath.replace(/\\/g, '/').replace(/^\.\//, '');
    const base = norm.split('/').pop() || norm;
    return (
      files.find((f) => {
        const fp = f.path.replace(/\\/g, '/').replace(/^\.\//, '');
        return fp === norm || norm.endsWith(`/${fp}`);
      }) ??
      files.find((f) => (f.path.replace(/\\/g, '/').split('/').pop() || f.path) === base) ??
      null
    );
  };

  const handleJumpToLine = (filePath: string, line: number) => {
    const target = resolveTargetFile(filePath);
    if (target) {
      selectFileTab(target.id);
      setTimeout(() => {
        editorRef.current?.revealLineInCenter(line);
        editorRef.current?.setPosition({ lineNumber: line, column: 1 });
        editorRef.current?.focus();
      }, 60);
    }
  };

  const handleReanalyze = async () => {
    if (!activeProject) return;
    setActionError(null);
    try {
      const payloadFiles = files.map((f) => ({ path: f.path, content: unsavedContent[f.id] ?? f.content }));
      const res = await api.analyzeDebug({
        files: payloadFiles,
        compile_stderr: lastSimulation?.result.compileStderr || '',
        sim_stderr: lastSimulation?.result.simStderr || '',
      });
      setLocalDiagnostics(res.diagnostics);
      setBottomTab('debug');
      setShowBottom(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Diagnostics analysis failed.');
    }
  };

  const handleAddFile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFileName.trim();
    if (!trimmed) return;
    setActionError(null);
    try {
      const lang = trimmed.endsWith('.sv') || trimmed.endsWith('.svh') ? 'systemverilog' : trimmed.endsWith('.md') ? 'markdown' : 'verilog';
      const starter =
        trimmed.endsWith('.v') || trimmed.endsWith('.sv')
          ? `\`timescale 1ns/1ps\n\nmodule ${trimmed.replace(/\.(v|sv)$/, '').replace(/[^a-zA-Z0-9_]/g, '_')} (\n\n);\n\nendmodule\n`
          : '';
      await addFile(trimmed, starter, lang);
      setNewFileName('');
      setNewFilePrompt(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create file.');
    }
  };

  const handleInsertTemplateIntoProject = async (tplId: string) => {
    setInsertTplId('');
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl || !activeProject) return;
    setActionError(null);
    try {
      for (const f of tpl.files) {
        const existingPaths = new Set((useIdeStore.getState().activeProject?.files || []).map((x) => x.path));
        let targetPath = f.path;
        if (existingPaths.has(targetPath)) {
          const dot = targetPath.lastIndexOf('.');
          targetPath = dot > 0 ? `${targetPath.slice(0, dot)}_${Date.now().toString(36).slice(-3)}${targetPath.slice(dot)}` : `${targetPath}_copy`;
        }
        await addFile(targetPath, f.content, f.language);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to insert template files.');
    }
  };

  const handleCreateTemplateProj = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    setActionError(null);
    try {
      await createAndOpenProject({
        name: newProjName.trim(),
        project_type: 'rtl',
        template: newProjTpl,
        language_standard: user?.settings.verilogStandard || '2005',
      });
      setShowNewProjModal(false);
      setNewProjName('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create project.');
    }
  };

  return (
    <AppShell fullHeight>
      <div className="h-full flex flex-col bg-[#0d1117]">
        {/* Top Project & Simulation Toolbar */}
        <div className="h-11 shrink-0 px-3 border-b border-[#263042] bg-[#161b22] flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowLeft((v) => !v)}
              title="Toggle File Explorer"
              className="p-1 rounded border border-[#263042] text-slate-300 hover:text-cyan-300"
            >
              {showLeft ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>

            <select
              aria-label="Active Project"
              value={activeProject?.id || ''}
              onChange={(e) => e.target.value && openProject(e.target.value)}
              className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-xs font-medium text-slate-100 max-w-[180px]"
            >
              {projects
                .filter((p) => p.projectType !== 'circuit')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>

            <button
              type="button"
              onClick={() => setShowNewProjModal(true)}
              title="New RTL Project from Template"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#263042] text-xs text-slate-300 hover:text-cyan-300"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">New Project</span>
            </button>

            {activeProject && (
              <select
                aria-label="HDL Standard"
                value={activeProject.languageStandard}
                onChange={(e) => updateProjectMeta({ language_standard: e.target.value })}
                className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-[11px] font-mono text-cyan-300"
              >
                <option value="2005">Verilog-2005</option>
                <option value="2012">SystemVerilog (-g2012)</option>
              </select>
            )}

            <select
              aria-label="Simulator OS Backend"
              title="Switch HDL Simulator Execution OS"
              value={simOsMode}
              onChange={async (e) => {
                const nextMode = e.target.value as 'auto' | 'wsl' | 'native' | 'docker';
                setSimOsMode(nextMode);
                try {
                  await api.updateSimulatorConfig({ simulator_mode: nextMode });
                } catch {
                  // ignore if unauthenticated
                }
              }}
              className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-[11px] font-mono text-emerald-300"
            >
              <option value="auto">OS: Auto</option>
              <option value="wsl">OS: WSL2 Linux</option>
              <option value="native">OS: Native Host</option>
              <option value="docker">OS: Docker Linux</option>
            </select>
          </div>

          {/* Primary Simulation Toolbar */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => saveAllDirty()}
              disabled={!hasAnyDirty}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-xs text-slate-200 hover:border-cyan-500/40 disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" /> Save{hasAnyDirty ? ' *' : ''}
            </button>

            <button
              type="button"
              onClick={() => {
                setShowBottom(true);
                compileProject();
              }}
              disabled={compiling || simulating || !activeProject}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1c2432] border border-cyan-500/40 text-cyan-200 text-xs font-medium hover:bg-cyan-500/20 disabled:opacity-50"
            >
              <Hammer className="w-3.5 h-3.5" />
              {compiling ? 'Compiling...' : 'Compile'}
            </button>

            <button
              type="button"
              onClick={() => {
                setShowBottom(true);
                runSimulation();
              }}
              disabled={compiling || simulating || !activeProject}
              className="inline-flex items-center gap-1 px-3 py-1 rounded bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {simulating ? 'Running...' : 'Run Simulation'}
            </button>

            <button
              type="button"
              onClick={stopSimulation}
              disabled={!simulating && !compiling}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-500/40 text-rose-300 text-xs hover:bg-rose-500/15 disabled:opacity-40"
            >
              <Square className="w-3 h-3" /> Stop
            </button>

            <button
              type="button"
              onClick={resetSimulationState}
              title="Reset simulation and waveform state"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#263042] text-slate-300 text-xs hover:text-amber-300"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>

            <button
              type="button"
              onClick={clearConsole}
              title="Clear Console"
              className="px-2 py-1 rounded border border-[#263042] text-slate-400 text-xs hover:text-slate-100"
            >
              Clear Console
            </button>
            <button
              type="button"
              onClick={() => navigate('/circuit?sync=rtl')}
              title="Generate Visual Circuit from this Verilog code"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-200 text-xs hover:bg-amber-500/20"
            >
              <Cpu className="w-3.5 h-3.5" /> Circuit
            </button>
            <button
              type="button"
              onClick={() => navigate('/fsm?sync=rtl')}
              title="Generate FSM Diagram from this Verilog code"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-cyan-500/40 bg-cyan-500/10 text-cyan-200 text-xs hover:bg-cyan-500/20"
            >
              <GitBranch className="w-3.5 h-3.5" /> FSM
            </button>
          </div>

          {/* Editor Controls & Panel Toggles */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => editorRef.current?.getAction('actions.find')?.run()}
              title="Find / Replace (Ctrl+F)"
              className="p-1 rounded border border-[#263042] text-slate-300 hover:text-cyan-300"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <select
              aria-label="Editor Theme"
              value={localTheme}
              onChange={(e) => {
                const next = e.target.value;
                setLocalTheme(next);
                updateSettings({ theme: next }).catch(() => {});
              }}
              className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-[11px] text-slate-300"
            >
              <option value="verilogtutor-dark">Dark</option>
              <option value="vs-dark">VS Dark</option>
              <option value="hc-black">High Contrast</option>
            </select>
            <button
              type="button"
              onClick={() => setShowBottom((v) => !v)}
              title="Toggle Console & Waveform"
              className="p-1 rounded border border-[#263042] text-slate-300 hover:text-cyan-300"
            >
              {showBottom ? <PanelBottomClose className="w-3.5 h-3.5" /> : <PanelBottomOpen className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setShowRight((v) => !v)}
              title="Toggle Module Inspector"
              className="p-1 rounded border border-[#263042] text-slate-300 hover:text-cyan-300"
            >
              <Cpu className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {(ideError || actionError) && (
          <div className="px-3 py-1.5 bg-rose-500/10 border-b border-rose-500/40 text-xs text-rose-200 flex items-center justify-between gap-2">
            <span>{actionError || ideError}</span>
            <button type="button" aria-label="Dismiss error" onClick={() => setActionError(null)} className="text-rose-300 hover:text-white">
              ×
            </button>
          </div>
        )}

        {/* Main 3-Column + Bottom IDE Body */}
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          {/* LEFT: File Explorer */}
          {showLeft && (
            <>
              <aside style={{ width: leftWidth }} className="shrink-0 border-r border-[#263042] bg-[#111827] flex flex-col z-20 max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:shadow-2xl">
                <div className="h-9 px-3 border-b border-[#263042] flex items-center justify-between text-xs font-semibold text-slate-300">
                  <span>EXPLORER</span>
                  <button
                    type="button"
                    onClick={() => setNewFilePrompt((v) => !v)}
                    title="New File"
                    className="p-1 rounded hover:bg-[#1c2432] text-cyan-300"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {newFilePrompt && (
                  <form onSubmit={handleAddFile} className="p-2 border-b border-[#263042] bg-[#0d1117] flex gap-1">
                    <input
                      type="text"
                      value={newFileName}
                      onChange={(e) => setNewFileName(e.target.value)}
                      placeholder="module.v"
                      autoFocus
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-[#161b22] border border-[#263042] text-xs font-mono"
                    />
                    <button type="submit" className="px-2 py-1 rounded bg-cyan-500 text-slate-950 text-xs font-semibold">
                      Add
                    </button>
                  </form>
                )}

                <div className="flex-1 overflow-y-auto py-1">
                  {files.map((f) => {
                    const dirty = f.id in unsavedContent;
                    const isActive = f.id === activeFileId;
                    return (
                      <div
                        key={f.id}
                        className={`group px-2.5 py-1.5 flex items-center justify-between gap-1 text-xs ${
                          isActive ? 'bg-cyan-500/15 text-cyan-200 border-l-2 border-cyan-400' : 'text-slate-300 hover:bg-[#161b22]'
                        }`}
                      >
                        {renamingId === f.id ? (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              if (renamePath.trim()) {
                                try {
                                  await renameFile(f.id, renamePath.trim());
                                } catch (err) {
                                  setActionError(err instanceof Error ? err.message : 'Rename failed.');
                                }
                              }
                              setRenamingId(null);
                            }}
                            className="flex-1 flex gap-1"
                          >
                            <input
                              type="text"
                              aria-label={`Rename ${f.path}`}
                              value={renamePath}
                              onChange={(e) => setRenamePath(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setRenamingId(null);
                              }}
                              onBlur={() => setRenamingId(null)}
                              autoFocus
                              className="w-full px-1.5 py-0.5 rounded bg-[#0d1117] border border-cyan-500 text-xs font-mono"
                            />
                          </form>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => selectFileTab(f.id)}
                              className="flex-1 text-left flex items-center gap-1.5 min-w-0 font-mono"
                            >
                              <FileCode2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              <span className="truncate">{f.path}</span>
                              {dirty && <span className="text-amber-400 text-[10px]">●</span>}
                            </button>
                            <div className="flex sm:hidden sm:group-hover:flex group-focus-within:flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                title="Rename file"
                                aria-label={`Rename ${f.path}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteId(null);
                                  setRenamingId(f.id);
                                  setRenamePath(f.path);
                                }}
                                className="p-0.5 text-slate-400 hover:text-slate-100"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                              {confirmDeleteId === f.id ? (
                                <button
                                  type="button"
                                  title="Confirm delete file"
                                  aria-label={`Confirm delete ${f.path}`}
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    setConfirmDeleteId(null);
                                    try {
                                      await removeFile(f.id);
                                    } catch (err) {
                                      setActionError(err instanceof Error ? err.message : 'Delete failed.');
                                    }
                                  }}
                                  className="px-1 rounded bg-rose-600 text-white text-[10px] font-semibold"
                                >
                                  Del?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  title="Delete file"
                                  aria-label={`Delete ${f.path}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConfirmDeleteId(f.id);
                                  }}
                                  className="p-0.5 text-slate-400 hover:text-rose-400"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                {activeProject && (
                  <div className="p-2.5 border-t border-[#263042] text-[11px] text-slate-400 space-y-2">
                    <select
                      aria-label="Insert Template Files"
                      value={insertTplId}
                      onChange={(e) => e.target.value && handleInsertTemplateIntoProject(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-[11px] text-slate-300"
                    >
                      <option value="">+ Insert Template Files...</option>
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center justify-between">
                      <label htmlFor="pg-top-module" className="text-slate-400">Top Module</label>
                      <input
                        id="pg-top-module"
                        type="text"
                        value={topModuleDraft}
                        onChange={(e) => {
                          const v = e.target.value;
                          setTopModuleDraft(v);
                          if (topDebounceRef.current) clearTimeout(topDebounceRef.current);
                          topDebounceRef.current = setTimeout(() => {
                            updateProjectMeta({ top_module: v }).catch(() => {});
                          }, 450);
                        }}
                        className="w-28 px-1.5 py-0.5 rounded bg-[#0d1117] border border-[#263042] font-mono text-slate-200 text-right"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.exportProjectZip(activeProject.id, `${activeProject.name.replace(/\s+/g, '_')}.zip`);
                        } catch (err) {
                          setActionError(err instanceof Error ? err.message : 'Export failed.');
                        }
                      }}
                      className="w-full py-1 rounded border border-[#263042] text-slate-300 hover:text-cyan-300 flex items-center justify-center gap-1"
                    >
                      <Download className="w-3 h-3" /> Export Project ZIP
                    </button>
                  </div>
                )}
              </aside>
              <div
                role="separator"
                aria-orientation="vertical"
                onMouseDown={(e) => startDrag('left', e)}
                className="w-1 cursor-col-resize hover:bg-cyan-500/50 bg-transparent transition-colors"
              />
            </>
          )}

          {/* CENTER: Tabs + Monaco Editor + Bottom Console/Tests/Debug/Waveform */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
            <div className="h-9 shrink-0 border-b border-[#263042] bg-[#111827] flex items-center overflow-x-auto">
              {openFileIds.map((fid) => {
                const file = files.find((f) => f.id === fid);
                if (!file) return null;
                const active = fid === activeFileId;
                const dirty = fid in unsavedContent;
                return (
                  <div
                    key={fid}
                    className={`h-full px-3 border-r border-[#263042] flex items-center gap-2 text-xs font-mono shrink-0 ${
                      active ? 'bg-[#0d1117] text-cyan-200 border-t-2 border-t-cyan-400' : 'text-slate-400 hover:bg-[#161b22]'
                    }`}
                  >
                    <button type="button" onClick={() => selectFileTab(fid)} className="hover:text-cyan-100">
                      {file.path}
                    </button>
                    {dirty && <span className="text-amber-400">●</span>}
                    <button
                      type="button"
                      aria-label={`Close ${file.path}`}
                      onClick={() => closeFileTab(fid)}
                      className="text-slate-500 hover:text-slate-200"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex-1 min-h-0">
              {activeFile ? (
                <Editor
                  height="100%"
                  path={`${activeProject?.id || 'proj'}/${activeFile.path}`}
                  keepCurrentModel
                  language={activeFile.path.endsWith('.json') ? 'json' : activeFile.path.endsWith('.md') ? 'markdown' : 'verilog'}
                  value={activeCode}
                  theme={localTheme}
                  onMount={handleEditorMount}
                  onChange={(val) => updateBuffer(activeFile.id, val ?? '')}
                  options={{
                    fontSize: localFontSize,
                    fontFamily: 'JetBrains Mono, Consolas, monospace',
                    tabSize: user?.settings.tabSize ?? 2,
                    minimap: { enabled: user?.settings.showMinimap ?? false },
                    automaticLayout: true,
                    scrollBeyondLastLine: false,
                    folding: true,
                    lineNumbers: 'on',
                    autoIndent: 'full',
                  }}
                />
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  Select or create a Verilog file from the explorer to start coding.
                </div>
              )}
            </div>

            {showBottom && (
              <>
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  onMouseDown={(e) => startDrag('bottom', e)}
                  className="h-1 cursor-row-resize hover:bg-cyan-500/50 bg-[#263042]/40 transition-colors"
                />
                <div style={{ height: bottomHeight }} className="shrink-0 flex flex-col bg-[#0b0f16]">
                  <div className="min-h-9 shrink-0 px-3 py-1 border-b border-[#263042] bg-[#111827] flex items-center justify-between gap-2 text-xs overflow-x-auto">
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setBottomTab('console')}
                        className={`px-2.5 py-1 rounded flex items-center gap-1.5 ${
                          bottomTab === 'console' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Terminal className="w-3.5 h-3.5" /> Console
                      </button>
                      <button
                        type="button"
                        onClick={() => setBottomTab('tests')}
                        className={`px-2.5 py-1 rounded flex items-center gap-1.5 ${
                          bottomTab === 'tests' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <ListChecks className="w-3.5 h-3.5" /> Test Results
                      </button>
                      <button
                        type="button"
                        onClick={() => setBottomTab('debug')}
                        className={`px-2.5 py-1 rounded flex items-center gap-1.5 ${
                          bottomTab === 'debug' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Wrench className="w-3.5 h-3.5" /> Debug Assistant
                        {localDiagnostics.length > 0 && (
                          <span className="px-1.5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[10px]">
                            {localDiagnostics.length}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setBottomTab('waveform')}
                        className={`px-2.5 py-1 rounded flex items-center gap-1.5 ${
                          bottomTab === 'waveform' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Activity className="w-3.5 h-3.5" /> Waveform Viewer
                      </button>
                    </div>

                    <div className="flex items-center gap-2 text-[11px] font-mono">
                      {lastSimulation && (
                        <span className={lastSimulation.result.success ? 'text-emerald-400' : 'text-rose-400'}>
                          {lastSimulation.status.toUpperCase()} ({lastSimulation.result.durationMs} ms)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 min-h-0 overflow-hidden">
                    {bottomTab === 'console' && (
                      <div className="h-full overflow-y-auto p-3 font-mono text-xs text-slate-200 space-y-1">
                        {consoleLines.map((line, i) => (
                          <pre
                            key={i}
                            className={`whitespace-pre-wrap break-words ${
                              line.includes('FAILED') || line.includes('Error') || line.includes('error:')
                                ? 'text-rose-300'
                                : line.includes('SUCCEEDED') || line.includes('COMPLETED') || line.includes('PASS')
                                  ? 'text-emerald-300'
                                  : 'text-slate-300'
                            }`}
                          >
                            {line}
                          </pre>
                        ))}
                      </div>
                    )}

                    {bottomTab === 'tests' && (
                      <div className="h-full overflow-y-auto p-3 font-mono text-xs space-y-1.5">
                        {testLogLines.length === 0 ? (
                          <div className="text-slate-500">
                            No PASS/FAIL or testbench output captured yet. Click &ldquo;Run Simulation&rdquo; on a testbench.
                          </div>
                        ) : (
                          testLogLines.map((ln, idx) => {
                            const isFail = /fail|error/i.test(ln) && !/0 errors/i.test(ln);
                            return (
                              <div
                                key={idx}
                                className={`px-2.5 py-1.5 rounded border flex items-center gap-2 ${
                                  isFail
                                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                                    : 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200'
                                }`}
                              >
                                {isFail ? (
                                  <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                ) : (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                )}
                                <span>{ln}</span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}

                    {bottomTab === 'debug' && (
                      <DebugAssistantPanel
                        diagnostics={localDiagnostics}
                        activeFilePath={activeFile?.path || null}
                        activeFileContent={activeCode}
                        contextFiles={files.map((f) => ({ path: f.path, content: unsavedContent[f.id] ?? f.content }))}
                        compileStderr={lastSimulation?.result.compileStderr || ''}
                        simStderr={lastSimulation?.result.simStderr || ''}
                        simStdout={lastSimulation?.result.simStdout || ''}
                        waveformSummary={
                          waveform
                            ? {
                                timescale: waveform.timescale,
                                endTime: waveform.endTime,
                                signals: waveform.signals.map((s) => ({
                                  name: s.name,
                                  fullName: s.fullName,
                                  width: s.width,
                                  transitionCount: s.transitions.length,
                                  lastValue: s.transitions[s.transitions.length - 1]?.value ?? '',
                                })),
                              }
                            : undefined
                        }
                        onJumpToLine={handleJumpToLine}
                        onReanalyze={handleReanalyze}
                        onSelectFilePath={(targetPath) => {
                          const target = resolveTargetFile(targetPath);
                          if (target) selectFileTab(target.id);
                        }}
                        onRunAfterFix={() => runSimulation()}
                        onApplyScopedEdit={(targetPath, newContent) => {
                          if (!activeFile || activeFile.path !== targetPath) return false;
                          updateBuffer(activeFile.id, newContent);
                          return true;
                        }}
                      />
                    )}

                    {bottomTab === 'waveform' && (
                      <WaveformViewer
                        waveform={waveform}
                        simulationId={lastSimulation?.id}
                        heightClass="h-full"
                      />
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* RIGHT: Resizable Properties, Module Hierarchy & Signals */}
          {showRight && (
            <>
              <div
                role="separator"
                aria-orientation="vertical"
                onMouseDown={(e) => startDrag('right', e)}
                className="hidden md:block w-1 cursor-col-resize hover:bg-cyan-500/50 bg-transparent transition-colors"
              />
              <aside style={{ width: rightWidth }} className="flex shrink-0 border-l border-[#263042] bg-[#111827] flex-col overflow-y-auto z-20 max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:shadow-2xl">
                <div className="h-9 px-3 border-b border-[#263042] flex items-center text-xs font-semibold text-slate-300">
                  PROPERTIES &amp; MODULES
                </div>
                <div className="p-3 space-y-4 text-xs">
                  <div>
                    <div className="text-[11px] font-mono uppercase text-slate-400 mb-1.5">Module Hierarchy</div>
                    {parsedModules.length === 0 ? (
                      <p className="text-slate-500">No modules parsed in open project.</p>
                    ) : (
                      <div className="space-y-2">
                        {parsedModules.map((m) => (
                          <div key={`${m.filePath}-${m.name}`} className="p-2 rounded border border-[#263042] bg-[#0d1117] space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-semibold text-cyan-300">{m.name}</span>
                              <button
                                type="button"
                                onClick={() => updateProjectMeta({ top_module: m.name })}
                                className="text-[10px] text-slate-400 hover:text-emerald-300"
                              >
                                Set Top
                              </button>
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">{m.filePath}</div>
                            {m.ports.length > 0 && (
                              <ul className="pt-1 space-y-0.5 font-mono text-[11px]">
                                {m.ports.map((p) => (
                                  <li key={p.name} className="flex justify-between text-slate-300">
                                    <span>{p.name}</span>
                                    <span className="text-slate-500">
                                      {p.direction} {p.width}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="text-[11px] font-mono uppercase text-slate-400 mb-1.5">
                      Declared Signals ({activeFile?.path || 'none'})
                    </div>
                    {parsedSignals.length === 0 ? (
                      <p className="text-slate-500">No local wire/reg/logic declarations found.</p>
                    ) : (
                      <ul className="space-y-1 font-mono text-[11px] bg-[#0d1117] p-2 rounded border border-[#263042]">
                        {parsedSignals.map((s) => (
                          <li key={s.name} className="flex justify-between text-slate-300">
                            <span>{s.name}</span>
                            <span className="text-cyan-300">
                              {s.kind} {s.width}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <label htmlFor="pg-font-size" className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">
                      Editor Font Size ({localFontSize}px)
                    </label>
                    <input
                      id="pg-font-size"
                      type="range"
                      min={11}
                      max={20}
                      value={localFontSize}
                      onChange={(e) => {
                        const sz = Number(e.target.value);
                        setLocalFontSize(sz);
                        if (fontDebounceRef.current) clearTimeout(fontDebounceRef.current);
                        fontDebounceRef.current = setTimeout(() => {
                          updateSettings({ editor_font_size: sz }).catch(() => {});
                        }, 300);
                      }}
                      className="w-full"
                    />
                  </div>
                </div>
              </aside>
            </>
          )}
        </div>

        {/* Template Project Modal */}
        {showNewProjModal && (
          <div role="dialog" aria-modal="true" aria-label="Create RTL Project from Template" className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
            <form onSubmit={handleCreateTemplateProj} className="w-full max-w-md rounded-lg border border-[#263042] bg-[#111827] p-5 space-y-4">
              <h2 className="text-sm font-bold text-slate-100">Create RTL Project from Template</h2>
              <div>
                <label htmlFor="pg-tpl-proj-name" className="block text-xs text-slate-300 mb-1">Project Name</label>
                <input
                  id="pg-tpl-proj-name"
                  type="text"
                  required
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="e.g. FSM Sequence Detector"
                  className="w-full px-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs"
                />
              </div>
              <div>
                <label htmlFor="pg-tpl-select" className="block text-xs text-slate-300 mb-1">Template</label>
                <select
                  id="pg-tpl-select"
                  value={newProjTpl}
                  onChange={(e) => setNewProjTpl(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowNewProjModal(false)} className="px-3 py-1.5 rounded border border-[#263042] text-xs">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold">
                  Create Project
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
};
