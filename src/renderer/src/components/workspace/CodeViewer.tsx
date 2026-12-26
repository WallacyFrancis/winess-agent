import React, { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ExternalLink,
  FileText
} from 'lucide-react'
import { EditorState, Extension } from '@codemirror/state'
import { EditorView, lineNumbers } from '@codemirror/view'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { ReadFileResult } from '../../types'

interface CodeViewerProps {
  fileData: ReadFileResult | null
  projectName?: string
  isLoading?: boolean
  error?: string | null
  onBack?: () => void
  showBackButton?: boolean
}

const minimalSyntaxHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--accent-text)' },
  { tag: [tags.name, tags.deleted, tags.character, tags.macroName], color: 'var(--muted)' },
  { tag: [tags.propertyName], color: 'var(--accent-text)' },
  { tag: [tags.variableName], color: 'var(--text)' },
  { tag: [tags.function(tags.variableName)], color: 'var(--accent-text)' },
  { tag: [tags.labelName], color: 'var(--accent-text)' },
  {
    tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)],
    color: 'var(--accent-text)'
  },
  { tag: [tags.definition(tags.name), tags.separator], color: 'var(--text)' },
  {
    tag: [
      tags.typeName,
      tags.className,
      tags.number,
      tags.changed,
      tags.annotation,
      tags.modifier,
      tags.self,
      tags.namespace
    ],
    color: 'var(--accent-text)'
  },
  {
    tag: [
      tags.operator,
      tags.operatorKeyword,
      tags.url,
      tags.escape,
      tags.regexp,
      tags.link,
      tags.special(tags.string)
    ],
    color: 'var(--accent-text)'
  },
  { tag: [tags.meta, tags.comment], color: 'var(--faint)', fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '600', color: 'var(--text)' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.link, color: 'var(--accent-text)', textDecoration: 'underline' },
  { tag: tags.heading, fontWeight: '600', color: 'var(--text)' },
  { tag: [tags.atom, tags.bool, tags.special(tags.variableName)], color: 'var(--accent-text)' },
  { tag: [tags.processingInstruction, tags.string, tags.inserted], color: 'var(--accent-text)' },
  { tag: tags.invalid, color: 'var(--invalid)' }
])

const editorMinimalTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent !important',
    color: 'var(--muted)',
    height: '100%',
    fontSize: 'var(--code-font-size)',
    lineHeight: '1.85',
    fontFamily: 'var(--code-font)'
  },
  '.cm-content': {
    caretColor: 'transparent',
    padding: '4px 0 0'
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    color: 'var(--faint)',
    opacity: '0.6',
    border: 'none',
    minWidth: '44px'
  },
  '.cm-lineNumbers .cm-gutterElement': {
    width: '44px',
    textAlign: 'right',
    padding: '0 16px 0 0'
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: 'var(--muted)'
  },
  '.cm-line': {
    padding: '0 12px 0 0'
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--accent-soft) !important'
  },
  '.cm-cursor': {
    display: 'none'
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily: 'inherit',
    lineHeight: '1.85'
  }
})

function getLanguageExtension(filename: string): Extension[] {
  const ext = filename.split('.').pop()?.toLowerCase() || ''
  switch (ext) {
    case 'ts':
      return [javascript({ typescript: true })]
    case 'tsx':
      return [javascript({ typescript: true, jsx: true })]
    case 'js':
    case 'mjs':
    case 'cjs':
      return [javascript()]
    case 'jsx':
      return [javascript({ jsx: true })]
    case 'json':
      return [json()]
    case 'css':
    case 'scss':
    case 'less':
      return [css()]
    case 'html':
    case 'htm':
      return [html()]
    case 'md':
    case 'markdown':
      return [markdown()]
    case 'py':
      return [python()]
    default:
      return []
  }
}

function getLanguageLabel(filename?: string): string {
  if (!filename) return 'Texto'
  const ext = filename.split('.').pop()?.toLowerCase() || ''
  switch (ext) {
    case 'md':
    case 'markdown':
      return 'Markdown'
    case 'ts':
    case 'tsx':
      return 'TypeScript'
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'JavaScript'
    case 'json':
      return 'JSON'
    case 'css':
    case 'scss':
    case 'less':
      return 'CSS'
    case 'html':
    case 'htm':
      return 'HTML'
    case 'py':
      return 'Python'
    default:
      return ext ? ext.toUpperCase() : 'Texto'
  }
}

