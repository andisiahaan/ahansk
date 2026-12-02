'use client';

import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { Bell, X } from 'lucide-react';
import { format } from 'date-fns';
import api from '@/lib/api';
import type { NotificationItem } from '@ahansk/shared';

interface UnreadCountResponse {
  count: number;
}

interface NotifListResponse {
  items: NotificationItem[];
}

async function fetchUnreadCount(): Promise<number> {
  const res = await api.get<{ data?: UnreadCountResponse }>('/notifications/unread-count');
  return res.data?.data?.count ?? 0;
}

async function fetchRecent(): Promise<NotificationItem[]> {
  const res = await api.get<{ data?: NotifListResponse }>('/notifications?limit=5');
  return res.data?.data?.items ?? [];
}

interface NotificationBellProps {
  dashboardPath?: string;
}

export function NotificationBell({ dashboardPath = '' }: NotificationBellProps) {
  const t = useTranslations('notifications');
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const { data: count = 0 } = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: fetchUnreadCount,
    refetchInterval: 30_000,
  });

  const {
    data: recent = [],
    isLoading,
    isError,
    refetch: refetchRecent,
  } = useQuery({
    queryKey: ['notifications', 'recent'],
    queryFn: fetchRecent,
    refetchInterval: 30_000,
  });

  const markAllMutation = useMutation({
    mutationFn: () => api.patch('/notifications/read-all'),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markOneMutation = useMutation({
    mutationFn: (id: number) => api.patch(`/notifications/${id}/read`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) void refetchRecent();
      return next;
    });
  };

  const handleItemClick = (n: NotificationItem) => {
    if (!n.isRead) {
      markOneMutation.mutate(n.id);
    }
    setOpen(false);
  };

  const targetPath = dashboardPath ? `${dashboardPath}/notifications` : '/notifications';

  return (
    <div className="relative">
      <button
        id="notification-bell-btn"
        type="button"
        aria-label={t('title')}
        aria-expanded={open}
        onClick={handleToggle}
        className="relative p-2 rounded-full hover:bg-muted transition-colors cursor-pointer"
      >
        <Bell className="w-5 h-5 text-muted-foreground" />
        {count > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center text-[10px] font-bold bg-destructive text-destructive-foreground rounded-full">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
              onClick={() => setOpen(false)}
              aria-hidden="true"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t('title')}
              className="fixed inset-y-0 right-0 z-50 w-full sm:w-96 bg-card border-l border-border shadow-2xl flex flex-col animate-in slide-in-from-right duration-300"
            >
              <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-border shrink-0">
                <span className="text-lg font-semibold text-foreground">{t('title')}</span>
                <div className="flex items-center gap-4">
                  {count > 0 && (
                    <button
                      type="button"
                      onClick={() => markAllMutation.mutate()}
                      disabled={markAllMutation.isPending}
                      className="text-sm text-primary hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      {t('markAllRead')}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={t('close')}
                    onClick={() => setOpen(false)}
                    className="inline-flex items-center justify-center size-8 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <ul className="divide-y divide-border flex-1 overflow-y-auto min-h-0">
                {isLoading ? (
                  <li className="px-4 py-8 text-sm text-muted-foreground text-center">{t('loading')}</li>
                ) : isError ? (
                  <li className="px-4 py-8 text-sm text-destructive text-center">{t('loadError')}</li>
                ) : recent.length === 0 ? (
                  <li className="px-4 py-8 text-sm text-muted-foreground text-center">{t('noNotifications')}</li>
                ) : (
                  recent.map((n) => {
                    const href =
                      typeof n.data?.url === 'string' && n.data.url.length > 0
                        ? n.data.url
                        : targetPath;

                    return (
                      <li
                        key={n.id}
                        className={`px-4 sm:px-6 py-4 hover:bg-muted/50 transition-colors ${!n.isRead ? 'bg-primary/5' : ''}`}
                      >
                        <Link
                          href={href}
                          className="flex items-start gap-2.5"
                          onClick={() => handleItemClick(n)}
                        >
                          {!n.isRead && (
                            <span className="mt-1.5 size-2 rounded-full bg-primary shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-foreground">{n.title}</p>
                            <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{n.message}</p>
                            <p className="text-xs text-muted-foreground/70 mt-1.5">
                              {format(new Date(n.createdAt), 'dd MMM yyyy · HH:mm')}
                            </p>
                          </div>
                        </Link>
                      </li>
                    );
                  })
                )}
              </ul>

              <div className="px-4 sm:px-6 py-4 border-t border-border bg-muted/10 shrink-0">
                <Link
                  href={targetPath}
                  onClick={() => setOpen(false)}
                  className="text-sm text-primary hover:underline block text-center font-medium"
                >
                  {t('viewAll')}
                </Link>
              </div>
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}
