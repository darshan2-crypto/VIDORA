import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Save } from 'lucide-react';
import { AppShell } from '@/layouts/AppShell';
import { api } from '@/services/api';
import { useAuthStore } from '@/stores/useAuthStore';
import type { SimulationRecord, SimulatorStatusInfo } from '@/types';

export const SettingsPage: React.FC = () => {
  const { user, refreshUser, updateSettings } = useAuthStore();
  const [displayName, setDisplayName] = useState('');
  const [institution, setInstitution] = useState('');
  const [skillLevel, setSkillLevel] = useState('beginner');
  const [bio, setBio] = useState('');

  const [theme, setTheme] = useState('verilogtutor-dark');
  const [fontSize, setFontSize] = useState(14);
  const [autosave, setAutosave] = useState(true);
  const [standard, setStandard] = useState('2005');
  const [minimap, setMinimap] = useState(false);
  const [simInfo, setSimInfo] = useState<SimulatorStatusInfo | null>(null);
  const [simMode, setSimMode] = useState<'auto' | 'wsl' | 'native' | 'docker'>('auto');
  const [wslDistro, setWslDistro] = useState('Ubuntu');
  const [iverilogPath, setIverilogPath] = useState('iverilog');
  const [vvpPath, setVvpPath] = useState('vvp');
  const [osStatusMsg, setOsStatusMsg] = useState<string | null>(null);
  const [osError, setOsError] = useState<string | null>(null);
  const [simHistory, setSimHistory] = useState<SimulationRecord[]>([]);
  const [subHistory, setSubHistory] = useState<Array<{ id: string; challengeSlug: string; challengeTitle: string; status: string; passedCases: number; totalCases: number; score: number; createdAt: string }>>([]);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.profile.displayName);
      setInstitution(user.profile.institution);
      setSkillLevel(user.profile.skillLevel);
      setBio(user.profile.bio);
      setTheme(user.settings.theme);
      setFontSize(user.settings.editorFontSize);
      setAutosave(user.settings.autosaveEnabled);
      setStandard(user.settings.verilogStandard);
      setMinimap(user.settings.showMinimap);
    }
    api
      .simulatorStatus()
      .then((info) => {
        setSimInfo(info);
        setSimMode((info.configuredMode as 'auto' | 'wsl' | 'native' | 'docker') || 'auto');
        if (info.wslDistro) setWslDistro(info.wslDistro);
        if (info.iverilogPath) setIverilogPath(info.iverilogPath);
        if (info.vvpPath) setVvpPath(info.vvpPath);
      })
      .catch(() => {});
    api.listSimulations().then((r) => setSimHistory(r.simulations)).catch(() => {});
    api.listMySubmissions().then((r) => setSubHistory(r.submissions)).catch(() => {});
  }, [user]);

  const handleApplySimulatorOs = async () => {
    setOsStatusMsg(null);
    setOsError(null);
    try {
      const updated = await api.updateSimulatorConfig({
        simulator_mode: simMode,
        wsl_distro: wslDistro,
        iverilog_path: iverilogPath,
        vvp_path: vvpPath,
      });
      setSimInfo(updated);
      setOsStatusMsg(
        updated.available
          ? `Simulator OS switched cleanly to '${updated.selectedMode}' (${updated.version}).`
          : `Saved mode '${updated.configuredMode}', but Icarus Verilog was not detected in that environment.`,
      );
    } catch (err) {
      setOsError(err instanceof Error ? err.message : 'Failed to switch simulator OS');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedBanner(null);
    setSaveError(null);
    try {
      await api.updateProfile({ display_name: displayName, institution, skill_level: skillLevel, bio });
      await updateSettings({
        theme,
        editor_font_size: fontSize,
        autosave_enabled: autosave,
        verilog_standard: standard,
        show_minimap: minimap,
      });
      await refreshUser();
      setSavedBanner('Profile and IDE settings saved.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save profile or settings.');
    }
  };

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Account &amp; Workspace Settings</h1>
          <p className="text-xs text-slate-400">Configure your user profile, Monaco editor preferences, and default HDL standard.</p>
        </div>

        {savedBanner && (
          <div className="p-3 rounded border border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-300">
            {savedBanner}
          </div>
        )}
        {saveError && (
          <div className="p-3 rounded border border-rose-500/40 bg-rose-500/10 text-xs text-rose-200">
            {saveError}
          </div>
        )}

        {!user ? (
          <div className="p-5 rounded-lg border border-[#263042] bg-[#111827] text-xs text-slate-300 flex items-center justify-between">
            <span>Sign in to manage your user profile, workspace defaults, and simulator preferences.</span>
            <Link to="/auth" className="px-3.5 py-1.5 rounded bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400">
              Sign In
            </Link>
          </div>
        ) : (
        <form onSubmit={handleSave} className="grid md:grid-cols-2 gap-6">
          <div className="p-5 rounded-lg border border-[#263042] bg-[#111827] space-y-3">
            <h2 className="text-sm font-semibold text-slate-100 border-b border-[#263042] pb-2">Profile</h2>
            <div>
              <label htmlFor="st-display-name" className="block text-xs text-slate-300 mb-1">Display Name</label>
              <input
                id="st-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs"
              />
            </div>
            <div>
              <label htmlFor="st-institution" className="block text-xs text-slate-300 mb-1">Institution / Organization</label>
              <input
                id="st-institution"
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                className="w-full px-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs"
              />
            </div>
            <div>
              <label htmlFor="st-skill" className="block text-xs text-slate-300 mb-1">Skill Level</label>
              <select
                id="st-skill"
                value={skillLevel}
                onChange={(e) => setSkillLevel(e.target.value)}
                className="w-full px-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs"
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>
            <div>
              <label htmlFor="st-bio" className="block text-xs text-slate-300 mb-1">Bio</label>
              <textarea
                id="st-bio"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full px-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs"
              />
            </div>
          </div>

          <div className="p-5 rounded-lg border border-[#263042] bg-[#111827] space-y-3">
            <h2 className="text-sm font-semibold text-slate-100 border-b border-[#263042] pb-2">IDE &amp; Editor Preferences</h2>
            <div>
              <label htmlFor="st-theme" className="block text-xs text-slate-300 mb-1">Monaco Editor Theme</label>
              <select
                id="st-theme"
                value={theme}
                onChange={(e) => setTheme(e.target.value)}
                className="w-full px-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs"
              >
                <option value="verilogtutor-dark">VIDORA Dark</option>
                <option value="vs-dark">VS Code Dark</option>
                <option value="hc-black">High Contrast Black</option>
              </select>
            </div>
            <div>
              <label htmlFor="st-font-size" className="block text-xs text-slate-300 mb-1">Font Size ({fontSize}px)</label>
              <input
                id="st-font-size"
                type="range"
                min={11}
                max={22}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="st-std" className="block text-xs text-slate-300 mb-1">Default HDL Standard</label>
              <select
                id="st-std"
                value={standard}
                onChange={(e) => setStandard(e.target.value)}
                className="w-full px-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs"
              >
                <option value="2005">Verilog-2005 (-g2005)</option>
                <option value="2012">SystemVerilog (-g2012)</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300 pt-1">
              <input type="checkbox" checked={autosave} onChange={(e) => setAutosave(e.target.checked)} />
              Enable Editor Autosave
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input type="checkbox" checked={minimap} onChange={(e) => setMinimap(e.target.checked)} />
              Show Monaco Minimap
            </label>
            <div className="pt-3">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
              >
                <Save className="w-3.5 h-3.5" /> Save Settings
              </button>
            </div>
          </div>
        </form>
        )}

        {simInfo && (
          <div className="p-5 rounded-lg border border-[#263042] bg-[#111827] space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#263042] pb-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">HDL Simulator Target OS &amp; Execution Backend</h2>
                <p className="text-[11px] text-slate-400">
                  Host OS: <span className="font-mono text-slate-200">{simInfo.hostOs || 'Detected host'}</span> • Active Backend:{' '}
                  <span className="font-mono text-cyan-300">
                    {simInfo.selectedMode || 'unavailable'} ({simInfo.version || 'not detected'})
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={handleApplySimulatorOs}
                className="px-3.5 py-1.5 rounded bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400"
              >
                Switch Simulator OS
              </button>
            </div>

            {osStatusMsg && (
              <div className="p-2.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-200">
                {osStatusMsg}
              </div>
            )}
            {osError && (
              <div className="p-2.5 rounded border border-rose-500/40 bg-rose-500/10 text-rose-200">
                {osError}
              </div>
            )}

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {(
                [
                  { id: 'auto', title: 'Auto-Detect', desc: 'Docker → Native → WSL2' },
                  { id: 'wsl', title: 'WSL2 Linux', desc: 'Ubuntu isolated /tmp sandbox' },
                  { id: 'native', title: 'Native Host OS', desc: 'Windows / Host OS binary' },
                  { id: 'docker', title: 'Docker Linux Container', desc: 'Rootless isolated container' },
                ] as const
              ).map((opt) => {
                const cap = opt.id === 'auto' ? { available: simInfo.available, version: simInfo.selectedMode || '' } : simInfo.availableModes?.[opt.id];
                const selected = simMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSimMode(opt.id)}
                    className={`p-3 rounded border text-left space-y-1 transition-colors ${
                      selected
                        ? 'border-cyan-400 bg-cyan-500/15'
                        : 'border-[#263042] bg-[#0d1117] hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-slate-100">{opt.title}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                          cap?.available ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {cap?.available ? 'Ready' : 'Missing'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">{opt.desc}</div>
                  </button>
                );
              })}
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">WSL Linux Distro</label>
                <select
                  aria-label="WSL Linux Distro"
                  value={wslDistro}
                  onChange={(e) => setWslDistro(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[#0d1117] border border-[#263042] font-mono text-slate-200"
                >
                  {(simInfo.wslDistros && simInfo.wslDistros.length > 0 ? simInfo.wslDistros : ['Ubuntu']).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">Icarus Executable (`iverilog`)</label>
                <input
                  type="text"
                  value={iverilogPath}
                  onChange={(e) => setIverilogPath(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[#0d1117] border border-[#263042] font-mono text-slate-200"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">VVP Runtime Executable (`vvp`)</label>
                <input
                  type="text"
                  value={vvpPath}
                  onChange={(e) => setVvpPath(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[#0d1117] border border-[#263042] font-mono text-slate-200"
                />
              </div>
            </div>

            <ul className="list-disc pl-5 text-slate-400 space-y-1">
              {simInfo.limitations.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-6 text-xs">
          <div className="p-5 rounded-lg border border-[#263042] bg-[#111827] space-y-3">
            <h2 className="text-sm font-semibold text-slate-100">Simulation History</h2>
            {simHistory.length === 0 ? (
              <p className="text-slate-500">No simulations recorded yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {simHistory.slice(0, 10).map((s) => (
                  <div key={s.id} className="p-2 rounded bg-[#0d1117] border border-[#263042] flex justify-between font-mono">
                    <span className="truncate">{s.topModule || 'auto-top'} (-g{s.standard})</span>
                    <span className={s.result.success ? 'text-emerald-300' : 'text-rose-300'}>
                      {s.status} ({s.result.durationMs}ms)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-5 rounded-lg border border-[#263042] bg-[#111827] space-y-3">
            <h2 className="text-sm font-semibold text-slate-100">Challenge Submission History</h2>
            {subHistory.length === 0 ? (
              <p className="text-slate-500">No challenge submissions yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {subHistory.slice(0, 10).map((sub) => (
                  <Link
                    key={sub.id}
                    to={`/challenges/${sub.challengeSlug}`}
                    className="p-2 rounded bg-[#0d1117] border border-[#263042] hover:border-cyan-500/40 flex justify-between font-mono"
                  >
                    <span className="truncate">{sub.challengeTitle}</span>
                    <span className={sub.status === 'passed' ? 'text-emerald-300' : 'text-amber-300'}>
                      {sub.status} ({sub.score}%)
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
};
