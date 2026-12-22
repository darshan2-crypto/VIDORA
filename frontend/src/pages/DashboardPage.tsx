import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Code2,
  Cpu,
  FolderPlus,
  GitBranch,
  Play,
  Trophy,
} from 'lucide-react';
import { AppShell } from '@/layouts/AppShell';
import { Dashboard3DBackground } from '@/components/dashboard/Dashboard3DBackground';
import { DashboardSilicon3DStage } from '@/components/dashboard/DashboardSilicon3DStage';
import { RemoteAccessPanel } from '@/components/dashboard/RemoteAccessPanel';
import { Tilt3DCard } from '@/components/landing/Tilt3DCard';
import { api } from '@/services/api';
import type { DashboardData } from '@/types';

export const DashboardPage: React.FC = () => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.dashboard();
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleQuickCreate = async (type: 'rtl' | 'circuit') => {
    setCreating(true);
    try {
      const proj = await api.createProject({
        name: type === 'rtl' ? 'New RTL Counter' : 'New Visual Circuit',
        project_type: type,
        template: type === 'rtl' ? 'counter' : undefined,
        language_standard: data?.user?.settings.verilogStandard || '2005',
      });
      navigate(type === 'circuit' ? `/circuit/${proj.id}` : `/playground/${proj.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
      setCreating(false);
    }
  };

  const latestProject = data?.recentProjects[0];

  return (
    <AppShell>
      <div className="relative min-h-[calc(100vh-3rem)] overflow-x-hidden">
        <Dashboard3DBackground />
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Welcome Hero + Interactive 3D SoC Stage */}
        <div className="grid lg:grid-cols-12 gap-5 items-center border-b border-[#263042]/80 pb-6">
          <div className="lg:col-span-7 space-y-3">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#0b1324]/80 backdrop-blur-sm border border-cyan-500/30 text-[11px] font-mono text-cyan-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              3D Silicon Wafer Workspace
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-100">
                Welcome back{data?.user ? `, ${data.user.profile.displayName || data.user.username}` : ''}
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Manage your RTL designs, visual logic schematics, simulations, and verification curriculum.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={creating}
                onClick={() => handleQuickCreate('rtl')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-60 shadow-lg shadow-cyan-500/20"
              >
                <FolderPlus className="w-4 h-4" />
                New RTL Project
              </button>
              <button
                type="button"
                disabled={creating}
                onClick={() => handleQuickCreate('circuit')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-[#161b22]/85 backdrop-blur-sm border border-[#263042] text-slate-200 text-xs font-medium hover:border-cyan-500/40"
              >
                <Cpu className="w-4 h-4 text-amber-300" />
                New Circuit Project
              </button>
            </div>
          </div>

          <div className="lg:col-span-5">
            <DashboardSilicon3DStage data={data} />
          </div>
        </div>

        {error && (
          <div className="p-3 rounded border border-rose-500/40 bg-rose-500/10 text-rose-200 text-xs">
            {error}{' '}
            <Link to="/auth" className="underline ml-2 text-cyan-300">
              Sign in
            </Link>
          </div>
        )}

        <RemoteAccessPanel />

        {/* Quick Workspace Launch + Progress Metrics */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <Tilt3DCard maxTilt={5}>
            <Link
              to="/playground"
              className="block h-full p-4 rounded-lg border border-[#263042] bg-[#0e1526]/75 backdrop-blur-md hover:border-cyan-500/50 transition-colors shadow-lg shadow-black/30"
            >
              <div className="flex items-center justify-between mb-2">
                <Code2 className="w-5 h-5 text-cyan-300" />
                <ArrowRight className="w-4 h-4 text-slate-500" />
              </div>
              <div className="text-sm font-semibold">RTL Playground</div>
              <div className="text-xs text-slate-400 mt-0.5">Monaco Verilog IDE &amp; VVP simulator</div>
            </Link>
          </Tilt3DCard>

          <Tilt3DCard maxTilt={5}>
            <Link
              to="/circuit"
              className="block h-full p-4 rounded-lg border border-[#263042] bg-[#0e1526]/75 backdrop-blur-md hover:border-amber-500/50 transition-colors shadow-lg shadow-black/30"
            >
              <div className="flex items-center justify-between mb-2">
                <Cpu className="w-5 h-5 text-amber-300" />
                <ArrowRight className="w-4 h-4 text-slate-500" />
              </div>
              <div className="text-sm font-semibold">Circuit Designer</div>
              <div className="text-xs text-slate-400 mt-0.5">Gate-level &amp; sequential schematic canvas</div>
            </Link>
          </Tilt3DCard>

          <Tilt3DCard maxTilt={5}>
            <div className="h-full p-4 rounded-lg border border-[#263042] bg-[#0e1526]/75 backdrop-blur-md shadow-lg shadow-black/30">
              <div className="flex items-center justify-between mb-2">
                <BookOpen className="w-5 h-5 text-emerald-400" />
                <span className="text-xs font-mono text-emerald-300">
                  {data ? `${data.learningProgress.completedLessons}/${data.learningProgress.totalLessons}` : '—'}
                </span>
              </div>
              <div className="text-sm font-semibold">Learning Progress</div>
              <div className="w-full h-1.5 bg-[#0d1117] rounded-full mt-2 overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-all"
                  style={{
                    width: `${
                      data && data.learningProgress.totalLessons > 0
                        ? Math.round((data.learningProgress.completedLessons / data.learningProgress.totalLessons) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
              <Link to="/learn" className="text-[11px] text-cyan-300 hover:underline inline-block mt-2">
                Continue lessons
              </Link>
            </div>
          </Tilt3DCard>

          <Tilt3DCard maxTilt={5}>
            <div className="h-full p-4 rounded-lg border border-[#263042] bg-[#0e1526]/75 backdrop-blur-md shadow-lg shadow-black/30">
              <div className="flex items-center justify-between mb-2">
                <Trophy className="w-5 h-5 text-amber-400" />
                <span className="text-xs font-mono text-amber-300">
                  {data ? `${data.challengeProgress.passedChallenges}/${data.challengeProgress.totalChallenges}` : '—'}
                </span>
              </div>
              <div className="text-sm font-semibold">Practice Challenges</div>
              <div className="w-full h-1.5 bg-[#0d1117] rounded-full mt-2 overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all"
                  style={{
                    width: `${
                      data && data.challengeProgress.totalChallenges > 0
                        ? Math.round((data.challengeProgress.passedChallenges / data.challengeProgress.totalChallenges) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
              <Link to="/challenges" className="text-[11px] text-cyan-300 hover:underline inline-block mt-2">
                Solve challenges
              </Link>
            </div>
          </Tilt3DCard>
        </div>

        {/* Continue Working + Quick FSM */}
        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2">
            <Tilt3DCard maxTilt={3} className="h-full">
              <div className="h-full p-5 rounded-lg border border-[#263042] bg-[#0e1526]/75 backdrop-blur-md shadow-lg shadow-black/30">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-100">Continue Working &amp; Recent Projects</h2>
              <Link to="/projects" className="text-xs text-cyan-300 hover:underline">
                Manage all projects
              </Link>
            </div>

            {loading ? (
              <div className="text-xs text-slate-400 py-8 text-center">Loading saved projects...</div>
            ) : !data || data.recentProjects.length === 0 ? (
              <div className="border border-dashed border-[#263042] rounded-lg p-6 text-center space-y-3 bg-[#0d1117]">
                <p className="text-sm text-slate-300 font-medium">No saved projects yet</p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Create your first RTL Verilog project from a template (Half Adder, Counter, FSM) or build a schematic in the Circuit Designer.
                </p>
                <div className="flex justify-center gap-2">
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => handleQuickCreate('rtl')}
                    className="px-3 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-60"
                  >
                    {creating ? 'Creating...' : 'Create RTL Counter'}
                  </button>
                  <Link
                    to="/projects"
                    className="px-3 py-1.5 rounded border border-[#263042] text-xs text-slate-300 hover:text-white"
                  >
                    Browse Templates
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {latestProject && (
                  <div className="p-3.5 rounded border border-cyan-500/30 bg-cyan-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
                    <div>
                      <span className="text-[10px] font-mono uppercase text-cyan-300">Continue Last Project</span>
                      <div className="text-sm font-semibold text-slate-100">{latestProject.name}</div>
                      <div className="text-xs text-slate-400">
                        {latestProject.projectType.toUpperCase()} • {latestProject.fileCount} file(s) • Top:{' '}
                        <code>{latestProject.topModule}</code>
                      </div>
                    </div>
                    <Link
                      to={
                        latestProject.projectType === 'circuit'
                          ? `/circuit/${latestProject.id}`
                          : `/playground/${latestProject.id}`
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" /> Resume
                    </Link>
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-2.5">
                  {data.recentProjects.map((p) => (
                    <Link
                      key={p.id}
                      to={p.projectType === 'circuit' ? `/circuit/${p.id}` : `/playground/${p.id}`}
                      className="p-3 rounded border border-[#263042] bg-[#0d1117] hover:border-cyan-500/40 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-200 truncate">{p.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {p.projectType.toUpperCase()} • {p.fileCount} files • -g{p.languageStandard}
                        </div>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    </Link>
                  ))}
                </div>
              </div>
            )}
              </div>
            </Tilt3DCard>
          </div>

          {/* Right Column: Recent Simulations & Activity */}
          <div className="space-y-4">
            <Tilt3DCard maxTilt={4}>
              <div className="p-5 rounded-lg border border-[#263042] bg-[#0e1526]/75 backdrop-blur-md shadow-lg shadow-black/30">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-cyan-300" /> Recent Simulations
                </h2>
                <Link to="/fsm" className="text-xs text-cyan-300 hover:underline inline-flex items-center gap-1">
                  <GitBranch className="w-3 h-3" /> FSM Tool
                </Link>
              </div>
              {!data || data.recentSimulations.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  No simulations recorded yet. Run a simulation in the RTL Playground to view logs and waveforms.
                </p>
              ) : (
                <div className="space-y-2">
                  {data.recentSimulations.slice(0, 5).map((s) => (
                    <Link
                      key={s.id}
                      to={`${s.projectId ? `/playground/${s.projectId}` : '/playground'}?sim=${s.id}`}
                      className="p-2.5 rounded border border-[#263042] bg-[#0d1117] hover:border-cyan-500/40 flex items-center justify-between text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-slate-200 truncate">{s.topModule || 'auto-top'}</div>
                        <div className="text-[11px] text-slate-500">{s.durationMs} ms</div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[10px] ${
                          s.status === 'completed'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {s.status}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
              </div>
            </Tilt3DCard>

            {data?.challengesPreview && data.challengesPreview.length > 0 && (
              <Tilt3DCard maxTilt={4}>
                <div className="p-5 rounded-lg border border-[#263042] bg-[#0e1526]/75 backdrop-blur-md shadow-lg shadow-black/30">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                    <Trophy className="w-4 h-4 text-amber-400" /> Practice Challenges
                  </h2>
                  <Link to="/challenges" className="text-xs text-cyan-300 hover:underline">
                    View all
                  </Link>
                </div>
                <div className="space-y-1.5">
                  {data.challengesPreview.map((ch) => (
                    <Link
                      key={ch.id}
                      to={`/challenges/${ch.slug}`}
                      className="p-2 rounded border border-[#263042] bg-[#0d1117] hover:border-cyan-500/40 flex items-center justify-between text-xs"
                    >
                      <span className="text-slate-200 truncate">{ch.title}</span>
                      <span className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${ch.passed ? 'bg-emerald-500/15 text-emerald-300' : 'bg-[#161b22] text-slate-400'}`}>
                        {ch.passed ? 'PASSED' : ch.difficulty}
                      </span>
                    </Link>
                  ))}
                </div>
                </div>
              </Tilt3DCard>
            )}

            <Tilt3DCard maxTilt={4}>
              <div className="p-5 rounded-lg border border-[#263042] bg-[#0e1526]/75 backdrop-blur-md shadow-lg shadow-black/30">
              <h2 className="text-sm font-semibold text-slate-100 mb-3">Recent Activity</h2>
              {!data || data.recentActivity.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-3">
                  Activity log updates automatically as you save projects, run simulations, and submit challenges.
                </p>
              ) : (
                <ul className="space-y-2">
                  {data.recentActivity.slice(0, 5).map((act, i) => (
                    <li key={`${act.id}-${i}`} className="text-xs border-l-2 border-cyan-500/40 pl-2.5 py-0.5">
                      <div className="text-slate-200">{act.title}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{act.meta}</div>
                    </li>
                  ))}
                </ul>
              )}
              </div>
            </Tilt3DCard>
          </div>
        </div>
      </div>
    </div>
    </AppShell>
  );
};
