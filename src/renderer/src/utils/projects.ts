import { Project } from '../types'

/**
 * Sorts projects: active project first, then by lastOpenedAt desc (fallback to createdAt).
 */
export function sortProjects(projects: Project[], activeProjectId?: string): Project[] {
  return [...projects].sort((a, b) => {
    if (a.id === activeProjectId) return -1
    if (b.id === activeProjectId) return 1
    const dateA = new Date(a.lastOpenedAt || a.createdAt || 0).getTime()
    const dateB = new Date(b.lastOpenedAt || b.createdAt || 0).getTime()
    return dateB - dateA
  })
}
