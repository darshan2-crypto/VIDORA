import React, { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Code2,
  Cpu,
  FolderKanban,
  GitBranch,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Settings,
  ShieldAlert,
  Trophy,
  X,
} from 'lucide-react';
import { RemoteAccessGate } from '@/components/common/RemoteAccessGate';
import { VidoraLogo } from '@/components/common/VidoraLogo';
import { api } from '@/services/api';
import { useAuthStore } from '@/stores/useAuthStore';
import type { RemoteAccessDevice } from '@/types';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/playground', label: 'RTL Playground', icon: Code2 },
  { to: '/circuit', label: 'Circuit Designer', icon: Cpu },
  { to: '/fsm', label: 'FSM Visualizer', icon: GitBranch },
  { to: '/learn', label: 'Learning Hub', icon: BookOpen },
  { to: '/challenges', label: 'Challenges', icon: Trophy },
];

let cachedSimStatus: { available: boolean; mode: string; ts: number } | null = null;

export function invalidateSimulatorStatusCache(): void {
  cachedSimStatus = null;
}

export const AppShell: React.FC<{ children: React.ReactNode; fullHeight?: boolean }> = ({
  children,
  fullHeight = false,
}) => {
  const { user, initialize, logout } = useAuthStore();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [simStatus, setSimStatus] = useState<{ available: boolean; mode: string } | null>(cachedSimStatus);
  const [pendingDevices, setPendingDevices] = useState<RemoteAccessDevice[]>([]);

  useEffect(() => {
    let mounted = true;
    initialize();

    const fetchStatus = () => {
      api
        .health()
        .then((h) => {
          cachedSimStatus = { available: h.simulatorAvailable, mode: h.simulatorMode, ts: Date.now() };
          if (mounted) setSimStatus(cachedSimStatus);
        })
        .catch(() => {
          if (mounted) setSimStatus({ available: false, mode: 'offline' });
        });
    };

    if (!cachedSimStatus || Date.now() - cachedSimStatus.ts > 120_000) {
      fetchStatus();
    }

    const fetchPendingForOwner = () => {
      const fn = api?.getAccessStatus;
      if (typeof fn !== 'function') return;
      fn()
        .then((st) => {
          if (!mounted || !st) return;
          if (st.isOwnerHost) {
            setPendingDevices((st.devices || []).filter((d) => d.status === 'pending'));
          } else {
            setPendingDevices([]);
          }
        })
        .catch(() => {
          // ignore
        });
    };
    fetchPendingForOwner();
    const ownerPoll = window.setInterval(fetchPendingForOwner, 5000);

    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail && typeof detail.available === 'boolean') {
        cachedSimStatus = {
          available: detail.available,
          mode: detail.selectedMode || 'unavailable',
          ts: Date.now(),
        };
        if (mounted) setSimStatus(cachedSimStatus);
      } else {
        cachedSimStatus = null;
        fetchStatus();
      }
    };
    window.addEventListener('vt:sim-status-updated', onUpdated);
    return () => {
      mounted = false;
      window.clearInterval(ownerPoll);
      window.removeEventListener('vt:sim-status-updated', onUpdated);
    };
  }, [initialize]);

  const handleQuickDeviceDecision = async (deviceId: string, action: 'approve' | 'revoke') => {
    try {
      const updated = await api.decideAccessDevice(deviceId, action);
      setPendingDevices((updated.devices || []).filter((d) => d.status === 'pending'));
    } catch {
      // ignore
    }
  };

  return (
    <div className={`min-h-screen flex flex-col bg-[#0d1117] text-slate-100 ${fullHeight ? 'h-screen overflow-hidden' : ''}`}>
      <header className="h-12 shrink-0 border-b border-[#263042] bg-[#111827] px-3 lg:px-4 flex items-center justify-between gap-2 z-30">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
            className="lg:hidden p-1.5 rounded border border-[#263042] text-slate-300 hover:text-cyan-300"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
          <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight text-slate-100">
            <VidoraLogo markSizeClass="w-7 h-7" wordmarkClassName="text-sm sm:text-base" />
          </Link>

          <nav className="hidden lg:flex items-center gap-0.5 ml-3">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-[#1c2432] border border-transparent'
                    }`
                  }
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {pendingDevices.length > 0 && (
            <div
              data-testid="owner-pending-pill"
              className="hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-[11px] text-amber-200"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="max-w-[130px] truncate">{pendingDevices[0].label}</span>
              <button
                type="button"
                onClick={() => handleQuickDeviceDecision(pendingDevices[0].deviceId, 'approve')}
                className="px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400"
              >
                Approve
              </button>
              <button
                type="button"
                onClick={() => handleQuickDeviceDecision(pendingDevices[0].deviceId, 'revoke')}
                className="px-1.5 py-0.5 rounded border border-rose-500/40 text-rose-300 hover:bg-rose-500/15"
              >
                Deny
              </button>
            </div>
          )}
          {simStatus && (
            <span
              title={
                simStatus.available
                  ? `Icarus Verilog connected (${simStatus.mode})`
                  : 'HDL simulator backend offline or unavailable'
              }
              className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-mono border ${
                simStatus.available
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${simStatus.available ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              HDL: {simStatus.available ? simStatus.mode : 'offline'}
            </span>
          )}

          <Link
            to="/settings"
            title="User Settings"
            className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1c2432]"
          >
            <Settings className="w-4 h-4" />
          </Link>

          {user ? (
            <div className="flex items-center gap-2">
              <Link
                to="/settings"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#161b22] border border-[#263042] text-xs text-slate-200 hover:border-cyan-500/40"
              >
                <span className="w-2 h-2 rounded-full bg-cyan-400" />
                <span>{user.profile?.displayName || user.username}</span>
                {user.isLocalDev && <span className="text-[10px] text-amber-300 font-mono">(dev)</span>}
              </Link>
              {user.isLocalDev ? (
                <Link
                  to="/auth"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 text-xs font-medium hover:bg-cyan-500/25"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign In</span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    await logout();
                    navigate('/');
                  }}
                  title="Sign out"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#263042] text-xs text-slate-300 hover:text-rose-300 hover:border-rose-500/40"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Sign Out</span>
                </button>
              )}
            </div>
          ) : (
            <Link
              to="/auth"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </Link>
          )}
        </div>
      </header>

      {mobileOpen && (
        <div className="lg:hidden border-b border-[#263042] bg-[#111827] px-3 py-2 flex flex-wrap gap-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium ${
                    isActive ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30' : 'text-slate-300 bg-[#161b22]'
                  }`
                }
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      )}

      <main className={`flex-1 ${fullHeight ? 'min-h-0 overflow-hidden' : ''}`}>{children}</main>
      <RemoteAccessGate />
    </div>
  );
};
