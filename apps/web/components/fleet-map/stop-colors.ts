export const STOP_COLORS = {
  pickup: '#0284c7',
  dropoff: '#f59e0b',
  arrived: '#8b5cf6',
  completed: '#10b981',
  failed: '#ef4444',
} as const;

export function stopColor(type: 'pickup' | 'dropoff', status?: string | null) {
  if (status === 'arrived' || status === 'completed' || status === 'failed') return STOP_COLORS[status];
  return STOP_COLORS[type];
}
