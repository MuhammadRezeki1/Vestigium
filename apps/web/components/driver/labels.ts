export function jobStatusLabel(status?: string | null): string {
  switch (status) {
    case 'draft':
      return 'Draft';
    case 'scheduled':
      return 'Terjadwal';
    case 'in_progress':
      return 'Sedang Berjalan';
    case 'completed':
      return 'Selesai';
    case 'canceled':
      return 'Dibatalkan';
    default:
      return 'Tidak diketahui';
  }
}

export function assignmentStatusLabel(status?: string | null): string {
  switch (status) {
    case 'assigned':
      return 'Perlu Respons';
    case 'accepted':
      return 'Siap Berangkat';
    case 'in_progress':
      return 'Berlangsung';
    case 'completed':
      return 'Selesai';
    case 'rejected':
      return 'Ditolak';
    case 'canceled':
      return 'Dibatalkan';
    default:
      return 'Belum Ditugaskan';
  }
}

export function jobBadgeVariant(status?: string | null) {
  switch (status) {
    case 'completed':
      return 'success' as const;
    case 'in_progress':
      return 'default' as const;
    case 'scheduled':
      return 'warning' as const;
    case 'canceled':
      return 'destructive' as const;
    default:
      return 'secondary' as const;
  }
}

export function assignmentBadgeVariant(status?: string | null) {
  switch (status) {
    case 'in_progress':
      return 'default' as const;
    case 'accepted':
      return 'success' as const;
    case 'assigned':
      return 'warning' as const;
    case 'rejected':
    case 'canceled':
      return 'destructive' as const;
    default:
      return 'secondary' as const;
  }
}

export function stopProgressLabel(completedStops?: number | null, totalStops?: number | null): string {
  const total = Number(totalStops ?? 0);
  const completed = Number(completedStops ?? 0);

  if (!Number.isFinite(total) || total <= 0) {
    return 'Belum ada titik berhenti';
  }

  return `${completed} dari ${total} stop selesai`;
}

export function formatPlannedDate(value?: string | null): string {
  if (!value) return '-';
  const dateOnly = String(value).slice(0, 10);
  const parsed = new Date(`${dateOnly}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateOnly;
  return parsed.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function notifyDriverJobsChanged() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event('fleetops:driver-jobs-changed'));
}