export const CodeViewer: React.FC<CodeViewerProps> = ({
  fileData,
  projectName,
  isLoading = false,
  error = null,
  onBack,
  showBackButton = false
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const [copied, setCopied] = useState<boolean>(false)

  const handleCopyPath = async (): Promise<void> => {
    if (!fileData?.relativePath) return
    try {
      await navigator.clipboard.writeText(fileData.relativePath)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (err) {
      console.error('Failed to copy path:', err)
    }
  }

  const handleOpenEditor = async (): Promise<void> => {
    if (!fileData?.relativePath) return
    try {
      await window.winessAPI.fsOpenEditor(fileData.relativePath)
    } catch (err) {
      console.error('Failed to open editor:', err)
    }
  }

  useEffect(() => {
    if (!containerRef.current || !fileData || fileData.tooLarge || fileData.isBinary) {
      if (viewRef.current) {
        viewRef.current.destroy()
        viewRef.current = null
      }
      return
    }

    const content = fileData.content || ''
    const langExt = getLanguageExtension(fileData.relativePath)

    const extensions: Extension[] = [
      lineNumbers(),
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      editorMinimalTheme,
      syntaxHighlighting(minimalSyntaxHighlight, { fallback: true }),
      ...langExt
    ]

    const state = EditorState.create({
      doc: content,
      extensions
    })

    if (viewRef.current) {
      viewRef.current.setState(state)
    } else {
      viewRef.current = new EditorView({
        state,
        parent: containerRef.current
      })
    }

    return () => {
      if (viewRef.current) {
        viewRef.current.destroy()
        viewRef.current = null
      }
    }
  }, [fileData?.content, fileData?.relativePath, fileData?.tooLarge, fileData?.isBinary])

  const fileName = fileData?.relativePath
    ? fileData.relativePath.split(/[\\/]/).pop() || fileData.relativePath
    : ''

  const displayPath = fileData?.relativePath
    ? projectName
      ? `${projectName}/${fileData.relativePath}`
      : fileData.relativePath
    : ''

  const lineCount =
    fileData?.content !== undefined
      ? fileData.content.length === 0
        ? 0
        : fileData.content.split(/\r?\n/).length
      : 0

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden select-none bg-[var(--panel)]">
      {/* Header (.vhead) */}
      <div className="flex items-center gap-[8px] px-[16px] py-[10px] text-[12px] text-[var(--muted)] shrink-0">
        {showBackButton && onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Voltar para a árvore de arquivos"
            title="Voltar"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded text-xs text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="text-[11px] font-medium">Voltar</span>
          </button>
        )}

        {fileData ? (
          <>
            <span className="text-[var(--text)] truncate">{fileName}</span>
            <span
              className="font-mono text-[11.5px] text-[var(--faint)] truncate"
              title={displayPath}
            >
              {displayPath}
            </span>
          </>
        ) : (
          <span className="font-mono text-[11.5px] text-[var(--faint)]">Visualizador</span>
        )}

        <span className="flex-1" />

        {fileData && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleCopyPath}
              title="Copiar caminho"
              aria-label="Copiar caminho relativo"
              className="p-1 rounded text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              {copied ? (
                <Check className="w-[13px] h-[13px] text-[var(--green)]" />
              ) : (
                <svg
                  className="w-[13px] h-[13px] stroke-current fill-none stroke-[1.6]"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="8" y="8" width="12" height="12" rx="2" />
                  <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
                </svg>
              )}
            </button>

            <button
              type="button"
              onClick={handleOpenEditor}
              title="Abrir no editor"
              aria-label="Abrir no editor externo"
              className="p-1 rounded text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              <ExternalLink className="w-[13px] h-[13px]" />
            </button>
          </div>
        )}
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-hidden relative min-h-0">
        {isLoading ? (
          <div className="h-full flex items-center justify-center p-4">
            <div className="text-xs font-mono text-[var(--faint)] animate-pulse">
              Carregando arquivo...
            </div>
          </div>
        ) : error ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center">
            <AlertCircle className="w-7 h-7 text-[var(--red)] mb-2" />
            <p className="text-xs text-[var(--red-text)] font-medium">{error}</p>
          </div>
        ) : !fileData ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center select-none text-[var(--faint)]">
            <FileText className="w-8 h-8 stroke-[1.25] text-[var(--faint)] mb-2" />
            <p className="text-xs font-medium text-[var(--muted)]">Selecione um arquivo</p>
            <p className="text-[11px] text-[var(--faint)] mt-1">
              Navegue pela árvore de arquivos para visualizar seu código
            </p>
          </div>
        ) : fileData.tooLarge ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center select-none">
            <AlertCircle className="w-8 h-8 text-[var(--amber)] mb-2.5" />
            <h4 className="text-sm font-medium text-[var(--text)]">Arquivo muito grande</h4>
            <p className="text-xs text-[var(--muted)] mt-1 max-w-xs leading-relaxed">
              Este arquivo excede o limite de 1 MB para visualização no painel.
            </p>
            <button
              type="button"
              onClick={handleOpenEditor}
              className="mt-3 px-3 py-1.5 rounded-[7px] bg-[var(--raise)] hover:bg-[var(--sel)] text-xs text-[var(--text)] border border-[var(--line)] flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Abrir no editor</span>
            </button>
          </div>
        ) : fileData.isBinary ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center select-none">
            <AlertCircle className="w-8 h-8 text-[var(--accent-text)] mb-2.5" />
            <h4 className="text-sm font-medium text-[var(--text)]">Arquivo binário</h4>
            <p className="text-xs text-[var(--muted)] mt-1 max-w-xs leading-relaxed">
              Arquivos binários não são suportados para visualização de texto.
            </p>
            <button
              type="button"
              onClick={handleOpenEditor}
              className="mt-3 px-3 py-1.5 rounded-[7px] bg-[var(--raise)] hover:bg-[var(--sel)] text-xs text-[var(--text)] border border-[var(--line)] flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Abrir no editor</span>
            </button>
          </div>
        ) : (
          <div ref={containerRef} className="h-full w-full overflow-hidden text-left" />
        )}
      </div>

      {/* Footer (.rpfoot): "Markdown · UTF-8 · N linhas" */}
      <div className="px-[16px] py-[10px] text-[11px] text-[var(--faint)] border-t border-[var(--line)] flex items-center gap-[14px] shrink-0">
        <span>{getLanguageLabel(fileData?.relativePath)}</span>
        <span>UTF-8</span>
        <span className="flex-1" />
        <span>
          {fileData && !fileData.tooLarge && !fileData.isBinary
            ? `${lineCount} ${lineCount === 1 ? 'linha' : 'linhas'}`
            : '0 linhas'}
        </span>
      </div>
    </div>
  )
}
