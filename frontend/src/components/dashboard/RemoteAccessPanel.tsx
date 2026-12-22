import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Globe,
  KeyRound,
  Laptop,
  Lock,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
  Unlock,
} from 'lucide-react';
import { api } from '@/services/api';
import type { RemoteAccessStatus } from '@/types';

export const RemoteAccessPanel: React.FC = () => {
  const [status, setStatus] = useState<RemoteAccessStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const next = await api.getAccessStatus?.();
      if (next) {
        setStatus(next);
        setFeedback((prev) => (next.publicUrl && prev?.includes('Generating a fresh') ? null : prev));
      }
      setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Failed to load access control status');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus(false);
    const timer = window.setInterval(() => {
      loadStatus(true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, []);

  if (loading && !status) return null;
  if (!status || !status.isOwnerHost) return null;

  const pendingCount = status.devices.filter((d) => d.status === 'pending').length;

  const handleToggleRemote = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateAccessConfig({ remote_access_enabled: !status.remoteAccessEnabled });
      setStatus(res);
      setFeedback(res.remoteAccessEnabled ? 'Remote laptop access enabled.' : 'All remote laptops paused immediately.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update remote access state');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleApproval = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateAccessConfig({ require_explicit_approval: !status.requireExplicitApproval });
      setStatus(res);
      setFeedback(
        res.requireExplicitApproval
          ? 'Owner approval now required for every new remote laptop.'
          : 'Auto-approve enabled for remote laptops.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update approval policy');
    } finally {
      setBusy(false);
    }
  };

  const handleSetPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateAccessConfig({
        new_passcode: passcodeInput.trim(),
        require_passcode: true,
      });
      setStatus(res);
      setPasscodeInput('');
      setFeedback('Remote access passcode saved. Existing remote devices must re-enter it.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save passcode');
    } finally {
      setBusy(false);
    }
  };

  const handleClearPasscode = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateAccessConfig({ require_passcode: false, new_passcode: '' });
      setStatus(res);
      setFeedback('Passcode lock removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear passcode');
    } finally {
      setBusy(false);
    }
  };

  const handleDecide = async (deviceId: string, action: 'approve' | 'revoke' | 'remove') => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.decideAccessDevice(deviceId, action);
      setStatus(res);
      setFeedback(`Device ${action === 'approve' ? 'approved' : action === 'revoke' ? 'revoked' : 'removed'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update device decision');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyUrl = async () => {
    if (!status.publicUrl) return;
    try {
      await navigator.clipboard.writeText(status.publicUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRestartTunnel = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.restartPublicTunnel();
      setStatus(res);
      setFeedback('Generating a fresh public HTTPS link (takes ~4-8 seconds)...');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request tunnel reconnect');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      data-testid="owner-remote-access-panel"
      className="p-5 rounded-lg border border-cyan-500/30 bg-[#0e1526]/75 backdrop-blur-md shadow-xl shadow-black/30 space-y-4"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="p-2 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 shrink-0">
            <Shield className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Remote Access Control</h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                MAIN HOST OWNER
              </span>
              {pendingCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  {pendingCount} awaiting your approval
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Share VIDORA with other laptops across different Wi-Fi/internet networks while keeping master control in your hand.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleToggleRemote}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold border transition-colors ${
              status.remoteAccessEnabled
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25'
                : 'bg-rose-500/20 border-rose-500/50 text-rose-200 hover:bg-rose-500/30'
            }`}
          >
            {status.remoteAccessEnabled ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {status.remoteAccessEnabled ? 'Remote Active (Click to Lock)' : 'Remote Locked (Click to Enable)'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleToggleApproval}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border transition-colors ${
              status.requireExplicitApproval
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                : 'bg-[#0d1117]/80 border-[#263042] text-slate-300 hover:text-white'
            }`}
          >
            {status.requireExplicitApproval ? 'Approval Gate: ON' : 'Approval Gate: Auto'}
          </button>

          <button
            type="button"
            onClick={() => loadStatus(false)}
            title="Refresh remote devices"
            className="p-1.5 rounded border border-[#263042] bg-[#0d1117]/80 text-slate-300 hover:text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="px-3 py-2 rounded border border-rose-500/40 bg-rose-500/10 text-rose-200 text-xs">{error}</div>
      )}
      {feedback && (
        <div className="px-3 py-1.5 rounded border border-cyan-500/30 bg-cyan-500/10 text-cyan-200 text-xs">{feedback}</div>
      )}

      {/* Shareable Remote URL + Passcode Bar */}
      <div className="grid lg:grid-cols-2 gap-3">
        <div className="p-3 rounded border border-[#263042] bg-[#0d1117]/80 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
              <Globe className="w-3.5 h-3.5 text-cyan-300" /> Cross-Network HTTPS Share Link
            </span>
            <div className="flex items-center gap-2">
              <span className={`font-mono ${status.publicUrl ? 'text-emerald-300' : 'text-amber-300'}`}>
                {status.publicUrl ? 'Tunnel Live' : status.tunnelRestarting ? 'Reconnecting...' : 'Tunnel Offline / LAN Only'}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={handleRestartTunnel}
                title="Generate a fresh public HTTPS link if external devices cannot connect"
                className="px-2 py-0.5 rounded border border-[#263042] bg-[#111827] text-[10px] text-cyan-300 hover:border-cyan-500/40 disabled:opacity-50"
              >
                New Link
              </button>
            </div>
          </div>
          {status.publicUrl ? (
            <div className="flex items-center gap-2">
              <code className="flex-1 px-2.5 py-1.5 rounded bg-[#070b14] border border-[#263042] text-xs font-mono text-cyan-300 truncate">
                {status.publicUrl}
              </code>
              <button
                type="button"
                onClick={handleCopyUrl}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 shrink-0"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedUrl ? 'Copied' : 'Copy'}
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              {status.tunnelRestarting
                ? 'Connecting a fresh public HTTPS tunnel — share link will appear here automatically in a few seconds.'
                : 'Click "New Link" above or run start-vidora-public.bat to generate an encrypted public HTTPS share link.'}
            </p>
          )}
          {status.publicUrl && status.publicUrl.includes('pinggy') && (
            <div className="text-[10px] text-amber-300/90">
              First visit shows Pinggy&apos;s one-time notice screen &mdash; click &ldquo;Enter site&rdquo; once to open VIDORA.
            </div>
          )}
          {status.lanUrls && status.lanUrls.length > 0 && (
            <div className="text-[10px] text-slate-500 font-mono truncate">
              LAN fallback (HTTP &ldquo;Not secure&rdquo;): {status.lanUrls[0]} &mdash; use https:// share link above for HTTPS padlock
            </div>
          )}
        </div>

        <form
          onSubmit={handleSetPasscode}
          className="p-3 rounded border border-[#263042] bg-[#0d1117]/80 flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
              <KeyRound className="w-3.5 h-3.5 text-amber-300" /> Optional Remote Passcode
            </span>
            <span className="font-mono text-slate-300">{status.requirePasscode ? 'Passcode Active' : 'No Passcode'}</span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="password"
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder={status.requirePasscode ? 'Set new passcode (4+ chars)' : 'Optional passcode for external laptops'}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-[#070b14] border border-[#263042] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={busy || passcodeInput.trim().length < 4}
              className="px-2.5 py-1.5 rounded border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 text-xs font-semibold hover:bg-cyan-500/25 disabled:opacity-50 shrink-0"
            >
              Save
            </button>
            {status.requirePasscode && (
              <button
                type="button"
                disabled={busy}
                onClick={handleClearPasscode}
                className="px-2.5 py-1.5 rounded border border-rose-500/40 text-rose-300 text-xs hover:bg-rose-500/15 shrink-0"
              >
                Clear
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Connected / Pending Remote Laptops */}
      <div className="space-y-2">
        <div className="text-xs font-medium text-slate-300 flex items-center justify-between">
          <span>Remote Laptops ({status.devices.length})</span>
          <span className="text-[11px] text-slate-500">Approve or revoke any external laptop instantaneously</span>
        </div>
        {status.devices.length === 0 ? (
          <div className="p-3 rounded border border-dashed border-[#263042] bg-[#0d1117]/60 text-xs text-slate-500 text-center">
            No remote laptops connected yet. Open the public HTTPS link or LAN URL on another laptop — it will appear here for your approval.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-2">
            {status.devices.map((dev) => (
              <div
                key={dev.deviceId}
                className="p-3 rounded border border-[#263042] bg-[#0d1117]/85 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Laptop className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                    <span className="text-xs font-semibold text-slate-100 truncate">{dev.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                        dev.status === 'approved'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : dev.status === 'revoked'
                            ? 'bg-rose-500/15 text-rose-300'
                            : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {dev.status.toUpperCase()}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono truncate mt-0.5">
                    {dev.ip} • {dev.networkKind}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {dev.status !== 'approved' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDecide(dev.deviceId, 'approve')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500 text-slate-950 text-[11px] font-semibold hover:bg-emerald-400"
                    >
                      <CheckCircle2 className="w-3 h-3" /> Approve
                    </button>
                  )}
                  {dev.status !== 'revoked' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDecide(dev.deviceId, 'revoke')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-500/40 text-rose-300 text-[11px] hover:bg-rose-500/15"
                    >
                      <ShieldAlert className="w-3 h-3" /> Revoke
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDecide(dev.deviceId, 'remove')}
                    title="Remove device record"
                    className="p-1 rounded border border-[#263042] text-slate-400 hover:text-rose-300"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
