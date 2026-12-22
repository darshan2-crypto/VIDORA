import React, { useEffect, useRef, useState } from 'react';
import { Globe, KeyRound, Lock, RefreshCw, Send, ShieldAlert } from 'lucide-react';
import { api } from '@/services/api';
import type { RemoteAccessStatus } from '@/types';

export const RemoteAccessGate: React.FC = () => {
  const [accessStatus, setAccessStatus] = useState<RemoteAccessStatus | null>(null);
  const [remoteLabel, setRemoteLabel] = useState('');
  const [remotePasscode, setRemotePasscode] = useState('');
  const [gateBusy, setGateBusy] = useState(false);
  const [gateMsg, setGateMsg] = useState<string | null>(null);
  const [gateErr, setGateErr] = useState<string | null>(null);
  const isOwnerRef = useRef(false);

  useEffect(() => {
    const fn = api?.getAccessStatus;
    if (typeof fn !== 'function') return;

    let mounted = true;
    const fetchAccess = () => {
      fn()
        .then((st) => {
          if (mounted && st) {
            isOwnerRef.current = Boolean(st.isOwnerHost || st.accessCode === 'PUBLIC_HOSTING');
            setAccessStatus(st);
          }
        })
        .catch(() => {
          // Keep polling on transient network errors instead of dropping gate check
        });
    };

    fetchAccess();
    const onGateChanged = () => fetchAccess();
    window.addEventListener('vt:access-gate-changed', onGateChanged);

    // Poll every 3s whenever client is not verified as Host Owner (including transient offline states)
    const poll = window.setInterval(() => {
      if (isOwnerRef.current) return;
      fetchAccess();
    }, 3000);

    return () => {
      mounted = false;
      window.removeEventListener('vt:access-gate-changed', onGateChanged);
      window.clearInterval(poll);
    };
  }, []);

  if (!accessStatus || accessStatus.isOwnerHost || accessStatus.allowed) {
    return null;
  }

  const handleRequestApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateBusy(true);
    setGateErr(null);
    setGateMsg(null);
    try {
      const next = await api.requestAccessApproval(remoteLabel.trim());
      setAccessStatus(next);
      setGateMsg(
        next.allowed
          ? 'Access approved by Host Owner.'
          : 'Permission request sent to Host Owner on main laptop — waiting for approval...',
      );
    } catch (err) {
      setGateErr(err instanceof Error ? err.message : 'Unable to send access request');
    } finally {
      setGateBusy(false);
    }
  };

  const handlePasscodeUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remotePasscode.trim()) return;
    setGateBusy(true);
    setGateErr(null);
    setGateMsg(null);
    try {
      const next = await api.unlockAccessPasscode(remotePasscode.trim(), remoteLabel.trim());
      setAccessStatus(next);
      setRemotePasscode('');
      if (!next.allowed) {
        setGateMsg(next.message);
      }
    } catch (err) {
      setGateErr(err instanceof Error ? err.message : 'Invalid passcode');
    } finally {
      setGateBusy(false);
    }
  };

  return (
    <div
      data-testid="remote-access-gate"
      className="fixed inset-0 z-50 bg-[#070b14]/95 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-cyan-500/35 bg-[#111827] p-6 shadow-2xl space-y-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 shrink-0">
            {accessStatus.accessCode === 'REMOTE_PAUSED' || accessStatus.accessCode === 'DEVICE_REVOKED' ? (
              <ShieldAlert className="w-5 h-5 text-rose-400" />
            ) : (
              <Lock className="w-5 h-5" />
            )}
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-100">VIDORA Remote Access Gate</h2>
            <p className="text-xs text-slate-400 mt-0.5 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>
                {accessStatus.networkKind} ({accessStatus.clientIp})
              </span>
            </p>
          </div>
        </div>

        <div className="p-3 rounded-lg border border-[#263042] bg-[#0d1117] text-xs text-slate-300 leading-relaxed">
          {accessStatus.message}
        </div>

        {gateErr && (
          <div className="p-2.5 rounded border border-rose-500/40 bg-rose-500/10 text-xs text-rose-200">{gateErr}</div>
        )}
        {gateMsg && (
          <div className="p-2.5 rounded border border-cyan-500/40 bg-cyan-500/10 text-xs text-cyan-200">{gateMsg}</div>
        )}

        {accessStatus.accessCode === 'PASSCODE_REQUIRED' && (
          <form onSubmit={handlePasscodeUnlock} className="space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">Your Name / Laptop Label</label>
              <input
                type="text"
                value={remoteLabel}
                onChange={(e) => setRemoteLabel(e.target.value)}
                placeholder="e.g. Lab Laptop 2"
                className="w-full px-3 py-2 rounded bg-[#070b14] border border-[#263042] text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">Host Remote Passcode</label>
              <input
                type="password"
                value={remotePasscode}
                onChange={(e) => setRemotePasscode(e.target.value)}
                placeholder="Enter passcode from main laptop owner"
                className="w-full px-3 py-2 rounded bg-[#070b14] border border-[#263042] text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <button
              type="submit"
              disabled={gateBusy || !remotePasscode.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" /> Unlock Workspace
            </button>
          </form>
        )}

        {accessStatus.accessCode === 'APPROVAL_REQUIRED' && (
          <form onSubmit={handleRequestApproval} className="space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">Your Name / Laptop Label</label>
              <input
                type="text"
                value={remoteLabel}
                onChange={(e) => setRemoteLabel(e.target.value)}
                placeholder="e.g. Teammate Laptop"
                className="w-full px-3 py-2 rounded bg-[#070b14] border border-[#263042] text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <button
              type="submit"
              disabled={gateBusy}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" /> {gateBusy ? 'Sending...' : 'Request Access from Main Host'}
            </button>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Auto-checking every 3 seconds...</span>
              <button
                type="button"
                onClick={() => api.getAccessStatus?.().then(setAccessStatus)}
                className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
              >
                <RefreshCw className="w-3 h-3" /> Check Now
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
