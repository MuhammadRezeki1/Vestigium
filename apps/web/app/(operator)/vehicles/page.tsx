'use client';

import React, { useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { Pagination, usePagination } from '@/components/ui/pagination';
import { apiFetch } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import { Plus, Truck, X, Search, ShieldCheck } from 'lucide-react';

export default function OperatorVehiclesPage() {
  const { success: toastSuccess, error: toastError } = useToast();
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [code, setCode] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [search, setSearch] = useState('');

  const loadVehicles = async () => {
    setIsLoading(true);
    try {
      const res = await apiFetch('/vehicles');
      const list = res?.data || res || [];
      setVehicles(Array.isArray(list) ? list : []);
    } catch (err: any) {
      console.error('Failed to load vehicles:', err);
      toastError(err.message || 'Gagal memuat data armada');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadVehicles();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      toastError('Kode armada wajib diisi');
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch('/vehicles', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim(), plateNumber: plateNumber.trim() || undefined }),
      });
      toastSuccess(`Armada ${code} berhasil didaftarkan ke sistem!`);
      setShowCreateModal(false);
      setCode('');
      setPlateNumber('');
      await loadVehicles();
    } catch (err: any) {
      toastError(err.message || 'Gagal menambahkan kendaraan');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredVehicles = vehicles.filter(
    (v) =>
      v.code.toLowerCase().includes(search.toLowerCase()) ||
      (v.plateNumber && v.plateNumber.toLowerCase().includes(search.toLowerCase()))
  );

  const { data: paginatedVehicles, pagination, setPage } = usePagination(filteredVehicles, 8);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <Truck className="w-6 h-6 text-amber-400" />
            <span>Manajemen Armada Kendaraan</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Daftar armada logistik, pelat nomor registrasi, dan status ketersediaan operasional.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button
            onClick={() => setShowCreateModal(true)}
            className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs h-9 shadow-lg shadow-amber-500/20"
          >
            <Plus className="w-4 h-4 mr-1.5" /> Tambah Kendaraan
          </Button>
        </div>
      </div>

      <Card className="border-slate-800 bg-slate-900/80 backdrop-blur-md overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="relative w-full max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Cari kode armada atau plat..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-8 text-xs bg-slate-800 border-slate-700 text-slate-100 placeholder:text-slate-500"
            />
          </div>
          <span className="text-xs text-slate-400 font-mono">
            Total Terdaftar: <span className="font-bold text-amber-400">{filteredVehicles.length}</span>
          </span>
        </div>

        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="border-slate-800 hover:bg-transparent">
                <TableHead>Kode Kendaraan</TableHead>
                <TableHead>Nomor Plat Polisi</TableHead>
                <TableHead>Status Operasional</TableHead>
                <TableHead>Waktu Didaftarkan</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center py-12 text-slate-400 text-xs">
                    Memuat data armada...
                  </TableCell>
                </TableRow>
              ) : paginatedVehicles.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center py-12 text-slate-400 text-xs">
                    Tidak ada kendaraan yang terdaftar.
                  </TableCell>
                </TableRow>
              ) : (
                paginatedVehicles.map((v) => (
                  <TableRow key={v.id} className="border-slate-800 hover:bg-slate-800/40">
                    <TableCell className="font-bold text-amber-400 text-xs flex items-center font-mono">
                      <Truck className="w-4 h-4 mr-2 text-slate-400" />
                      {v.code}
                    </TableCell>
                    <TableCell className="text-xs text-slate-300 font-mono">{v.plateNumber || '-'}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          v.status === 'available'
                            ? 'success'
                            : v.status === 'in_service'
                            ? 'default'
                            : 'destructive'
                        }
                      >
                        {v.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-slate-400 font-mono">
                      {new Date(v.createdAt).toLocaleDateString('id-ID')}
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

      {/* Add Vehicle Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in-0 duration-200">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-slate-100 text-base">Registrasi Armada Baru</h3>
              <button onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-slate-200">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 mb-1 font-medium">Kode Armada (Unik) *</label>
                <Input
                  required
                  placeholder="TRK-08 / VAN-04"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="bg-slate-800 border-slate-700 text-slate-100 h-9 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1 font-medium">Nomor Plat Polisi (Opsional)</label>
                <Input
                  placeholder="B 9876 NUA"
                  value={plateNumber}
                  onChange={(e) => setPlateNumber(e.target.value)}
                  className="bg-slate-800 border-slate-700 text-slate-100 h-9 font-mono"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-3 border-t border-slate-800">
                <Button type="button" variant="outline" onClick={() => setShowCreateModal(false)} className="border-slate-700 text-slate-300">
                  Batal
                </Button>
                <Button type="submit" disabled={isSubmitting} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold">
                  {isSubmitting ? 'Menyimpan...' : 'Simpan Armada'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
