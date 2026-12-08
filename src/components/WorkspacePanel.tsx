import { type DragEvent, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Focus,
  GripVertical,
} from 'lucide-react'
import { cn } from '~/lib/utils'

export interface WorkspacePanelProps {
  id: string
  title: string
  icon?: ReactNode
  badge?: string | number | null
  collapsed: boolean
  onToggleCollapse: (id: string) => void
  onFocusOnly?: (id: string) => void
  canMoveUp?: boolean
  canMoveDown?: boolean
  onMoveUp?: (id: string) => void
  onMoveDown?: (id: string) => void
  isDragOver?: boolean
  onDragStart?: (id: string, e: DragEvent<HTMLElement>) => void
  onDragOver?: (id: string, e: DragEvent<HTMLElement>) => void
  onDrop?: (id: string, e: DragEvent<HTMLElement>) => void
  onDragEnd?: () => void
  accentActive?: boolean
  children: ReactNode
}

export function WorkspacePanel({
  id,
  title,
  icon,
  badge,
  collapsed,
  onToggleCollapse,
  onFocusOnly,
  canMoveUp = false,
  canMoveDown = false,
  onMoveUp,
  onMoveDown,
  isDragOver = false,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  accentActive = false,
  children,
}: WorkspacePanelProps) {
  return (
    <section
      draggable={Boolean(onDragStart)}
      onDragStart={(e) => onDragStart?.(id, e)}
      onDragOver={(e) => onDragOver?.(id, e)}
      onDrop={(e) => onDrop?.(id, e)}
      onDragEnd={onDragEnd}
      className={cn(
        'rounded-xl border bg-zinc-900/50 transition-colors',
        isDragOver
          ? 'border-amber-400/80 ring-1 ring-amber-400/40'
          : accentActive
            ? 'border-amber-400/50'
            : 'border-zinc-800/80',
      )}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {onDragStart && (
            <span
              className="cursor-grab text-zinc-600 hover:text-zinc-400 active:cursor-grabbing"
              title="Drag to reorder"
              aria-hidden="true"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </span>
          )}

          <button
            type="button"
            aria-expanded={!collapsed}
            onClick={() => onToggleCollapse(id)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-400"
          >
            {collapsed ? (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            )}
            {icon && <span className="shrink-0 text-amber-400">{icon}</span>}
            <span className="truncate text-xs font-semibold tracking-wide text-zinc-200">
              {title}
            </span>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {badge !== undefined && badge !== null && badge !== '' && (
            <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-300">
              {badge}
            </span>
          )}

          {onFocusOnly && (
            <button
              type="button"
              onClick={() => onFocusOnly(id)}
              title="Focus this panel (collapse others)"
              aria-label={`Focus ${title}`}
              className="rounded p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-amber-300 focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-400"
            >
              <Focus className="h-3 w-3" />
            </button>
          )}

          {(onMoveUp || onMoveDown) && (
            <div className="flex items-center">
              <button
                type="button"
                disabled={!canMoveUp}
                onClick={() => onMoveUp?.(id)}
                title="Move up"
                aria-label={`Move ${title} up`}
                className="rounded p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-25 disabled:hover:bg-transparent"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={!canMoveDown}
                onClick={() => onMoveDown?.(id)}
                title="Move down"
                aria-label={`Move ${title} down`}
                className="rounded p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-25 disabled:hover:bg-transparent"
              >
                <ArrowDown className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="border-t border-zinc-800/70 p-3">{children}</div>
      )}
    </section>
  )
}
