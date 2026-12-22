import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileCode2,
  FolderOpen,
  FolderPlus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { AppShell } from '@/layouts/AppShell';
import { api } from '@/services/api';
import { useAuthStore } from '@/stores/useAuthStore';
import { useIdeStore } from '@/stores/useIdeStore';
import type { Project, ProjectFile, TemplateItem } from '@/types';

export const ProjectsPage: React.FC = () => {
  const { user } = useAuthStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'rtl' | 'circuit' | 'learning'>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newType, setNewType] = useState<'rtl' | 'circuit' | 'learning'>('rtl');
  const [newTemplate, setNewTemplate] = useState('blank');
  const [newStd, setNewStd] = useState(user?.settings.verilogStandard || '2005');
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [renameTarget, setRenameTarget] = useState<Project | null>(null);
  const [renameText, setRenameText] = useState('');
  const [browseTarget, setBrowseTarget] = useState<Project | null>(null);
  const [browseFiles, setBrowseFiles] = useState<ProjectFile[]>([]);
  const [selectedBrowseFile, setSelectedBrowseFile] = useState<ProjectFile | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const loadAll = async () => {
    setLoading(true);
    try {
      const [pRes, tRes] = await Promise.all([api.listProjects(), api.listTemplates()]);
      setProjects(pRes.projects);
      setTemplates(tRes.templates);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load projects.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (user?.settings.verilogStandard && !showCreate) {
      setNewStd(user.settings.verilogStandard);
    }
  }, [user?.settings.verilogStandard, showCreate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowCreate(false);
        setRenameTarget(null);
        setDeleteTarget(null);
        setBrowseTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const created = await api.createProject({
        name: newName.trim(),
        description: newDesc.trim(),
        project_type: newType,
        template: newType !== 'circuit' ? newTemplate : undefined,
        language_standard: newStd,
      });
      setShowCreate(false);
      setNewName('');
      setNewDesc('');
      navigate(created.projectType === 'circuit' ? `/circuit/${created.id}` : `/playground/${created.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicate = async (p: Project) => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.duplicateProject(p.id);
      setStatusMsg(`Duplicated "${p.name}".`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to duplicate project.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.deleteProject(deleteTarget.id);
      useIdeStore.getState().clearActiveProjectIfDeleted(deleteTarget.id);
      setStatusMsg(`Deleted "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete project.');
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameText.trim() || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await api.updateProject(renameTarget.id, { name: renameText.trim() });
      useIdeStore.getState().syncProjectMeta(updated);
      setStatusMsg(`Renamed project to "${updated.name}".`);
      setRenameTarget(null);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to rename project.');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = await api.importProject(file);
      setStatusMsg(`Imported "${imported.name}" (${imported.fileCount} files).`);
      await loadAll();
    } catch (err) {
      setStatusMsg(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    e.target.value = '';
  };

  const filtered = projects.filter((p) => {
    if (typeFilter !== 'all' && p.projectType !== typeFilter) return false;
    if (search && !p.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#263042] pb-4">
          <div>
            <h1 className="text-xl font-bold text-slate-100">Engineering Projects</h1>
            <p className="text-xs text-slate-400">Create, organize, duplicate, export, and import RTL &amp; visual circuit projects.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input ref={fileInputRef} type="file" accept=".zip,.json" onChange={handleImport} className="hidden" />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#263042] bg-[#161b22] text-xs text-slate-200 hover:border-cyan-500/40"
            >
              <Upload className="w-3.5 h-3.5" /> Import (.zip / .json)
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
            >
              <FolderPlus className="w-3.5 h-3.5" /> New Project
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="px-3 py-2 rounded border border-cyan-500/30 bg-cyan-500/10 text-xs text-cyan-200 flex justify-between">
            <span>{statusMsg}</span>
            <button type="button" aria-label="Dismiss notification" onClick={() => setStatusMsg(null)} className="text-slate-400 hover:text-white">×</button>
          </div>
        )}
        {errorMsg && (
          <div className="px-3 py-2 rounded border border-rose-500/40 bg-rose-500/10 text-xs text-rose-200 flex justify-between">
            <span>{errorMsg}</span>
            <button type="button" aria-label="Dismiss error" onClick={() => setErrorMsg(null)} className="text-rose-300 hover:text-white">×</button>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded border border-[#263042] bg-[#111827] p-1">
            {(['all', 'rtl', 'circuit', 'learning'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-2.5 py-1 rounded text-xs uppercase font-mono ${
                  typeFilter === t ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects..."
              className="pl-8 pr-3 py-1.5 bg-[#111827] border border-[#263042] rounded text-xs text-slate-200 w-56 focus:outline-none focus:border-cyan-500"
            />
          </div>
        </div>

        {/* Project List */}
        {loading ? (
          <div className="text-xs text-slate-400 py-10 text-center">Loading projects...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 rounded-lg border border-dashed border-[#263042] bg-[#111827]/50 text-center space-y-2">
            <p className="text-sm font-medium text-slate-300">No matching projects found</p>
            <p className="text-xs text-slate-500">Click &ldquo;New Project&rdquo; to start from a Verilog template or blank circuit.</p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((p) => (
              <div key={p.id} className="p-4 rounded-lg border border-[#263042] bg-[#111827] flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="px-2 py-0.5 rounded bg-[#161b22] border border-[#263042] font-mono text-[10px] uppercase text-cyan-300">
                      {p.projectType}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">{p.fileCount} file(s)</span>
                  </div>
                  <h3 className="font-semibold text-sm text-slate-100 truncate">{p.name}</h3>
                  <p className="text-xs text-slate-400 mt-1 line-clamp-2">{p.description || 'No description provided.'}</p>
                </div>

                <div className="pt-2 border-t border-[#1c2432] flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => navigate(p.projectType === 'circuit' ? `/circuit/${p.id}` : `/playground/${p.id}`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/15 text-cyan-300 text-xs font-medium hover:bg-cyan-500/25"
                  >
                    <ExternalLink className="w-3 h-3" /> Open
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Browse project files"
                      aria-label={`Browse ${p.name} files`}
                      onClick={async () => {
                        try {
                          const detail = await api.getProject(p.id);
                          setBrowseTarget(detail);
                          setBrowseFiles(detail.files || []);
                          setSelectedBrowseFile((detail.files || [])[0] || null);
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Failed to open project files.');
                        }
                      }}
                      className="p-1.5 rounded text-slate-400 hover:text-cyan-300 hover:bg-[#1c2432]"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Rename"
                      aria-label={`Rename ${p.name}`}
                      onClick={() => {
                        setRenameTarget(p);
                        setRenameText(p.name);
                      }}
                      className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1c2432]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Duplicate"
                      aria-label={`Duplicate ${p.name}`}
                      disabled={busy}
                      onClick={() => handleDuplicate(p)}
                      className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1c2432] disabled:opacity-50"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Export ZIP"
                      aria-label={`Export ${p.name} ZIP`}
                      onClick={async () => {
                        try {
                          await api.exportProjectZip(p.id, `${p.name.replace(/\s+/g, '_')}.zip`);
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Failed to export project ZIP.');
                        }
                      }}
                      className="p-1.5 rounded text-slate-400 hover:text-cyan-300 hover:bg-[#1c2432]"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete"
                      onClick={() => setDeleteTarget(p)}
                      className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-[#1c2432]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Create Project Modal */}
        {showCreate && (
          <div role="dialog" aria-modal="true" aria-label="Create New Project" className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
            <form onSubmit={handleCreate} className="w-full max-w-md rounded-lg border border-[#263042] bg-[#111827] p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-100">Create New Project</h2>
              <div>
                <label htmlFor="proj-create-name" className="block text-xs text-slate-300 mb-1">Project Name</label>
                <input
                  id="proj-create-name"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Lab 3 - 4-Bit ALU"
                  className="w-full px-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="proj-create-desc" className="block text-xs text-slate-300 mb-1">Description</label>
                <input
                  id="proj-create-desc"
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Optional design notes"
                  className="w-full px-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="proj-create-type" className="block text-xs text-slate-300 mb-1">Project Type</label>
                  <select
                    id="proj-create-type"
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as 'rtl' | 'circuit' | 'learning')}
                    className="w-full px-2.5 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                  >
                    <option value="rtl">RTL Project</option>
                    <option value="circuit">Visual Circuit Project</option>
                    <option value="learning">Learning Project</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="proj-create-std" className="block text-xs text-slate-300 mb-1">HDL Standard</label>
                  <select
                    id="proj-create-std"
                    value={newStd}
                    onChange={(e) => setNewStd(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                  >
                    <option value="2005">Verilog-2005 (-g2005)</option>
                    <option value="2012">SystemVerilog (-g2012)</option>
                  </select>
                </div>
              </div>
              {newType !== 'circuit' && (
                <div>
                  <label htmlFor="proj-create-tpl" className="block text-xs text-slate-300 mb-1">Starter Template (Optional)</label>
                  <select
                    id="proj-create-tpl"
                    value={newTemplate}
                    onChange={(e) => setNewTemplate(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                  >
                    <option value="blank">Blank Project</option>
                    {templates
                      .filter((t) => t.id !== 'blank')
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-1.5 rounded border border-[#263042] text-xs text-slate-300">
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="px-4 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50">
                  Create &amp; Open
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Rename Modal */}
        {renameTarget && (
          <div role="dialog" aria-modal="true" aria-label="Rename Project" className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
            <form onSubmit={handleRename} className="w-full max-w-sm rounded-lg border border-[#263042] bg-[#111827] p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-100">Rename Project</h2>
              <input
                type="text"
                required
                aria-label="New project name"
                value={renameText}
                onChange={(e) => setRenameText(e.target.value)}
                className="w-full px-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setRenameTarget(null)} className="px-3 py-1.5 rounded border border-[#263042] text-xs text-slate-300">
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="px-3 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold disabled:opacity-50">
                  Save
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Delete Confirmation Modal */}
        {deleteTarget && (
          <div role="dialog" aria-modal="true" aria-label="Confirm Project Deletion" className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
            <div className="w-full max-w-sm rounded-lg border border-rose-500/40 bg-[#111827] p-5 space-y-3">
              <h2 className="text-sm font-bold text-rose-300">Confirm Project Deletion</h2>
              <p className="text-xs text-slate-300">
                Permanently delete <strong>{deleteTarget.name}</strong> and all {deleteTarget.fileCount} source files? This action cannot be undone.
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setDeleteTarget(null)} className="px-3 py-1.5 rounded border border-[#263042] text-xs text-slate-300">
                  Cancel
                </button>
                <button type="button" disabled={busy} onClick={handleDelete} className="px-3 py-1.5 rounded bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 disabled:opacity-50">
                  Delete Permanently
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Browse Project Files Modal */}
        {browseTarget && (
          <div role="dialog" aria-modal="true" aria-label="Browse Project Files" className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50">
            <div className="w-full max-w-3xl h-[70vh] rounded-lg border border-[#263042] bg-[#111827] flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-[#263042] flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-100">{browseTarget.name} — File Browser</h2>
                  <p className="text-[11px] font-mono text-slate-400">{browseFiles.length} file(s)</p>
                </div>
                <button type="button" onClick={() => setBrowseTarget(null)} className="px-2.5 py-1 rounded border border-[#263042] text-xs">
                  Close
                </button>
              </div>
              <div className="flex-1 min-h-0 flex">
                <div className="w-52 border-r border-[#263042] bg-[#0d1117] overflow-y-auto p-2 space-y-1">
                  {browseFiles.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSelectedBrowseFile(f)}
                      className={`w-full text-left px-2 py-1.5 rounded text-xs font-mono flex items-center gap-1.5 ${
                        selectedBrowseFile?.id === f.id ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-300 hover:bg-[#161b22]'
                      }`}
                    >
                      <FileCode2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="truncate">{f.path}</span>
                    </button>
                  ))}
                </div>
                <pre className="flex-1 p-4 overflow-auto font-mono text-xs text-slate-200 bg-[#0b0f16]">
                  {selectedBrowseFile ? selectedBrowseFile.content : 'Select a file to inspect.'}
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
};
