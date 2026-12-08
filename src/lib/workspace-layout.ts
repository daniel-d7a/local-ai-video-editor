export type MainPanelId =
  | 'transcript'
  | 'sequence'
  | 'ai-review'
  | 'ai-director'

export type SidebarPanelId =
  | 'silence'
  | 'captions'
  | 'framing'
  | 'overlays'
  | 'audio'
  | 'cut-polish'
  | 'video2'
  | 'media-bin'
  | 'info'

export interface WorkspaceLayoutState {
  mainOrder: MainPanelId[]
  mainCollapsed: Record<MainPanelId, boolean>
  sidebarOrder: SidebarPanelId[]
  sidebarCollapsed: Record<SidebarPanelId, boolean>
}

export const LAYOUT_STORAGE_KEY = 'video-editor:workspace-layout:v1'

export const DEFAULT_MAIN_ORDER: MainPanelId[] = [
  'transcript',
  'sequence',
  'ai-review',
  'ai-director',
]

export const DEFAULT_SIDEBAR_ORDER: SidebarPanelId[] = [
  'silence',
  'captions',
  'framing',
  'overlays',
  'audio',
  'cut-polish',
  'video2',
  'media-bin',
  'info',
]

export function getDefaultWorkspaceLayout(): WorkspaceLayoutState {
  return {
    mainOrder: [...DEFAULT_MAIN_ORDER],
    mainCollapsed: {
      transcript: false,
      sequence: true,
      'ai-review': true,
      'ai-director': true,
    },
    sidebarOrder: [...DEFAULT_SIDEBAR_ORDER],
    sidebarCollapsed: {
      silence: false,
      captions: false,
      framing: true,
      overlays: true,
      audio: true,
      'cut-polish': true,
      video2: true,
      'media-bin': true,
      info: true,
    },
  }
}

function mergeOrder<T extends string>(
  saved: unknown,
  defaults: readonly T[],
): T[] {
  if (!Array.isArray(saved)) return [...defaults]
  const valid = saved.filter((id): id is T =>
    defaults.includes(id as T),
  )
  const missing = defaults.filter((id) => !valid.includes(id))
  return [...valid, ...missing]
}

export function loadWorkspaceLayout(): WorkspaceLayoutState {
  const defaults = getDefaultWorkspaceLayout()
  if (typeof window === 'undefined') return defaults
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<WorkspaceLayoutState>
    return {
      mainOrder: mergeOrder(parsed.mainOrder, DEFAULT_MAIN_ORDER),
      mainCollapsed: {
        ...defaults.mainCollapsed,
        ...(parsed.mainCollapsed ?? {}),
      },
      sidebarOrder: mergeOrder(parsed.sidebarOrder, DEFAULT_SIDEBAR_ORDER),
      sidebarCollapsed: {
        ...defaults.sidebarCollapsed,
        ...(parsed.sidebarCollapsed ?? {}),
      },
    }
  } catch {
    return defaults
  }
}

export function saveWorkspaceLayout(state: WorkspaceLayoutState): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore quota errors
  }
}

export function reorderList<T extends string>(
  list: T[],
  fromId: T,
  toId: T,
): T[] {
  const fromIdx = list.indexOf(fromId)
  const toIdx = list.indexOf(toId)
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return list
  const next = [...list]
  const [moved] = next.splice(fromIdx, 1)
  next.splice(toIdx, 0, moved)
  return next
}

export function moveItemByOffset<T extends string>(
  list: T[],
  id: T,
  delta: -1 | 1,
): T[] {
  const idx = list.indexOf(id)
  if (idx === -1) return list
  const nextIdx = idx + delta
  if (nextIdx < 0 || nextIdx >= list.length) return list
  return reorderList(list, id, list[nextIdx])
}
