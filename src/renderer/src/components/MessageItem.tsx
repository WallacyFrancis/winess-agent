import React, { useState } from 'react'
import { Check, Copy, Loader2, Shuffle } from 'lucide-react'
import { ChatAttachment, ChatMessage } from '../types'
import {
  AttachmentCategoryIcon,
  formatAttachmentSize
} from './shared/AttachmentComposerBar'

interface MessageItemProps {
  message: ChatMessage
  onOpenAttachment?: (attachment: ChatAttachment) => void
  showMessageTimestamps?: boolean
  wrapCodeBlocks?: boolean
  showProviderInResponses?: boolean
}

function formatInlineText(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`)/g)
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="font-mono text-[12.5px] bg-[var(--raise)] px-[5px] py-[1px] rounded-[4px]"
        >
          {part.slice(1, -1)}
        </code>
      )
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>
  })
}

const CodeBlock: React.FC<{ code: string; lang?: string; wrapCodeBlocks?: boolean }> = ({
  code,
  lang,
  wrapCodeBlocks = true
}) => {
  const [copied, setCopied] = useState(false)

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // ignore
    }
  }

  return (
    <div className="bg-[var(--code)] rounded-[9px] px-[14px] py-[11px] text-[length:var(--code-font-size)] leading-[1.7] border border-[var(--line)] font-mono">
      {lang && (
        <div className="flex items-center justify-between text-[11px] text-[var(--faint)] mb-[6px] font-sans">
          <span>{lang}</span>
          <button
            type="button"
            onClick={handleCopy}
            title="Copiar código"
            aria-label="Copiar código"
            className="text-[var(--faint)] hover:text-[var(--text)] transition-colors"
          >
            {copied ? <Check className="w-3 h-3 text-[var(--green)]" /> : <Copy className="w-3 h-3" />}
          </button>
        </div>
      )}
      <div
        className={`${
          wrapCodeBlocks ? 'whitespace-pre-wrap break-words' : 'whitespace-pre overflow-x-auto'
        } text-[var(--muted)]`}
      >
        {code}
      </div>
    </div>
  )
}

function renderAssistantContent(content: string, wrapCodeBlocks = true): React.ReactNode {
  if (!content) return null

  // If the entire message is a shell command output like "$ pwd\n/path"
  if (content.startsWith('$ ')) {
    const lines = content.split('\n')
    const cmdLine = lines[0].slice(2)
    const rest = lines.slice(1).join('\n')
    return (
      <div
        className={`bg-[var(--code)] rounded-[9px] px-[14px] py-[11px] text-[length:var(--code-font-size)] leading-[1.7] border border-[var(--line)] font-mono ${
          wrapCodeBlocks ? '' : 'overflow-x-auto'
        }`}
      >
        <div className={wrapCodeBlocks ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}>
          <span className="text-[var(--faint)]">$</span> {cmdLine}
        </div>
        {rest && (
          <div
            className={`text-[var(--muted)] ${
              wrapCodeBlocks ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
            }`}
          >
            {rest}
          </div>
        )}
      </div>
    )
  }

  // Split by fenced code blocks ```lang ... ```
  const blocks = content.split(/(```[\s\S]*?```)/g)
  return blocks.map((block, index) => {
    if (block.startsWith('```') && block.endsWith('```')) {
      const inner = block.slice(3, -3)
      const firstNewline = inner.indexOf('\n')
      const lang = firstNewline !== -1 ? inner.slice(0, firstNewline).trim() : ''
      const code = firstNewline !== -1 ? inner.slice(firstNewline + 1) : inner
      return <CodeBlock key={index} code={code} lang={lang || undefined} wrapCodeBlocks={wrapCodeBlocks} />
    }

    const trimmed = block.trim()
    if (!trimmed) return null

    return (
      <p key={index} className="whitespace-pre-wrap break-words">
        {formatInlineText(trimmed)}
      </p>
    )
  })
}

export const MessageItem: React.FC<MessageItemProps> = ({
  message,
  onOpenAttachment,
  showMessageTimestamps = true,
  wrapCodeBlocks = true,
  showProviderInResponses = true
}) => {
  if (message.role === 'router') {
    return (
      <div className="my-1 flex items-center justify-center">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] bg-[var(--raise)] border border-[var(--line)] text-[var(--amber-text)] text-xs font-mono">
          <Shuffle className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
          <span>{message.content}</span>
        </div>
      </div>
    )
  }

  const timeStr = new Date(message.timestamp).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })

  if (message.role === 'user') {
    const attachments = message.attachments && message.attachments.length > 0 ? message.attachments : null
    const hasContent = message.content.trim().length > 0

    return (
      <div className="group self-end flex flex-col items-end max-w-[75%]">
        {attachments && (
          <div className={`flex flex-wrap justify-end gap-[6px] ${hasContent ? 'mb-[6px]' : ''}`}>
            {attachments.map((attachment, idx) => (
              <button
                key={`${attachment.libraryItemId}-${idx}`}
                type="button"
                onClick={() => onOpenAttachment?.(attachment)}
                title={
                  onOpenAttachment
                    ? `Abrir ${attachment.name} em Files`
                    : attachment.name
                }
                aria-label={`Abrir anexo ${attachment.name}`}
                className={`inline-flex items-center gap-[6px] max-w-[260px] h-[28px] px-[9px] rounded-[9px] bg-[var(--raise)] border border-[var(--line)] text-[12px] text-[var(--text)] transition-colors ${
                  onOpenAttachment
                    ? 'hover:border-[var(--accent)] hover:bg-[var(--hover)] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]'
                    : 'cursor-default'
                }`}
              >
                <AttachmentCategoryIcon
                  category={attachment.category}
                  className="w-[13px] h-[13px] text-[var(--muted)] shrink-0"
                />
                <span className="truncate min-w-0">{attachment.name}</span>
                <span className="text-[11px] text-[var(--faint)] font-mono shrink-0">
                  {formatAttachmentSize(attachment.size)}
                </span>
              </button>
            ))}
          </div>
        )}
        {hasContent && (
          <div className="bg-[var(--bubble)] text-[var(--text)] px-[14px] py-[9px] rounded-[16px_16px_4px_16px] text-[13.5px] leading-[1.5] whitespace-pre-wrap break-words">
            {message.content}
          </div>
        )}
        {showMessageTimestamps && (
          <span className="mt-1 text-[11px] text-[var(--faint)] select-none">{timeStr}</span>
        )}
      </div>
    )
  }

  const showAssistantHeader =
    showProviderInResponses || Boolean(message.isStreaming) || showMessageTimestamps

  return (
    <div
      className={`group flex flex-col gap-[10px] leading-[1.65] text-[14px] ${
        message.isError ? 'text-[var(--red-text)]' : 'text-[var(--text)]'
      }`}
    >
      {showAssistantHeader && (
        <div className="flex items-center gap-[8px] text-[12px] text-[var(--faint)]">
          {showProviderInResponses && (
            <>
              <span
                aria-hidden="true"
                className="w-[16px] h-[16px] rounded-[5px] bg-[var(--accent-soft)] grid place-items-center shrink-0 after:content-[''] after:w-[5px] after:h-[5px] after:rounded-full after:bg-[var(--accent)]"
              />
              <b className="text-[var(--muted)] font-medium">
                {message.agentName || 'Antigravity'}
              </b>
            </>
          )}

          {message.isStreaming && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-text)] font-normal">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>gerando…</span>
            </span>
          )}

          {showMessageTimestamps && (
            <span className="ml-auto text-[11px] text-[var(--faint)] select-none">{timeStr}</span>
          )}
        </div>
      )}

      <div className="flex flex-col gap-[10px]">
        {message.content
          ? renderAssistantContent(message.content, wrapCodeBlocks)
          : message.isStreaming
            ? (
              <span className="text-[var(--faint)] text-[13px]">
                Aguardando resposta do agente…
              </span>
            )
            : null}
      </div>
    </div>
  )
}
