import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import 'maplibre-gl/dist/maplibre-gl.css';
import './globals.css';
import { NotificationProvider } from '@/components/ui/notification';
import { ConfirmDialogProvider } from '@/components/ui/confirm-dialog';
import { PwaRegister } from '@/components/pwa-register';

export const metadata: Metadata = {
  title: 'FleetOps — Pelacakan Armada & Operasi',
  description: 'Sistem Operasi Armada Logistik, Dashboard Operator dan PWA Pengemudi',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // The per-request CSP nonce in middleware must be present when Next renders scripts.
  await headers();

  return (
    <html lang="id" className="dark" suppressHydrationWarning>
      <head>
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="theme-color" content="#0b1120" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
      </head>
      <body className="min-h-screen bg-[#0b1120] text-slate-100 antialiased selection:bg-amber-500 selection:text-slate-900">
        <NotificationProvider>
          <ConfirmDialogProvider>
          <PwaRegister />
          {children}
          </ConfirmDialogProvider>
        </NotificationProvider>
      </body>
    </html>
  );
}
