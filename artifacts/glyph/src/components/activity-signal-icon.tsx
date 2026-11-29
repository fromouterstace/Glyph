import { Eye, MousePointerClick, Reply, Send } from 'lucide-react';
import type { Activity } from '@workspace/api-client-react';

const ICONS = { open: Eye, click: MousePointerClick, reply: Reply, sent: Send };
const TONES = {
  open: 'size-4 text-[hsl(var(--chart-2))]',
  click: 'size-4 text-primary',
  reply: 'size-4 text-accent-foreground',
  sent: 'size-4',
};
export const SIGNAL_LABEL = {
  open: 'Pixel load',
  click: 'Link request',
  reply: 'Reply',
  sent: 'Sent',
};

export function ActivitySignalIcon({
  type,
  compact = false,
}: {
  type: Activity['type'];
  compact?: boolean;
}) {
  const Icon = ICONS[type];
  return <Icon className={compact ? 'size-3.5' : TONES[type]} />;
}
