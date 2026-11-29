import {
  AlertTriangle,
  ClipboardList,
  History,
  Home,
  Navigation,
  UserCog,
  type LucideIcon,
} from 'lucide-react';

export interface DriverNavItem {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
  description: string;
}

export const DRIVER_NAV_ITEMS: DriverNavItem[] = [
  {
    key: 'home',
    label: 'Beranda',
    href: '/beranda',
    icon: Home,
    description: 'Ringkasan pekerjaan hari ini',
  },
  {
    key: 'jobs',
    label: 'Tugas Saya',
    href: '/my-jobs',
    icon: ClipboardList,
    description: 'Seluruh penugasan pengemudi',
  },
  {
    key: 'active-trip',
    label: 'Perjalanan Aktif',
    href: '/trip',
    icon: Navigation,
    description: 'Perjalanan dan GPS berjalan',
  },
  {
    key: 'history',
    label: 'Riwayat Perjalanan',
    href: '/riwayat',
    icon: History,
    description: 'Tugas dan trip yang telah berakhir',
  },
  {
    key: 'incident',
    label: 'Laporan Kendala',
    href: '/report-incident',
    icon: AlertTriangle,
    description: 'Laporkan kendala lapangan',
  },
  {
    key: 'my-incidents',
    label: 'Insiden Saya',
    href: '/my-incidents',
    icon: AlertTriangle,
    description: 'Lihat laporan dan penanganan insiden',
  },
  {
    key: 'profile',
    label: 'Profil & Pengaturan',
    href: '/profil',
    icon: UserCog,
    description: 'Akun dan informasi sesi',
  },
];

export function isDriverNavActive(pathname: string, href: string): boolean {
  if (href === '/my-jobs') {
    return pathname === href || pathname.startsWith('/my-jobs/');
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function driverSectionTitle(pathname: string): string {
  const match = [...DRIVER_NAV_ITEMS]
    .sort((a, b) => b.href.length - a.href.length)
    .find((item) => isDriverNavActive(pathname, item.href));

  return match?.label || 'Portal Pengemudi';
}
