'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api-client';
import { Eye, EyeOff, Loader2, ShieldCheck, Truck } from 'lucide-react';
import { useToast } from '@/components/ui/notification';

export default function LoginPage() {
  const router = useRouter();
  const { error: toastError, success: toastSuccess } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsLoading(true);
    setError('');

    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });

      const role = res?.activeMembership?.roleCode;
      toastSuccess('Autentikasi berhasil, memuat workspace armada...');
      
      if (role === 'driver') {
        router.push('/my-jobs');
      } else {
        router.push('/dashboard');
      }
    } catch (err: any) {
      const msg = err.message || 'Email atau kata sandi tidak valid';
      setError(msg);
      toastError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div data-confirm-skip className="min-h-screen w-full flex items-center justify-center p-4 relative overflow-hidden bg-slate-950">
      {/* Background Fleet Yard Logistics Image */}
      <div
        className="absolute inset-0 bg-cover bg-center z-0 scale-105 transform transition-transform duration-1000"
        style={{
          backgroundImage: 'url(/images/login-bg.jpg)',
        }}
      />

      {/* Dark Gradient Overlay to match Clean Report presentation theme */}
      <div className="absolute inset-0 bg-gradient-to-tr from-slate-950/95 via-slate-950/80 to-slate-900/60 z-10 backdrop-blur-[2px]" />

      {/* Subtle geometric yellow accent line inspired by Clean Report template */}
      <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-amber-500 to-transparent z-20" />

      {/* Main Login Card */}
      <div className="relative z-20 w-full max-w-md animate-in fade-in-50 zoom-in-95 duration-500">
        <Card className="shadow-2xl border-slate-700/60 bg-slate-900/85 backdrop-blur-xl">
          <CardHeader className="text-center pb-4 pt-8">
            <div className="w-14 h-14 bg-gradient-to-br from-amber-500 to-amber-600 rounded-2xl text-slate-950 font-black text-2xl flex items-center justify-center mx-auto shadow-lg shadow-amber-500/20 border border-amber-300/30">
              <Truck className="w-7 h-7 text-slate-950" />
            </div>
            <CardTitle className="text-2xl font-bold text-slate-100 tracking-tight mt-4 flex items-center justify-center gap-1.5">
              <span>FLEET</span>
              <span className="text-amber-400">OPS</span>
            </CardTitle>
            <CardDescription className="text-xs text-slate-400 uppercase tracking-widest mt-1">
              Enterprise Fleet Operations & Telematics
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-2 px-8 pb-8">
            {error && (
              <div className="mb-4 p-3 bg-rose-950/50 text-rose-200 text-xs rounded-lg border border-rose-800/60 flex items-center gap-2">
                <span className="text-base">⚠️</span>
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-slate-300 mb-1.5 font-medium text-xs tracking-wide">
                  ALAMAT EMAIL
                </label>
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@perusahaan.example"
                  className="h-11 text-sm bg-slate-800/80 border-slate-700 text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:ring-amber-400/20"
                  disabled={isLoading}
                />
              </div>

              <div>
                <label className="block text-slate-300 mb-1.5 font-medium text-xs tracking-wide">
                  KATA SANDI
                </label>
                <div className="relative">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-11 text-sm pr-12 bg-slate-800/80 border-slate-700 text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:ring-amber-400/20"
                    disabled={isLoading}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 transition-colors"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-2">
                <Button
                  type="submit"
                  disabled={isLoading || !email || !password}
                  className="w-full h-11 text-sm font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20 transition-all border border-amber-400/30"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin text-slate-950" />
                      Memverifikasi...
                    </>
                  ) : (
                    'Masuk ke Sistem'
                  )}
                </Button>
              </div>
            </form>

            <div className="mt-8 pt-4 border-t border-slate-800 text-center">
              <div className="flex items-center justify-center space-x-1.5 text-[11px] text-slate-500">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                <span>Multi-Tenant RBAC Security Enabled</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
