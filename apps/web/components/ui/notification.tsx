'use client';

import React, { createContext, useContext, useState, useCallback } from 'react';
import { X, CheckCircle, XCircle, AlertTriangle, Info, Bell } from 'lucide-react';

export interface Notification {
  id: string;
  title?: string;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
  duration?: number;
  onClose?: () => void;
}

export interface NotificationContextType {
  addNotification: (notification: Omit<Notification, 'id'>) => string;
  removeNotification: (id: string) => void;
  clearNotifications: () => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

const notificationIcons = {
  success: CheckCircle,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

const notificationStyles = {
  success: {
    bg: 'bg-slate-900/95 border-emerald-500/40 text-slate-100',
    icon: 'text-emerald-400',
    title: 'text-emerald-400',
    bar: 'bg-emerald-500',
  },
  error: {
    bg: 'bg-slate-900/95 border-rose-500/40 text-slate-100',
    icon: 'text-rose-400',
    title: 'text-rose-400',
    bar: 'bg-rose-500',
  },
  warning: {
    bg: 'bg-slate-900/95 border-amber-500/40 text-slate-100',
    icon: 'text-amber-400',
    title: 'text-amber-400',
    bar: 'bg-amber-500',
  },
  info: {
    bg: 'bg-slate-900/95 border-sky-500/40 text-slate-100',
    icon: 'text-sky-400',
    title: 'text-sky-400',
    bar: 'bg-sky-500',
  },
};

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const addNotification = useCallback((notification: Omit<Notification, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const newNotification: Notification = {
      id,
      duration: notification.duration ?? 4500,
      ...notification,
    };

    setNotifications((prev) => [...prev, newNotification]);

    if (newNotification.duration && newNotification.duration > 0) {
      setTimeout(() => {
        setNotifications((prev) => prev.filter((n) => n.id !== id));
        newNotification.onClose?.();
      }, newNotification.duration);
    }

    return id;
  }, []);

  const removeNotification = useCallback((id: string) => {
    setNotifications((prev) => {
      const removed = prev.find((n) => n.id === id);
      removed?.onClose?.();
      return prev.filter((n) => n.id !== id);
    });
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  return (
    <NotificationContext.Provider value={{ addNotification, removeNotification, clearNotifications }}>
      {children}
      {/* Toast Notification Container */}
      <div className="fixed top-5 right-5 z-[9999] flex flex-col space-y-2.5 w-88 max-w-[calc(100vw-2.5rem)] pointer-events-none">
        {notifications.map((notification) => {
          const Icon = notificationIcons[notification.type] || Bell;
          const style = notificationStyles[notification.type] || notificationStyles.info;

          return (
            <div
              key={notification.id}
              className={`pointer-events-auto relative overflow-hidden rounded-xl border backdrop-blur-md p-4 shadow-2xl transition-all duration-300 ease-out transform translate-y-0 opacity-100 ${style.bg}`}
              role="alert"
            >
              <div className={`absolute top-0 left-0 bottom-0 w-1 ${style.bar}`} />
              <div className="flex items-start justify-between pl-1">
                <div className="flex items-start space-x-3">
                  <Icon className={`w-5 h-5 ${style.icon} flex-shrink-0 mt-0.5`} />
                  <div className="flex-1 pr-2">
                    {notification.title && (
                      <h4 className={`font-semibold text-xs uppercase tracking-wider mb-1 ${style.title}`}>
                        {notification.title}
                      </h4>
                    )}
                    <p className="text-xs text-slate-200 leading-relaxed font-normal">
                      {notification.message}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeNotification(notification.id)}
                  className="text-slate-400 hover:text-slate-200 p-1 -mr-1 rounded-md hover:bg-slate-800/60 transition-colors"
                  aria-label="Tutup notifikasi"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </NotificationContext.Provider>
  );
}

export function useNotification() {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotification must be used within a NotificationProvider');
  }
  return context;
}

export function useToast() {
  const context = useContext(NotificationContext);

  const toast = useCallback(
    (message: string, options?: Partial<Omit<Notification, 'id' | 'message'>>) => {
      if (context) {
        context.addNotification({
          title: options?.title,
          message,
          type: options?.type || 'info',
          duration: options?.duration || 4000,
        });
      } else {
        console.log(`[Toast ${options?.type || 'info'}]: ${message}`);
      }
    },
    [context]
  );

  const success = useCallback(
    (message: string, title?: string) => {
      toast(message, { type: 'success', title: title || 'Berhasil' });
    },
    [toast]
  );

  const error = useCallback(
    (message: string, title?: string) => {
      toast(message, { type: 'error', title: title || 'Terjadi Kesalahan' });
    },
    [toast]
  );

  const warning = useCallback(
    (message: string, title?: string) => {
      toast(message, { type: 'warning', title: title || 'Peringatan' });
    },
    [toast]
  );

  const info = useCallback(
    (message: string, title?: string) => {
      toast(message, { type: 'info', title: title || 'Informasi' });
    },
    [toast]
  );

  return { toast, success, error, warning, info };
}
