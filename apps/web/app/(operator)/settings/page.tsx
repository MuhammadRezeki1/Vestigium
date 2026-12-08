'use client';

import React, { useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { Pagination, usePagination } from '@/components/ui/pagination';
import { apiFetch } from '@/lib/api-client';
import { AiSettings } from '@/components/dashboard/ai-settings';
import { WhatsAppConnectionSettings } from '@/components/dashboard/whatsapp-connection-settings';
import { useToast } from '@/components/ui/notification';
import { Users, Phone, ShieldCheck, Plus, Check, Settings, X, UserPlus, Truck, Shield, Eye, Lock, Mail, User } from 'lucide-react';

export default function OperatorSettingsPage() {
  const { success: toastSuccess, error: toastError } = useToast();
  const [members, setMembers] = useState<any[]>([]);
  const [selectedMember, setSelectedMember] = useState<any | null>(null);
  const [phoneE164, setPhoneE164] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  // Create User Modal State
  const [showCreateUserModal, setShowCreateUserModal] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserPhone, setNewUserPhone] = useState('');
  const [newUserRole, setNewUserRole] = useState<'driver' | 'operator' | 'admin' | 'viewer'>('driver');
  const [isCreatingUser, setIsCreatingUser] = useState(false);

  const loadMembers = async () => {
    setIsLoading(true);
    try {
      const res = await apiFetch('/memberships');
      const list = res?.data || res || [];
      setMembers(Array.isArray(list) ? list : []);
    } catch (err: any) {
      console.error('Failed to load memberships:', err);
      toastError(err.message || 'Gagal memuat daftar anggota');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName.trim() || !newUserEmail.trim()) {
      toastError('Nama lengkap dan email wajib diisi');
      return;
    }
    if (newUserPassword.trim().length < 8) {
      toastError('Kata sandi wajib diisi minimal 8 karakter');
      return;
    }

    setIsCreatingUser(true);
    try {
      await apiFetch('/memberships', {
        method: 'POST',
        body: JSON.stringify({
          name: newUserName.trim(),
          email: newUserEmail.trim(),
          password: newUserPassword.trim(),
          phone: newUserPhone.trim() || undefined,
          roleCode: newUserRole,
        }),
      });

      toastSuccess(`Pengguna baru ${newUserName.trim()} (${newUserRole.toUpperCase()}) berhasil dibuat! Akun siap digunakan untuk login.`);
      setShowCreateUserModal(false);
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPhone('');
      setNewUserPassword('');
      await loadMembers();
    } catch (err: any) {
      console.error('Failed to create user:', err);
      toastError(err.message || 'Gagal membuat pengguna baru');
    } finally {
      setIsCreatingUser(false);
    }
  };

  useEffect(() => {
    loadMembers();
    apiFetch<any>('/me').then((profile) => setIsAdmin(profile.activeMembership?.roleCode === 'admin')).catch(() => {});
  }, []);

  const handleConsentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember || !phoneE164.trim()) {
      toastError('Nomor WhatsApp valid wajib diisi');
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch(`/report-recipients/${selectedMember.id}/consent`, {
        method: 'POST',
        body: JSON.stringify({
          phoneE164: phoneE164.trim(),
          consentSource: 'admin_recorded',
        }),
      });

      toastSuccess(`Persetujuan WhatsApp untuk ${selectedMember.userName} berhasil disimpan!`);
      setSelectedMember(null);
      setPhoneE164('');
      await loadMembers();
    } catch (err: any) {
      toastError(err.message || 'Gagal menyimpan persetujuan WhatsApp');
    } finally {
      setIsSubmitting(false);
    }
  };

  const { data: paginatedMembers, pagination, setPage } = usePagination(members, 8);

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="border-b border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <Settings className="w-6 h-6 text-amber-400" />
            <span>Pengaturan Organisasi & Akses Pengguna</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Kelola keanggotaan multi-tenant, 4 peran sistem (Admin, Operator, Driver, Viewer), dan buat user baru untuk Driver / Operator.
          </p>
        </div>
        <Button
          onClick={() => setShowCreateUserModal(true)}
          className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center gap-2 shadow-lg shadow-amber-500/20"
        >
          <UserPlus className="w-4 h-4" />
          <span>Tambah Pengguna Baru</span>
        </Button>
      </div>

      <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md overflow-hidden">
        <CardHeader className="border-b border-slate-800 pb-3">
          <CardTitle className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
            <Users className="w-4 h-4 text-amber-400" />
            <span>Daftar Anggota Organisasi Terdaftar</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="border-slate-800 hover:bg-transparent">
                <TableHead>Nama Anggota</TableHead>
                <TableHead>Email Login</TableHead>
                <TableHead>Nomor Telepon</TableHead>
                <TableHead>Role Sistem</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Izin WA</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-10 text-xs text-slate-400">
                    Memuat daftar anggota...
                  </TableCell>
                </TableRow>
              ) : paginatedMembers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-10 text-xs text-slate-500">
                    Tidak ada anggota ditemukan.
                  </TableCell>
                </TableRow>
              ) : (
                paginatedMembers.map((m) => (
                  <TableRow key={m.id} className="border-slate-800 hover:bg-slate-800/40">
                    <TableCell className="font-semibold text-xs text-slate-100">{m.userName}</TableCell>
                    <TableCell className="text-xs text-slate-300 font-mono">{m.userEmail}</TableCell>
                    <TableCell className="text-xs text-slate-400 font-mono">{m.userPhone || '-'}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="uppercase font-bold text-[10px] border-slate-700 bg-slate-800 text-amber-400">
                        {m.roleCode}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={m.status === 'active' ? 'success' : 'destructive'}>
                        {m.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelectedMember(m);
                          setPhoneE164(m.userPhone || '+628');
                        }}
                        className="h-7 text-xs border-slate-700 bg-slate-800 hover:bg-slate-700 text-amber-300"
                      >
                        Persetujuan WA
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>

          <Pagination
            totalItems={pagination.totalItems}
            itemsPerPage={pagination.itemsPerPage}
            currentPage={pagination.page}
            onPageChange={setPage}
          />
        </CardContent>
      </Card>

      {isAdmin && <WhatsAppConnectionSettings />}
      {isAdmin && <AiSettings />}

      {/* Create User Modal */}
      {showCreateUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in-0 duration-200">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-100 text-base">Tambah Pengguna Baru</h3>
                  <p className="text-[11px] text-slate-400">Buat akun untuk Driver, Operator, atau Admin baru</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateUserModal(false)}
                className="text-slate-400 hover:text-slate-200 p-1 rounded-lg hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateUserSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 mb-1.5 font-medium flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-amber-400" />
                  <span>Nama Lengkap *</span>
                </label>
                <Input
                  required
                  placeholder="Contoh: Budi Santoso / Agus Driver"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className="bg-slate-800 border-slate-700 text-slate-100 h-9"
                />
              </div>

              <div>
                <label className="block text-slate-300 mb-1.5 font-medium flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-amber-400" />
                  <span>Alamat Email Login *</span>
                </label>
                <Input
                  type="email"
                  required
                  placeholder="Contoh: driver.agus@nusantara.demo"
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  className="bg-slate-800 border-slate-700 text-slate-100 h-9 font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-300 mb-1.5 font-medium flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Kata Sandi Login *</span>
                </label>
                <Input
                  type="text"
                  required
                  placeholder="Minimal 8 karakter"
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  className="bg-slate-800 border-slate-700 text-slate-100 h-9 font-mono"
                />
                <p className="text-[10px] text-slate-500 mt-1">Wajib minimal 8 karakter; tidak ada sandi default.</p>
              </div>

              <div>
                <label className="block text-slate-300 mb-1.5 font-medium flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-amber-400" />
                  <span>Nomor Telepon / WhatsApp (Opsional)</span>
                </label>
                <Input
                  placeholder="+6281234567890"
                  value={newUserPhone}
                  onChange={(e) => setNewUserPhone(e.target.value)}
                  className="bg-slate-800 border-slate-700 text-slate-100 h-9 font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-300 mb-2 font-medium">Peran / Role Pengguna *</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewUserRole('driver')}
                    className={`flex items-center gap-2 p-2.5 rounded-lg border text-left transition ${
                      newUserRole === 'driver'
                        ? 'border-emerald-500 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-800 bg-slate-850 hover:bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Truck className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="font-bold text-xs">Driver</div>
                      <div className="text-[10px] opacity-75">Eksekusi rute & stop</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNewUserRole('operator')}
                    className={`flex items-center gap-2 p-2.5 rounded-lg border text-left transition ${
                      newUserRole === 'operator'
                        ? 'border-amber-500 bg-amber-500/10 text-amber-300'
                        : 'border-slate-800 bg-slate-850 hover:bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Users className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="font-bold text-xs">Operator</div>
                      <div className="text-[10px] opacity-75">Dispatch & pantau armada</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNewUserRole('admin')}
                    className={`flex items-center gap-2 p-2.5 rounded-lg border text-left transition ${
                      newUserRole === 'admin'
                        ? 'border-blue-500 bg-blue-500/10 text-blue-300'
                        : 'border-slate-800 bg-slate-850 hover:bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Shield className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="font-bold text-xs">Admin</div>
                      <div className="text-[10px] opacity-75">Akses penuh & konfigurasi</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNewUserRole('viewer')}
                    className={`flex items-center gap-2 p-2.5 rounded-lg border text-left transition ${
                      newUserRole === 'viewer'
                        ? 'border-purple-500 bg-purple-500/10 text-purple-300'
                        : 'border-slate-800 bg-slate-850 hover:bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Eye className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="font-bold text-xs">Viewer</div>
                      <div className="text-[10px] opacity-75">Hanya melihat dashboard</div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="flex justify-end space-x-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowCreateUserModal(false)}
                  className="border-slate-700 text-slate-300 hover:bg-slate-800"
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  disabled={isCreatingUser}
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
                >
                  {isCreatingUser ? 'Menyimpan...' : 'Buat Pengguna'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WhatsApp Consent Modal */}
      {selectedMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in-0 duration-200">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-slate-100 text-base">Rekam Persetujuan Penerima WA</h3>
              <button onClick={() => setSelectedMember(null)} className="text-slate-400 hover:text-slate-200">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Mendaftarkan nomor ponsel <strong>{selectedMember.userName}</strong> untuk menerima ringkasan snapshot PDF armada via WhatsApp.
            </p>

            <form onSubmit={handleConsentSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 mb-1 font-medium">Nomor WhatsApp Format E.164 *</label>
                <Input
                  required
                  placeholder="+6281234567890"
                  value={phoneE164}
                  onChange={(e) => setPhoneE164(e.target.value)}
                  className="bg-slate-800 border-slate-700 text-slate-100 h-9 font-mono"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-3 border-t border-slate-800">
                <Button type="button" variant="outline" onClick={() => setSelectedMember(null)} className="border-slate-700 text-slate-300">
                  Batal
                </Button>
                <Button type="submit" disabled={isSubmitting} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold">
                  {isSubmitting ? 'Menyimpan...' : 'Catat Persetujuan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
