import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, LogIn, UserPlus } from 'lucide-react';
import { AppShell } from '@/layouts/AppShell';
import { api } from '@/services/api';
import { useAuthStore } from '@/stores/useAuthStore';

export const AuthPage: React.FC = () => {
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>('login');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { login, register, loading } = useAuthStore();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      if (mode === 'login') {
        await login(identifier, password);
        navigate('/dashboard');
      } else if (mode === 'register') {
        await register(email, username, password, displayName || username);
        navigate('/dashboard');
      } else if (!resetToken) {
        const res = await api.recoverRequest(email);
        setMessage(
          res.devResetToken
            ? `${res.message} Dev recovery token: ${res.devResetToken}`
            : res.message,
        );
        if (res.devResetToken) setResetToken(res.devResetToken);
      } else {
        const res = await api.recoverReset(resetToken, newPassword);
        setMessage(res.message);
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    }
  };

  return (
    <AppShell>
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="rounded-lg border border-[#263042] bg-[#111827] p-6 space-y-5">
          <div>
            <h1 className="text-xl font-bold text-slate-100">
              {mode === 'login' ? 'Sign In to VIDORA' : mode === 'register' ? 'Create Account' : 'Recover Password'}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Sync your Verilog projects, simulation history, and challenge progress securely.
            </p>
          </div>

          <div className="flex rounded border border-[#263042] bg-[#0d1117] p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setMessage(null);
                setResetToken('');
              }}
              className={`flex-1 py-1.5 rounded flex items-center justify-center gap-1 ${
                mode === 'login' ? 'bg-cyan-500/20 text-cyan-300 font-medium' : 'text-slate-400'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" /> Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
                setMessage(null);
                setResetToken('');
              }}
              className={`flex-1 py-1.5 rounded flex items-center justify-center gap-1 ${
                mode === 'register' ? 'bg-cyan-500/20 text-cyan-300 font-medium' : 'text-slate-400'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" /> Register
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('recover');
                setError(null);
                setMessage(null);
              }}
              className={`flex-1 py-1.5 rounded flex items-center justify-center gap-1 ${
                mode === 'recover' ? 'bg-cyan-500/20 text-cyan-300 font-medium' : 'text-slate-400'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" /> Reset
            </button>
          </div>

          {error && <div className="p-2.5 rounded bg-rose-500/10 border border-rose-500/40 text-xs text-rose-200">{error}</div>}
          {message && <div className="p-2.5 rounded bg-emerald-500/10 border border-emerald-500/40 text-xs text-emerald-200 font-mono break-all">{message}</div>}

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'login' && (
              <>
                <div>
                  <label htmlFor="auth-login-ident" className="block text-xs text-slate-300 mb-1">Username or Email</label>
                  <input
                    id="auth-login-ident"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="w-full px-3 py-2 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="auth-login-pw" className="block text-xs text-slate-300 mb-1">Password</label>
                  <input
                    id="auth-login-pw"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                  />
                </div>
              </>
            )}

            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-reg-email" className="block text-xs text-slate-300 mb-1">Email</label>
                  <input
                    id="auth-reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="auth-reg-uname" className="block text-xs text-slate-300 mb-1">Username (min 2 chars)</label>
                  <input
                    id="auth-reg-uname"
                    type="text"
                    required
                    minLength={2}
                    maxLength={64}
                    pattern="[a-zA-Z0-9_.-]+"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-3 py-2 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="auth-reg-dname" className="block text-xs text-slate-300 mb-1">Display Name</label>
                  <input
                    id="auth-reg-dname"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-3 py-2 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="auth-reg-pw" className="block text-xs text-slate-300 mb-1">Password (min 6 chars)</label>
                  <input
                    id="auth-reg-pw"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                  />
                </div>
              </>
            )}

            {mode === 'recover' && (
              <>
                <div>
                  <label htmlFor="auth-rec-email" className="block text-xs text-slate-300 mb-1">Account Email</label>
                  <input
                    id="auth-rec-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                  />
                </div>
                {resetToken && (
                  <>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="auth-rec-token" className="text-xs text-slate-300">Reset Token</label>
                        <button
                          type="button"
                          onClick={() => {
                            setResetToken('');
                            setMessage(null);
                          }}
                          className="text-[11px] text-cyan-300 hover:underline"
                        >
                          Request New Token
                        </button>
                      </div>
                      <input
                        id="auth-rec-token"
                        type="text"
                        required
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        className="w-full px-3 py-2 rounded bg-[#0d1117] border border-[#263042] text-xs font-mono text-slate-100"
                      />
                    </div>
                    <div>
                      <label htmlFor="auth-rec-pw" className="block text-xs text-slate-300 mb-1">New Password</label>
                      <input
                        id="auth-rec-pw"
                        type="password"
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full px-3 py-2 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                      />
                    </div>
                  </>
                )}
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-60"
            >
              {mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : resetToken
                    ? 'Confirm Password Reset'
                    : 'Request Recovery Token'}
            </button>
          </form>
        </div>
      </div>
    </AppShell>
  );
};
