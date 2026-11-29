'use client';

import React, { useCallback, useEffect, useRef, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch, apiUpload, ApiError, sha256Hex } from '@/lib/api-client';
import { useToast } from '@/components/ui/notification';
import {
  CreateIncidentSchema,
  IncidentReportContextQuerySchema,
  IncidentSeverity,
  IncidentType,
  INCIDENT_DESCRIPTION_MAX_LENGTH,
  INCIDENT_DESCRIPTION_MIN_LENGTH,
  INCIDENT_ATTACHMENT_MAX_COUNT,
  INCIDENT_IMAGE_MAX_BYTES,
  INCIDENT_VIDEO_MAX_BYTES,
  INCIDENT_TYPE_DETAIL_MAX_LENGTH,
  INCIDENT_TYPE_DETAIL_MIN_LENGTH,
} from '@fleetops/contracts';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Info,
  Send,
  ShieldAlert,
  Truck,
  ImagePlus,
  Video,
  X,
} from 'lucide-react';

const INCIDENT_MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']);

const INCIDENT_TYPE_OPTIONS: Array<{ value: IncidentType; label: string }> = [
  {
    value: IncidentType.VEHICLE_ISSUE,
    label: 'Masalah Kendaraan (Ban bocor, mesin, rem, dsb.)',
  },
  {
    value: IncidentType.STALE_GPS,
    label: 'Kendala GPS / Hilang Sinyal / Navigasi',
  },
  {
    value: IncidentType.OVERDUE_JOB,
    label: 'Keterlambatan Rute (Macet total, penutupan jalan)',
  },
  {
    value: IncidentType.MANUAL,
    label: 'Lainnya (ketik tipe kendala manual)',
  },
];

const CUSTOM_TYPE_SUGGESTIONS = [
  'Ban dalam pecah',
  'Mesin overheat',
  'Rem blong',
  'Kecelakaan lalu lintas',
  'Jalan ditutup / dialihkan',
];

const SEVERITY_OPTIONS: Array<{
  value: IncidentSeverity;
  label: string;
  activeClass: string;
  idleClass: string;
}> = [
  {
    value: IncidentSeverity.LOW,
    label: 'Rendah',
    activeClass: 'bg-slate-600/40 border-slate-300 text-slate-100 shadow-sm',
    idleClass: 'border-slate-700 text-slate-300',
  },
  {
    value: IncidentSeverity.MEDIUM,
    label: 'Sedang',
    activeClass: 'bg-amber-500/20 border-amber-400 text-amber-300 shadow-sm',
    idleClass: 'border-amber-500/50 text-amber-300',
  },
  {
    value: IncidentSeverity.HIGH,
    label: 'Tinggi',
    activeClass: 'bg-orange-500/20 border-orange-400 text-orange-300 shadow-sm',
    idleClass: 'border-orange-500/60 text-orange-300',
  },
  {
    value: IncidentSeverity.CRITICAL,
    label: 'Kritis',
    activeClass: 'bg-rose-500/20 border-rose-400 text-rose-300 shadow-sm',
    idleClass: 'border-rose-500/60 text-rose-300',
  },
];

interface ValidationIssueLike {
  path: (string | number)[];
  message: string;
}

function friendlyFieldError(field: string, message: string): string {
  switch (field) {
    case 'type':
      return 'Pilih tipe kendala operasional terlebih dahulu.';
    case 'typeDetail':
      if (message.includes('only allowed')) {
        return 'Tipe kendala manual hanya boleh dipakai untuk opsi "Lainnya".';
      }
      if (message.includes('required')) {
        return `Tipe kendala manual wajib diisi ${INCIDENT_TYPE_DETAIL_MIN_LENGTH}-${INCIDENT_TYPE_DETAIL_MAX_LENGTH} karakter.`;
      }
      return `Tipe kendala manual harus ${INCIDENT_TYPE_DETAIL_MIN_LENGTH}-${INCIDENT_TYPE_DETAIL_MAX_LENGTH} karakter.`;
    case 'severity':
      return 'Pilih tingkat keparahan insiden.';
    case 'description':
      return `Deskripsi wajib diisi ${INCIDENT_DESCRIPTION_MIN_LENGTH}-${INCIDENT_DESCRIPTION_MAX_LENGTH} karakter agar dispatcher memahami situasinya.`;
    case 'jobId':
    case 'vehicleId':
      return 'Laporan harus terhubung ke tepat satu tugas atau satu kendaraan.';
    default:
      return message;
  }
}

