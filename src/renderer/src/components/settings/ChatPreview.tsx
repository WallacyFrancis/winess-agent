import React from 'react'

interface ChatPreviewProps {
  providerName: string
  showMessageTimestamps: boolean
  wrapCodeBlocks: boolean
  showProviderInResponses: boolean
}

export const ChatPreview: React.FC<ChatPreviewProps> = ({
  providerName,
  showMessageTimestamps,
  wrapCodeBlocks,
  showProviderInResponses
}) => {
  const showMeta = showProviderInResponses || showMessageTimestamps

  return (
    <div className="px-[14px] pt-[10px] pb-[12px]">
      <div className="text-[11px] font-medium text-[var(--faint)] mb-[6px]">Prévia</div>
      <div className="min-h-[124px] rounded-[8px] border border-[var(--line)] bg-[var(--bg)] overflow-hidden flex flex-col gap-[8px] px-[12px] py-[10px] min-w-0">
        <div className="self-end bg-[var(--bubble)] rounded-[8px_8px_2px_8px] px-[8px] py-[5px] text-[10.5px] text-[var(--text)] leading-[1.3]">
          Como listo os arquivos alterados?
        </div>

        <div className="min-w-0">
          {showMeta && (
            <div className="flex items-center gap-[7px] text-[10px] text-[var(--faint)] leading-none mb-[4px]">
              {showProviderInResponses && (
                <span className="text-[var(--muted)] font-medium">{providerName}</span>
              )}
              {showMessageTimestamps && <span>10:42</span>}
            </div>
          )}

          <div className="text-[10.5px] text-[var(--text)] leading-[1.4]">
            Use este comando no terminal do projeto:
          </div>

          <div
            className={`mt-[5px] rounded-[5px] bg-[var(--code)] border border-[var(--line)] px-[7px] py-[4px] font-mono text-[9.5px] leading-[1.5] text-[var(--muted)] max-w-full ${
              wrapCodeBlocks
                ? 'inline-block whitespace-pre-wrap break-words'
                : 'block whitespace-pre overflow-x-auto'
            }`}
          >
            <div>
              <span className="text-[var(--accent-text)]">git</span> status --short
            </div>
            <div>
              <span className="text-[var(--accent-text)]">git</span> diff --stat --summary --no-color
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
