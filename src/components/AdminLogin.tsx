import React, { useState } from 'react';
import { useProgramContext } from '../context/ProgramContext';
import { ShieldCheck, Lock, User, AlertCircle, KeyRound, Eye, EyeOff } from 'lucide-react';

const STORAGE_REMEMBER_CREDS = 'pppt_login_remember_v1';

interface RememberedCredentials {
  remember: boolean;
  userId: string;
  password: string;
}

const loadRememberedCredentials = (): RememberedCredentials => {
  try {
    const raw = localStorage.getItem(STORAGE_REMEMBER_CREDS);
    if (!raw) return { remember: false, userId: '', password: '' };
    const parsed = JSON.parse(raw) as Partial<RememberedCredentials>;
    if (parsed && parsed.remember && typeof parsed.userId === 'string') {
      return {
        remember: true,
        userId: parsed.userId.toUpperCase(),
        password: typeof parsed.password === 'string' ? parsed.password : '',
      };
    }
  } catch {}
  return { remember: false, userId: '', password: '' };
};

export const AdminLogin: React.FC = () => {
  const { login } = useProgramContext();
  const initialCreds = loadRememberedCredentials();
  const [userId, setUserId] = useState(initialCreds.userId);
  const [password, setPassword] = useState(initialCreds.password);
  const [rememberMe, setRememberMe] = useState(initialCreds.remember);
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleToggleRemember = (checked: boolean) => {
    setRememberMe(checked);
    if (!checked) {
      try {
        localStorage.removeItem(STORAGE_REMEMBER_CREDS);
      } catch {}
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const normalizedId = userId.trim().toUpperCase();
    if (!normalizedId) {
      setErrorMessage('Sila masukkan ID Pengguna.');
      return;
    }
    if (!password) {
      setErrorMessage('Sila masukkan Kata Laluan.');
      return;
    }

    setIsLoading(true);
    try {
      const result = await login(normalizedId, password);
      if (!result.success) {
        setErrorMessage(result.message || 'Log masuk gagal.');
      } else {
        try {
          if (rememberMe) {
            localStorage.setItem(
              STORAGE_REMEMBER_CREDS,
              JSON.stringify({
                remember: true,
                userId: normalizedId,
                password,
              })
            );
          } else {
            localStorage.removeItem(STORAGE_REMEMBER_CREDS);
          }
        } catch {}
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto my-8">
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-6 sm:p-8">
        {/* Header with Icon */}
        <div className="text-center mb-6">
          <div className="w-12 h-12 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center mx-auto mb-3 shadow-xs">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 uppercase text-center mb-1.5 tracking-tight">
            LOG MASUK AKAUN PENGGUNA
          </h2>
          <p className="text-xs sm:text-sm font-medium text-slate-600 text-center leading-relaxed">
            Sila masukkan ID Pengguna dan Kata Laluan untuk mengakses halaman dan maklumat mengikut tahap kebenaran anda.
          </p>
        </div>

        {/* Error Notification */}
        {errorMessage && (
          <div className="mb-4 p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              ID Pengguna
            </label>
            <div className="relative">
              <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                required
                autoFocus
                autoComplete="username"
                value={userId}
                onChange={(e) => setUserId(e.target.value.toUpperCase())}
                placeholder="CTH: AMAN"
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-900 font-medium tracking-wide uppercase"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Kata Laluan
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-9 pr-9 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-900 font-medium tracking-wide"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                title={showPassword ? 'Sembunyi Kata Laluan' : 'Papar Kata Laluan'}
                aria-label={showPassword ? 'Sembunyi Kata Laluan' : 'Papar Kata Laluan'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-700 font-medium cursor-pointer select-none pt-0.5">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => handleToggleRemember(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 accent-slate-900 cursor-pointer"
            />
            <span>Ingat ID Pengguna dan Kata Laluan</span>
          </label>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full mt-2 py-2.5 px-4 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 active:scale-[0.99] transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>{isLoading ? 'Mengesahkan...' : 'Log Masuk'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
