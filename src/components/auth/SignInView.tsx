import { Anchor, Lock } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import { useAuthStore } from '../../store/useAuthStore';
import type { AuthUser } from '../../types/domain';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { Button, Input, Label } from '../ui/primitives';

export function SignInView() {
  const setSession = useAuthStore((s) => s.setSession);
  const [email, setEmail] = useState('admin@exportdocs.io');
  const [password, setPassword] = useState('ExportDocs2026!');
  const [busy, setBusy] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ accessToken: string; refreshToken: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      setSession(res);
      toast.success(`Welcome back, ${res.user.fullName}`);
    } catch (err: any) {
      toast.error(err.message || 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        {/* Brand Header */}
        <div className="bg-slate-900 text-white px-4 py-5 sm:px-8 sm:py-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-md bg-blue-700 flex items-center justify-center shrink-0">
              <Anchor className="h-5 w-5 text-white" />
            </div>
            <div className="min-w-0">
              <span className="text-lg font-bold tracking-tight block leading-none truncate">ExportDocs</span>
              <span className="text-xs text-slate-400 mt-1 block truncate">Export Documentation</span>
            </div>
          </div>
          <PWAInstallButton tone="dark" />
        </div>

        {/* Sign In Form */}
        <div className="p-4 sm:p-8">
          <div className="space-y-5">
            <div>
              <h1 className="text-xl font-bold text-slate-900">Sign In</h1>
              <p className="text-xs text-slate-500 mt-1">Enter your account credentials to continue.</p>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <Label htmlFor="login-email">Email Address</Label>
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@company.com"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="login-password">Password</Label>
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary" className="w-full" loading={busy}>
                <Lock className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </Button>
              <div className="pt-2 text-center text-xs text-slate-500">
                <span>Demo Admin: </span>
                <span className="font-mono text-slate-700 font-medium">admin@exportdocs.io</span>
                <span className="text-slate-400"> / </span>
                <span className="font-mono text-slate-700 font-medium">ExportDocs2026!</span>
              </div>
            </form>

          </div>
        </div>
      </div>
    </div>
  );
}
