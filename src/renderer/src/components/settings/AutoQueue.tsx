import React, { useMemo } from 'react'
import {
  Announcements,
  closestCenter,
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical } from 'lucide-react'
import { ActiveAgentId, buildNormalizedPriorityOrder } from '../../../../shared/agents'
import { AgentId } from '../../types'
import {
  getProviderPillState,
  ProviderRowData,
  reorderAutoQueue
} from './modelsSettingsUtils'
import { ProviderStatusPill } from './ProviderRow'

interface SortableAutoQueueRowProps {
  provider: ProviderRowData
  index: number
  isTesting: boolean
}

const SortableAutoQueueRow: React.FC<SortableAutoQueueRowProps> = ({
  provider,
  index,
  isTesting
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: provider.id
  })

  const isActive = provider.available && provider.enabled
  const pill = getProviderPillState(provider.quotaStatus, provider.available, isTesting)

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`py-[10px] px-[14px] flex items-center justify-between gap-3 transition-colors ${
        isDragging
          ? 'bg-[var(--drag-card)] shadow-winess-drag z-10 relative rounded-[8px] border border-[var(--line-strong)]'
          : ''
      } ${!isActive ? 'opacity-55' : ''}`}
    >
      <div className="flex items-center gap-[10px] min-w-0 flex-1">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Reordenar ${provider.name} na fila AUTO`}
          className="p-1 -ml-1 rounded-[5px] text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] shrink-0"
        >
          <GripVertical className="w-[14px] h-[14px]" />
        </button>

        <span className="w-[18px] text-center font-mono text-[11.5px] text-[var(--faint)] tabular-nums shrink-0">
          {index + 1}
        </span>

        <span className="text-[13px] font-medium text-[var(--text)] truncate">
          {provider.name}
        </span>
      </div>

      {isActive ? (
        <ProviderStatusPill pill={pill} />
      ) : (
        <span className="text-[11.5px] text-[var(--faint)] shrink-0">inativo</span>
      )}
    </div>
  )
}

export interface AutoQueueProps {
  providers: readonly ProviderRowData[]
  agentPriority: readonly AgentId[]
  testingAgentIds: ReadonlySet<ActiveAgentId>
  onReorder: (nextPriority: ActiveAgentId[]) => void | Promise<void>
}

export const AutoQueue: React.FC<AutoQueueProps> = ({
  providers,
  agentPriority,
  testingAgentIds,
  onReorder
}) => {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const orderedIds = useMemo(
    () => buildNormalizedPriorityOrder(agentPriority),
    [agentPriority]
  )

  const providersById = useMemo(() => {
    const map = new Map<ActiveAgentId, ProviderRowData>()
    for (const p of providers) {
      map.set(p.id, p)
    }
    return map
  }, [providers])

  const orderedProviders = useMemo(
    () =>
      orderedIds
        .map((id) => providersById.get(id))
        .filter((p): p is ProviderRowData => Boolean(p)),
    [orderedIds, providersById]
  )

  const announcements = useMemo<Announcements>(
    () => ({
      onDragStart({ active }) {
        const name = providersById.get(active.id as ActiveAgentId)?.name || String(active.id)
        return `Pegou ${name}. Use as setas para reordenar na fila AUTO.`
      },
      onDragOver({ active, over }) {
        const activeName =
          providersById.get(active.id as ActiveAgentId)?.name || String(active.id)
        if (!over) {
          return `${activeName} não está sobre uma posição válida.`
        }
        const overName = providersById.get(over.id as ActiveAgentId)?.name || String(over.id)
        return `${activeName} movido para a posição de ${overName}.`
      },
      onDragEnd({ active, over }) {
        const activeName =
          providersById.get(active.id as ActiveAgentId)?.name || String(active.id)
        if (!over) {
          return `Reordenação de ${activeName} cancelada.`
        }
        const overName = providersById.get(over.id as ActiveAgentId)?.name || String(over.id)
        return `${activeName} solto na posição de ${overName}.`
      },
      onDragCancel({ active }) {
        const activeName =
          providersById.get(active.id as ActiveAgentId)?.name || String(active.id)
        return `Reordenação de ${activeName} cancelada.`
      }
    }),
    [providersById]
  )

  const handleDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const nextPriority = reorderAutoQueue(
      orderedIds,
      active.id as AgentId,
      over.id as AgentId
    )
    void onReorder(nextPriority)
  }

  return (
    <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
      <div className="px-[14px] py-[10px] border-b border-[var(--line)]">
        <h2 className="text-[13px] font-semibold text-[var(--text)] leading-snug">Fila AUTO</h2>
        <p className="text-[12px] text-[var(--muted)] mt-[2px] leading-snug">
          Ordem de tentativa no modo AUTO. Se um CLI falhar ou esgotar, o próximo assume.
        </p>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        accessibility={{ announcements }}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={orderedIds} strategy={verticalListSortingStrategy}>
          <div className="divide-y divide-[var(--line)]">
            {orderedProviders.map((provider, index) => (
              <SortableAutoQueueRow
                key={provider.id}
                provider={provider}
                index={index}
                isTesting={testingAgentIds.has(provider.id)}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </section>
  )
}