function mapIssuesToFieldErrors(issues: ValidationIssueLike[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const field = String(issue.path?.[0] ?? 'form');
    if (errors[field]) continue;
    errors[field] = friendlyFieldError(field, issue.message);
  }
  return errors;
}

function severityLabel(value?: string | null): string {
  const match = SEVERITY_OPTIONS.find((option) => option.value === value);
  return match ? match.label : value || '-';
}

function ReportIncidentPageContent() {
  const searchParams = useSearchParams();
  const jobIdParam = searchParams.get('jobId');
  const vehicleIdParam = searchParams.get('vehicleId');
  const { success: toastSuccess, error: toastError } = useToast();

  const [targetJob, setTargetJob] = useState<any | null>(null);
  const [targetVehicle, setTargetVehicle] = useState<any | null>(null);
  const [isLoadingTarget, setIsLoadingTarget] = useState<boolean>(true);
  const [targetError, setTargetError] = useState<string>('');

  const [type, setType] = useState<string>(IncidentType.VEHICLE_ISSUE);
  const [customType, setCustomType] = useState<string>('');
  const [severity, setSeverity] = useState<IncidentSeverity>(IncidentSeverity.MEDIUM);
  const [description, setDescription] = useState<string>('');
  const [mediaFiles, setMediaFiles] = useState<File[]>([]);
  const [mediaPreviews, setMediaPreviews] = useState<string[]>([]);
  const [uploadProgress, setUploadProgress] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitted, setSubmitted] = useState<any | null>(null);
  const verifiedUploadsRef = useRef(new WeakMap<File, string>());

  useEffect(() => {
    const previews = mediaFiles.map((file) => URL.createObjectURL(file));
    setMediaPreviews(previews);
    return () => previews.forEach((url) => URL.revokeObjectURL(url));
  }, [mediaFiles]);

  const isCustomType = type === IncidentType.MANUAL;
  const resolvedJobId: string | null = targetJob?.id || null;
  const resolvedVehicleId: string | null = targetVehicle?.id || null;
  const backHref = '/my-jobs';

  useEffect(() => {
    let isActive = true;

    const loadTarget = async () => {
      if (!jobIdParam && !vehicleIdParam) {
        setIsLoadingTarget(false);
        setTargetError('Pilih tugas pada halaman Daftar Tugas sebelum melaporkan kendala.');
        return;
      }

      const subject = IncidentReportContextQuerySchema.safeParse(
        jobIdParam ? { jobId: jobIdParam } : { vehicleId: vehicleIdParam }
      );
      if (!subject.success) {
        setIsLoadingTarget(false);
        setTargetError('ID tugas atau kendaraan pada tautan tidak valid. Buka laporan dari halaman tugas.');
        return;
      }

      try {
        const subjectQuery = subject.data.jobId
          ? `jobId=${encodeURIComponent(subject.data.jobId)}`
          : `vehicleId=${encodeURIComponent(subject.data.vehicleId!)}`;
        const context = await apiFetch(`/incidents/report-context?${subjectQuery}`);
        if (!isActive) return;
        setTargetJob(context.job);
        setTargetVehicle(context.vehicle);
      } catch (err: any) {
        if (!isActive) return;
        setTargetError(err instanceof ApiError && (err.status === 403 || err.status === 404)
          ? 'Tugas atau kendaraan tidak ditemukan dalam penugasan akun pengemudi Anda.'
          : err?.message || 'Gagal memuat subjek laporan insiden.');
      } finally {
        if (isActive) setIsLoadingTarget(false);
      }
    };

    loadTarget();
    return () => {
      isActive = false;
    };
  }, [jobIdParam, vehicleIdParam]);

  const buildPayload = useCallback(
    () => ({
      type,
      typeDetail: isCustomType ? customType.trim() : null,
      severity,
      description: description.trim(),
      jobId: resolvedJobId,
      vehicleId: resolvedJobId ? null : resolvedVehicleId,
    }),
    [type, isCustomType, customType, severity, description, resolvedJobId, resolvedVehicleId]
  );

  const validatePayload = useCallback((): boolean => {
    const result = CreateIncidentSchema.safeParse(buildPayload());
    if (result.success) {
      setFieldErrors({});
      return true;
    }

    const errors = mapIssuesToFieldErrors(result.error.issues);
    setFieldErrors(errors);
    toastError(Object.values(errors)[0] || 'Periksa kembali isian formulir insiden.');
    return false;
  }, [buildPayload, toastError]);

  const handleMediaSelected = (files: FileList | null) => {
    if (!files?.length) return;
    const next = [...mediaFiles];
    for (const file of Array.from(files)) {
      const isImage = file.type.startsWith('image/');
      const maximum = isImage ? INCIDENT_IMAGE_MAX_BYTES : INCIDENT_VIDEO_MAX_BYTES;
      if (!INCIDENT_MEDIA_TYPES.has(file.type)) {
        toastError(`${file.name}: format tidak didukung. Pilih JPEG, PNG, WebP, MP4, atau WebM.`);
        continue;
      }
      if (!file.size || file.size > maximum) {
        toastError(`${file.name}: ukuran maksimal ${isImage ? '10 MB' : '50 MB'}.`);
        continue;
      }
      if (next.length >= INCIDENT_ATTACHMENT_MAX_COUNT) {
        toastError(`Maksimal ${INCIDENT_ATTACHMENT_MAX_COUNT} foto atau video per laporan.`);
        break;
      }
      if (next.reduce((total, item) => total + item.size, file.size) > 100 * 1024 * 1024) {
        toastError('Total ukuran lampiran maksimal 100 MB per laporan.');
        break;
      }
      next.push(file);
    }
    setMediaFiles(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!validatePayload()) return;

    setIsSubmitting(true);
    try {
      const attachmentUploadIds: string[] = [];
      for (let index = 0; index < mediaFiles.length; index += 1) {
        const file = mediaFiles[index];
        let uploadId = verifiedUploadsRef.current.get(file);
        if (!uploadId) {
          setUploadProgress(`Mengunggah lampiran ${index + 1} dari ${mediaFiles.length}…`);
          const checksumSha256 = await sha256Hex(await file.arrayBuffer());
          const intentResponse = await apiFetch('/incidents/uploads', {
            method: 'POST',
            body: JSON.stringify({
              jobId: resolvedJobId,
              vehicleId: resolvedJobId ? null : resolvedVehicleId,
              mimeType: file.type,
              sizeBytes: file.size,
              checksumSha256,
            }),
          });
          const intent = intentResponse?.data || intentResponse;
          uploadId = intent.uploadId;
          await apiUpload(intent.uploadUrl, file, file.type);
          await apiFetch(`/incidents/uploads/${uploadId}/confirm`, { method: 'POST' });
          verifiedUploadsRef.current.set(file, uploadId);
        }
        attachmentUploadIds.push(uploadId);
      }
      if (mediaFiles.length) setUploadProgress('Menyimpan laporan insiden…');
      const res = await apiFetch('/incidents', {
        method: 'POST',
        body: JSON.stringify({ ...buildPayload(), attachmentUploadIds }),
      });

      setSubmitted(res);
      setMediaFiles([]);
      toastSuccess('Laporan insiden berhasil dikirim ke Dispatcher & Operator.');
    } catch (err: any) {
      // Validasi server (Zod di API) tetap dipetakan ke field yang sama agar
      // pengguna melihat pesan konsisten meskipun validasi FE dilewati.
      const issues = err instanceof ApiError ? (err.details?.issues as ValidationIssueLike[]) : null;
      if (Array.isArray(issues) && issues.length > 0) {
        const errors = mapIssuesToFieldErrors(issues);
        setFieldErrors(errors);
        toastError(Object.values(errors)[0] || 'Validasi server menolak laporan insiden.');
      } else {
        toastError(err?.message || 'Gagal mengirim laporan insiden.');
      }
    } finally {
      setUploadProgress('');
      setIsSubmitting(false);
    }
  };


  if (submitted) {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <Card className="border-emerald-800/60 bg-slate-900/85 backdrop-blur-md">
          <CardContent className="p-6 space-y-4 text-xs text-slate-200">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-100">Laporan insiden terkirim</h2>
                <p className="text-[11px] text-slate-400">
                  Dispatcher & operator menerima laporan ini pada antrean insiden organisasi.
                </p>
              </div>
            </div>

            <div className="bg-slate-800/60 border border-slate-800 rounded-xl p-3 space-y-1.5">
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">ID Insiden:</span>
                <span className="font-mono text-[11px] text-slate-200 break-all text-right">
                  {submitted.id || '-'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Tipe Kendala:</span>
                <span className="font-semibold text-slate-100 text-right">
                  {submitted.type_detail || submitted.type}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Tingkat Keparahan:</span>
                <span className="font-semibold text-slate-100">{severityLabel(submitted.severity)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Status:</span>
                <span className="font-semibold text-amber-300 uppercase">{submitted.status || 'open'}</span>
              </div>
              <p className="text-slate-300 pt-1.5 border-t border-slate-700/60 leading-relaxed">
                {submitted.description}
              </p>
              {submitted.attachments?.length > 0 && <div className="border-t border-slate-700/60 pt-2">
                <p className="mb-2 font-semibold text-slate-200">Lampiran laporan</p>
                <div className="space-y-1">{submitted.attachments.map((attachment: any, index: number) => <a key={attachment.id} href={`/api/v1/incidents/attachments/${attachment.id}/content`} className="flex min-h-11 items-center justify-between gap-3 rounded-lg bg-slate-900/60 px-3 text-xs text-sky-300 hover:bg-slate-900">
                  <span>{attachment.mimeType?.startsWith('video/') ? 'Video' : 'Foto'} {index + 1}</span><span className="text-slate-400">{(Number(attachment.sizeBytes || 0) / (1024 * 1024)).toFixed(1)} MB · Unduh</span>
                </a>)}</div>
              </div>}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <Button
                asChild
                className="flex-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs h-10"
              >
                <Link href={backHref}>Kembali ke Daftar Tugas</Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="flex-1 border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs h-10"
              >
                <Link href="/trip">Buka Pelacakan Trip</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }


  const typeLabel = isCustomType
    ? customType.trim() || 'Lainnya'
    : INCIDENT_TYPE_OPTIONS.find((option) => option.value === type)?.label || type;

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <Link
        href={backHref}
        className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-amber-300 transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Kembali ke Daftar Tugas
      </Link>

      <div className="border-b border-slate-800 pb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-100">
              Laporkan Insiden &amp; Kendala
            </h1>
            <p className="text-xs text-slate-400 mt-1 max-w-2xl">
              Informasikan masalah lapangan ke tim dispatcher. Laporan langsung tercatat sebagai
              insiden dan masuk antrean penanganan operator.
            </p>
          </div>
        </div>
        <Badge variant="destructive">Form Lapangan</Badge>
      </div>

      {targetError && (
        <div className="p-4 bg-rose-950/40 border border-rose-800/60 rounded-2xl text-xs text-rose-200 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-rose-300">Laporan belum bisa dikirim</p>
            <p className="leading-relaxed">{targetError}</p>
            <Link
              href={backHref}
              className="inline-flex items-center gap-1 font-semibold text-rose-300 underline underline-offset-2"
            >
              Pilih tugas dari daftar tugas
            </Link>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <Card className="lg:col-span-2 border-slate-800 bg-slate-900/85 backdrop-blur-md">
          <CardHeader className="border-b border-slate-800 pb-3">
            <CardTitle className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-amber-400" /> Formulir Laporan Insiden
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={handleSubmit} noValidate className="space-y-5 text-xs">
              <div>
                <label htmlFor="incident-type" className="block text-slate-300 mb-1.5 font-medium">
                  Tipe Kendala Operasional <span className="text-rose-400">*</span>
                </label>
                <select
                  id="incident-type"
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  aria-invalid={!!fieldErrors.type}
                  aria-describedby={fieldErrors.type ? 'incident-type-error' : undefined}
                  className={`w-full bg-slate-800 border rounded-lg px-3 py-2.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400 ${
                    fieldErrors.type ? 'border-rose-500' : 'border-slate-700'
                  }`}
                >
                  {INCIDENT_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-500 mt-1">
                  Pilih dari daftar, atau pilih <span className="text-slate-300">Lainnya</span> untuk
                  mengetik tipe kendala sendiri.
                </p>
                {fieldErrors.type && (
                  <p id="incident-type-error" className="text-[11px] text-rose-400 mt-1">
                    {fieldErrors.type}
                  </p>
                )}

                {isCustomType && (
                  <div className="mt-3 space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                    <label
                      htmlFor="incident-type-detail"
                      className="block text-amber-200 font-medium"
                    >
                      Tulis Tipe Kendala Manual <span className="text-rose-400">*</span>
                    </label>
                    <Input
                      id="incident-type-detail"
                      value={customType}
                      maxLength={INCIDENT_TYPE_DETAIL_MAX_LENGTH}
                      onChange={(e) => setCustomType(e.target.value)}
                      placeholder="Contoh: Ban dalam pecah, as roda patah, pintu bak macet..."
                      aria-invalid={!!fieldErrors.typeDetail}
                      aria-describedby={
                        fieldErrors.typeDetail ? 'incident-type-detail-error' : undefined
                      }
                      className={`bg-slate-800 text-slate-100 h-10 ${
                        fieldErrors.typeDetail ? 'border-rose-500' : 'border-slate-700'
                      }`}
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-400">
                        {INCIDENT_TYPE_DETAIL_MIN_LENGTH}-{INCIDENT_TYPE_DETAIL_MAX_LENGTH} karakter,
                        tersimpan sebagai label tipe kendala.
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {customType.trim().length}/{INCIDENT_TYPE_DETAIL_MAX_LENGTH}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {CUSTOM_TYPE_SUGGESTIONS.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => setCustomType(suggestion)}
                          className="px-2 py-1 rounded-md border border-slate-700 bg-slate-800/80 text-[10px] text-slate-300 hover:border-amber-400/60 hover:text-amber-200 transition-colors"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                    {fieldErrors.typeDetail && (
                      <p id="incident-type-detail-error" className="text-[11px] text-rose-400">
                        {fieldErrors.typeDetail}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div>
                <span className="block text-slate-300 mb-1.5 font-medium">
                  Tingkat Keparahan (Severity) <span className="text-rose-400">*</span>
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {SEVERITY_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setSeverity(option.value)}
                      aria-pressed={severity === option.value}
                      className={`p-2.5 rounded-lg border text-center font-bold text-[11px] transition-all ${
                        severity === option.value
                          ? option.activeClass
                          : 'bg-slate-800/60 ' + option.idleClass
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                {fieldErrors.severity && (
                  <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.severity}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="incident-description"
                  className="block text-slate-300 mb-1.5 font-medium"
                >
                  Deskripsi Detail Kendala / Kejadian <span className="text-rose-400">*</span>
                </label>
                <textarea
                  id="incident-description"
                  rows={5}
                  maxLength={INCIDENT_DESCRIPTION_MAX_LENGTH}
                  placeholder="Contoh: Ban belakang kiri pecah di KM 42 tol arah timur, sedang menunggu bantuan tambal ban..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  aria-invalid={!!fieldErrors.description}
                  aria-describedby={
                    fieldErrors.description ? 'incident-description-error' : undefined
                  }
                  className={`w-full bg-slate-800 border rounded-lg p-3 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400 ${
                    fieldErrors.description ? 'border-rose-500' : 'border-slate-700'
                  }`}
                />
                <div className="flex items-center justify-between gap-2 mt-1">
                  <span className="text-[10px] text-slate-500">
                    Minimal {INCIDENT_DESCRIPTION_MIN_LENGTH} karakter agar dispatcher paham
                    situasinya.
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">
                    {description.trim().length}/{INCIDENT_DESCRIPTION_MAX_LENGTH}
                  </span>
                </div>
                {fieldErrors.description && (
                  <p id="incident-description-error" className="text-[11px] text-rose-400 mt-1">
                    {fieldErrors.description}
                  </p>
                )}
              </div>

              <section className="rounded-xl border border-slate-700 bg-slate-800/50 p-4" aria-labelledby="incident-media-heading">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 id="incident-media-heading" className="font-semibold text-slate-200">Foto atau video pendukung <span className="font-normal text-slate-400">(opsional)</span></h2>
                    <p className="mt-1 text-[11px] text-slate-400">JPEG, PNG, WebP maks. 10 MB; MP4/WebM maks. 50 MB. Maks. 5 file dan 100 MB total.</p>
                  </div>
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-600 bg-slate-700 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-600">
                    <ImagePlus className="h-4 w-4 text-sky-300" /> Pilih media
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                      multiple
                      disabled={isSubmitting || mediaFiles.length >= INCIDENT_ATTACHMENT_MAX_COUNT}
                      onChange={(event) => { handleMediaSelected(event.target.files); event.currentTarget.value = ''; }}
                      className="sr-only"
                    />
                  </label>
                </div>
                {mediaFiles.length > 0 && <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {mediaFiles.map((file, index) => <div key={`${file.name}-${file.lastModified}-${index}`} className="overflow-hidden rounded-xl border border-slate-700 bg-slate-900">
                    {file.type.startsWith('image/') ? (
                      <img src={mediaPreviews[index]} alt={`Pratinjau lampiran ${index + 1}`} className="h-40 w-full bg-slate-950 object-contain" />
                    ) : (
                      <video src={mediaPreviews[index]} controls playsInline preload="metadata" className="h-40 w-full bg-slate-950 object-contain" aria-label={`Pratinjau video ${index + 1}`} />
                    )}
                    <div className="flex min-h-12 items-center gap-2 px-3 py-2">
                      {file.type.startsWith('video/') && <Video className="h-4 w-4 shrink-0 text-sky-300" />}
                      <span className="min-w-0 flex-1 truncate text-[11px] text-slate-200" title={file.name}>{file.name}</span>
                      <span className="shrink-0 text-[10px] text-slate-500">{(file.size / (1024 * 1024)).toFixed(1)} MB</span>
                      <button type="button" disabled={isSubmitting} onClick={() => setMediaFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))} aria-label={`Hapus ${file.name}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/10 hover:text-rose-300"><X className="h-4 w-4" /></button>
                    </div>
                  </div>)}
                </div>}
                {uploadProgress && <p role="status" className="mt-3 text-xs text-sky-300">{uploadProgress}</p>}
                <p className="mt-3 text-[10px] text-slate-500">Lampiran hanya dapat diakses anggota organisasi yang berwenang. Jangan unggah data pribadi yang tidak diperlukan.</p>
              </section>

              {(fieldErrors.jobId || fieldErrors.vehicleId) && (
                <p className="text-[11px] text-rose-400 bg-rose-950/30 border border-rose-900/60 rounded-lg px-3 py-2">
                  {fieldErrors.jobId || fieldErrors.vehicleId}
                </p>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-4 border-t border-slate-800">
                <Button
                  asChild
                  variant="outline"
                  className="border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
                >
                  <Link href={backHref}>Batal</Link>
                </Button>
                <Button
                  type="submit"
                  disabled={
                    isSubmitting || isLoadingTarget || (!resolvedJobId && !resolvedVehicleId)
                  }
                  className="bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-lg shadow-rose-600/20 h-10"
                >
                  {isSubmitting ? (
                    <span className="flex items-center gap-1.5">
                      <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      {uploadProgress || 'Mengirim...'}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5" /> Kirim Laporan Insiden
                    </span>
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card className="border-slate-800 bg-slate-900/85 backdrop-blur-md">
          <CardHeader className="border-b border-slate-800 pb-3">
            <CardTitle className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Truck className="w-4 h-4 text-amber-400" /> Ringkasan &amp; Panduan
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-5 space-y-4 text-xs">
            <div>
              <span className="text-[10px] uppercase tracking-wide text-slate-500">
                Laporan terkait
              </span>
              {isLoadingTarget ? (
                <p className="text-slate-400 mt-1.5">Memuat data tugas...</p>
              ) : targetJob ? (
                <div className="mt-1.5 space-y-1.5 bg-slate-800/60 p-3 rounded-xl border border-slate-800">
                  <span className="font-mono font-bold text-amber-400 text-sm block">
                    {targetJob.referenceNo}
                  </span>
                  <span className="font-semibold text-slate-100 block">{targetJob.title}</span>
                  <div className="flex justify-between text-slate-400">
                    <span>Armada:</span>
                    <span className="text-slate-200 font-mono">
                      {targetJob.assignment?.vehicleCode || '-'}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Status tugas:</span>
                    <span className="text-slate-200 capitalize">{targetJob.status}</span>
                  </div>
                </div>
              ) : targetVehicle ? (
                <div className="mt-1.5 bg-slate-800/60 p-3 rounded-xl border border-slate-800 space-y-1">
                  <span className="text-slate-200 font-semibold block">Kendaraan {targetVehicle.code}</span>
                  <p className="text-slate-400 leading-relaxed">
                    Laporan terhubung ke kendaraan yang sedang ditugaskan kepada Anda.
                  </p>
                </div>
              ) : (
                <p className="text-rose-300 mt-1.5">
                  Belum ada tugas atau kendaraan yang terhubung ke laporan ini.
                </p>
              )}
            </div>

            <div className="border-t border-slate-800 pt-3 space-y-2">
              <p className="font-semibold text-slate-300 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-amber-400" /> Catatan pelaporan
              </p>
              <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-400 leading-relaxed">
                <li>Laporan tersimpan permanen beserta waktu dan identitas pelapor untuk audit.</li>
                <li>
                  Severity <span className="font-semibold text-rose-300">Kritis</span> sebaiknya
                  diikuti panggilan telepon ke kantor dispatcher.
                </li>
                <li>Pelacakan GPS tidak berhenti hanya karena laporan ini dibuat.</li>
              </ul>
            </div>

            <div className="border-t border-slate-800 pt-3 text-[11px] text-slate-400">
              <span className="text-slate-500 block text-[10px] uppercase tracking-wide">
                Ringkasan isian
              </span>
              <p className="mt-1 text-slate-300 font-semibold break-words">{typeLabel}</p>
              <p className="text-slate-400">Severity: {severityLabel(severity)}</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function DriverReportIncidentPage() {
  return (
    <Suspense
      fallback={
        <IncidentFormSkeleton />
      }
    >
      <ReportIncidentHydrationGate />
    </Suspense>
  );
}

function IncidentFormSkeleton() {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-5xl space-y-5 p-4 text-xs text-slate-500">
      <span className="sr-only">Memuat formulir laporan insiden...</span>
      <div className="h-4 w-36 animate-pulse rounded bg-slate-800" />
      <div className="h-16 animate-pulse rounded-xl bg-slate-900" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="h-[28rem] animate-pulse rounded-xl bg-slate-900 lg:col-span-2" />
        <div className="h-72 animate-pulse rounded-xl bg-slate-900" />
      </div>
    </div>
  );
}

function ReportIncidentHydrationGate() {
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    setIsHydrated(true);
  }, []);

  // Query params and async target loading are browser state. Keep server HTML
  // and the first browser render identical, then mount the interactive form.
  if (!isHydrated) return <IncidentFormSkeleton />;
  return <ReportIncidentPageContent />;
}

