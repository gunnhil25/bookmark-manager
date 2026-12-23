import React, { useState } from 'react';
import { Bookmark, Fingerprint, Loader2, Lock, UserPlus } from 'lucide-react';
import { api, setAuthToken } from '../api';
import { User } from '../types';
import { getPasskeyAssertion, isWebAuthnAvailable } from '../utils/webauthn';

interface AuthScreenProps {
  hasUsers: boolean;
  hasPasskeys: boolean;
  onAuthenticated: (user: User) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  hasUsers,
  hasPasskeys,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>(hasUsers ? 'login' : 'register');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [error, setError] = useState('');

  const webAuthnOk = isWebAuthnAvailable();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res =
        mode === 'register'
          ? await api.register({
              username: username.trim(),
              password,
              display_name: displayName.trim() || username.trim(),
            })
          : await api.login({ username: username.trim(), password });
      setAuthToken(res.access_token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err?.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handlePasskeyLogin = async () => {
    setError('');
    setPasskeyLoading(true);
    try {
      const { challenge_id, options } = await api.passkeyLoginOptions(username.trim() || undefined);
      const credential = await getPasskeyAssertion(options);
      const res = await api.passkeyLoginVerify({ challenge_id, credential });
      setAuthToken(res.access_token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err?.message || 'Passkey sign-in failed');
    } finally {
      setPasskeyLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900/80 shadow-2xl p-7 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center mx-auto shadow-lg shadow-indigo-500/25">
            <Bookmark className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">Bookmark Manager</h1>
          <p className="text-xs text-slate-400">
            {!hasUsers
              ? 'Create your admin account to get started (any existing bookmarks will be linked to this account).'
              : mode === 'login'
              ? 'Sign in to access your personal bookmark vault.'
              : 'Create a new personal bookmark account.'}
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-950 border border-slate-800">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`py-2 rounded-lg text-xs font-semibold transition ${
              mode === 'login' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`py-2 rounded-lg text-xs font-semibold transition ${
              mode === 'register' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Create Account
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Username</label>
            <input
              type="text"
              required
              autoFocus
              autoComplete="username webauthn"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. nick"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Display Name <span className="text-slate-500">(optional)</span>
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Nick"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Password</label>
            <input
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-sm font-semibold text-white flex items-center justify-center gap-2 transition disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : mode === 'login' ? (
              <Lock className="w-4 h-4" />
            ) : (
              <UserPlus className="w-4 h-4" />
            )}
            {mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        {mode === 'login' && (
          <div className="space-y-2.5 pt-2 border-t border-slate-800">
            <button
              type="button"
              disabled={!webAuthnOk || passkeyLoading}
              onClick={handlePasskeyLogin}
              className="w-full py-2.5 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-xs font-semibold text-slate-100 flex items-center justify-center gap-2 transition disabled:opacity-45"
            >
              {passkeyLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Fingerprint className="w-4 h-4 text-emerald-400" />
              )}
              Sign in with Passkey (Bitwarden / Biometrics)
            </button>
            {!webAuthnOk && (
              <p className="text-[11px] text-amber-400/90 text-center">
                Passkeys require HTTPS (e.g. reverse proxy / Tailscale HTTPS) or localhost.
              </p>
            )}
            {webAuthnOk && !hasPasskeys && (
              <p className="text-[11px] text-slate-500 text-center">
                Sign in with password first, then add a Passkey in Settings → Account & Passkeys.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
