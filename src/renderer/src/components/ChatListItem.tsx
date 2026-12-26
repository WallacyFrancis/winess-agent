import React, { useEffect, useRef, useState } from 'react'
import { ChatSession } from '../types'

interface ChatListItemProps {
  session: ChatSession
  isActive: boolean
  compact?: boolean
  onSelect: () => void
  onRename: (sessionId: string, newTitle: string) => void
  onDelete: (sessionId: string) => void
}

export const ChatListItem: React.FC<ChatListItemProps> = ({
  session,
  isActive,
  compact = false,
  onSelect,
  onRename,
  onDelete
}) => {
  const [isEditing, setIsEditing] = useState(false)
  const [editTitle, setEditTitle] = useState(session.title)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setEditTitle(session.title)
  }, [session.title])

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [isEditing])

  const handleStartEdit = (e: React.MouseEvent): void => {
    e.stopPropagation()
    setEditTitle(session.title)
    setIsEditing(true)
  }

  const handleCancel = (): void => {
    setEditTitle(session.title)
    setIsEditing(false)
  }

  const handleSave = (): void => {
    const trimmed = editTitle.trim()
    if (trimmed && trimmed !== session.title) {
      onRename(session.id, trimmed.slice(0, 60))
    } else {
      setEditTitle(session.title)
    }
    setIsEditing(false)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    e.stopPropagation()
    if (e.key === 'Enter') {
      e.preventDefault()
      handleSave()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      handleCancel()
    }
  }

  return (
    <div
      onClick={onSelect}
      title={session.title}
      className={`group flex items-center gap-[9px] px-[10px] py-[5px] rounded-[7px] ${
        compact ? 'h-[calc(var(--row-h)-2px)]' : 'h-[var(--row-h)]'
      } text-[13.5px] whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
        isActive
          ? 'bg-[var(--sel)] text-[var(--text)]'
          : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
      }`}
    >
      <div className="flex items-center min-w-0 flex-1">
        {isEditing ? (
          <input
            ref={inputRef}
            type="text"
            value={editTitle}
            maxLength={60}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setEditTitle(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={handleSave}
            aria-label="Renomear chat"
            className="w-full text-[13px] bg-[var(--field)] border border-[var(--accent)] rounded px-1.5 py-0.5 text-[var(--text)] focus:outline-none min-w-0"
          />
        ) : (
          <span
            onDoubleClick={handleStartEdit}
            className="truncate select-none"
            title={session.title}
          >
            {session.title}
          </span>
        )}
      </div>

      <div className="ml-auto flex items-center gap-[2px] text-[var(--faint)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity shrink-0">
        <button
          type="button"
          onClick={handleStartEdit}
          title="Renomear chat"
          aria-label="Renomear chat"
          className="w-[22px] h-[22px] grid place-items-center rounded-[5px] text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
        >
          <svg
            className="w-[13.5px] h-[13.5px] stroke-current fill-none stroke-[1.6]"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15.5 4.5l4 4L8 20H4v-4z" />
          </svg>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onDelete(session.id)
          }}
          title="Excluir chat"
          aria-label="Excluir chat"
          className="w-[22px] h-[22px] grid place-items-center rounded-[5px] text-[var(--faint)] hover:text-[var(--red)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--red)]"
        >
          <svg
            className="w-[13.5px] h-[13.5px] stroke-current fill-none stroke-[1.6]"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </svg>
        </button>
      </div>
    </div>
  )
}
