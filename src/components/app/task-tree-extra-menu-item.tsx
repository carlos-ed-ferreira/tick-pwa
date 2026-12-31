import type { ReactNode } from 'react';

export type RenderExtraMenuItem = (args: {
  className: string;
  onDone: () => void;
}) => ReactNode;

export function TaskTreeExtraMenuItem({
  className,
  render,
  onDone,
}: {
  className: string;
  render?: RenderExtraMenuItem;
  onDone: () => void;
}) {
  return render ? render({ className, onDone }) : null;
}
