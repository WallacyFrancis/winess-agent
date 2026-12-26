import React from 'react'
import { Project, SkillSavePayload, SkillSource, SkillTriggerMode } from '../../types'

export const SKILL_TRIGGER_OPTIONS: Array<{ value: SkillTriggerMode; label: string }> = [
  { value: 'auto', label: 'Automático pelo contexto' },
  { value: 'manual', label: 'Só quando chamada (/nome)' },
  { value: 'always', label: 'Sempre ativa' }
]

export interface SkillTemplatePreset {
  id: string
  emoji: string
  title: string
  description: string
  buildDraft: (ctx: { activeProject?: Project | null; projects: Project[] }) => Partial<SkillSavePayload>
}

export const SKILL_EMPTY_STATE_TEMPLATES: SkillTemplatePreset[] = [
  {
    id: 'pr_review',
    emoji: '🔍',
    title: 'Revisor de PR',
    description: 'Padroniza checklists de segurança, performance e legibilidade ao revisar pull requests.',
    buildDraft: () => ({
      name: 'Revisor de PR',
      emoji: '🔍',
      whenToUse: 'Ao revisar pull requests, diffs de código ou sugerir melhorias antes de um merge.',
      scopeProjectId: null,
      trigger: 'auto',
      appliesTo: 'all',
      enabled: true,
      agentIds: [],
      instructions: [
        '# Revisão de Pull Request',
        '',
        'Ao revisar alterações de código, siga esta ordem de prioridade:',
        '- **Corretude e bordas**: verifique regressões, tratamento de erros e estados nulos.',
        '- **Segurança**: valide entradas externas, permissões e ausência de segredos expostos.',
        '- **Clareza**: sugira simplificações objetivas sem reescrever o que já está bom.',
        '- **Formato da resposta**: agrupe por severidade (Bloqueante, Sugestão, Nit) citando arquivo e linha.'
      ].join('\n')
    })
  },
  {
    id: 'unit_tests',
    emoji: '🧪',
    title: 'Testes unitários',
    description: 'Define convenções, mocks e cobertura mínima ao criar ou atualizar testes automatizados.',
    buildDraft: () => ({
      name: 'Testes unitários',
      emoji: '🧪',
      whenToUse: 'Ao escrever, refatorar ou corrigir testes unitários e de integração.',
      scopeProjectId: null,
      trigger: 'auto',
      appliesTo: 'all',
      enabled: true,
      agentIds: [],
      instructions: [
        '# Convenções de Testes',
        '',
        '- Estruture cada teste no padrão **Arrange / Act / Assert**.',
        '- Prefira testar comportamento observável em vez de detalhes internos de implementação.',
        '- Cubra o caminho feliz, casos de borda e cenários de erro esperados.',
        '- Mantenha fixtures pequenas, determinísticas e independentes de rede ou relógio.'
      ].join('\n')
    })
  },
  {
    id: 'project_conventions',
    emoji: '📐',
    title: 'Padrões do projeto',
    description: 'Ensina arquitetura, estilo de código e comandos específicos de um projeto.',
    buildDraft: ({ activeProject, projects }) => {
      const targetProj = activeProject || projects[0] || null
      return {
        name: targetProj ? `Padrões · ${targetProj.name}` : 'Padrões do projeto',
        emoji: '📐',
        whenToUse: 'Ao criar novos módulos, componentes ou alterar arquivos neste projeto.',
        scopeProjectId: targetProj ? targetProj.id : null,
        trigger: 'auto',
        appliesTo: 'all',
        enabled: true,
        agentIds: [],
        instructions: [
          '# Padrões do Projeto',
          '',
          '- Siga a estrutura de pastas e convenções de nomenclatura já usadas no repositório.',
          '- Reutilize utilitários e componentes compartilhados antes de criar novos.',
          '- Rode o typecheck e os testes do projeto antes de concluir qualquer entrega.'
        ].join('\n')
      }
    }
  }
]

const PT_MONTHS_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez'
]

function isSameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

export function formatSkillRelativeDate(iso?: string, nowMs: number = Date.now()): string {
  if (!iso) return ''
  const date = new Date(iso)
  const timeMs = date.getTime()
  if (Number.isNaN(timeMs)) return ''

  const now = new Date(nowMs)
  const diffMs = nowMs - timeMs

  if (diffMs < 0) {
    return 'hoje'
  }

  if (isSameCalendarDay(date, now)) {
    const hours = Math.floor(diffMs / (60 * 60 * 1000))
    if (hours < 1) return 'hoje'
    return `há ${hours} h`
  }

  const yesterday = new Date(nowMs)
  yesterday.setDate(yesterday.getDate() - 1)
  if (isSameCalendarDay(date, yesterday)) {
    return 'ontem'
  }

  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000))
  if (days < 7) {
    return `há ${Math.max(2, days)} d`
  }
  if (days < 28) {
    const weeks = Math.max(1, Math.floor(days / 7))
    return `há ${weeks} sem`
  }

  const day = date.getDate()
  const mon = PT_MONTHS_SHORT[date.getMonth()]
  return `${day} ${mon}`
}

export function formatFileSize(bytes?: number): string {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
}

export function formatSkillSourceLabel(source?: SkillSource): string {
  if (!source || source.kind === 'manual') return 'Manual'
  if (source.kind === 'git') {
    const cleanRepo = (source.repoUrl || '')
      .replace(/^https?:\/\//i, '')
      .replace(/\.git$/i, '')
      .replace(/^github\.com\//i, '')
    if (cleanRepo && source.subpath) return `Git · ${cleanRepo}/${source.subpath}`
    if (cleanRepo) return `Git · ${cleanRepo}`
    return 'Importada do Git'
  }
  if (source.kind === 'url') {
    return source.url ? `URL · ${source.url}` : 'Importada via URL'
  }
  if (source.kind === 'folder') {
    return source.originalPath ? `Pasta · ${source.originalPath}` : 'Importada de pasta'
  }
  return 'Importada'
}

function renderInlineMarkdown(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let tokenIdx = 0

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }

    const raw = match[0]
    const key = `${keyPrefix}-tok-${tokenIdx++}`

    if (raw.startsWith('`') && raw.endsWith('`')) {
      nodes.push(
        React.createElement(
          'code',
          {
            key,
            className:
              'font-mono text-[11.5px] px-[5px] py-[1px] rounded-[4px] bg-[var(--code)] border border-[var(--line)] text-[var(--accent-text)]'
          },
          raw.slice(1, -1)
        )
      )
    } else if (
      (raw.startsWith('**') && raw.endsWith('**')) ||
      (raw.startsWith('__') && raw.endsWith('__'))
    ) {
      nodes.push(
        React.createElement(
          'strong',
          { key, className: 'font-semibold text-[var(--text)]' },
          renderInlineMarkdown(raw.slice(2, -2), `${key}-b`)
        )
      )
    } else if (
      (raw.startsWith('*') && raw.endsWith('*')) ||
      (raw.startsWith('_') && raw.endsWith('_'))
    ) {
      nodes.push(
        React.createElement(
          'em',
          { key, className: 'italic text-[var(--text)]' },
          renderInlineMarkdown(raw.slice(1, -1), `${key}-i`)
        )
      )
    } else {
      nodes.push(raw)
    }

    lastIndex = tokenRegex.lastIndex
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }

  return nodes
}

export function renderSkillMarkdown(markdown: string): React.ReactNode {
  const trimmed = (markdown || '').trim()
  if (!trimmed) {
    return React.createElement(
      'p',
      { className: 'text-[12.5px] text-[var(--faint)] italic' },
      'Nenhuma instrução definida ainda.'
    )
  }

  const lines = trimmed.replace(/\r\n/g, '\n').split('\n')
  const blocks: React.ReactNode[] = []
  let i = 0
  let blockIdx = 0

  while (i < lines.length) {
    const line = lines[i]

    if (!line.trim()) {
      i++
      continue
    }

    // Fenced code block
    const fenceMatch = line.match(/^```(.*)$/)
    if (fenceMatch) {
      const lang = fenceMatch[1].trim()
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length && lines[i].startsWith('```')) {
        i++
      }
      blocks.push(
        React.createElement(
          'div',
          {
            key: `blk-${blockIdx++}`,
            className:
              'rounded-[8px] bg-[var(--code)] border border-[var(--line)] overflow-hidden my-[8px]'
          },
          lang
            ? React.createElement(
                'div',
                {
                  className:
                    'px-[11px] py-[4px] border-b border-[var(--line)] text-[10.5px] font-mono text-[var(--faint)] uppercase tracking-wide'
                },
                lang
              )
            : null,
          React.createElement(
            'pre',
            {
              className:
                'px-[12px] py-[10px] overflow-x-auto font-mono text-[12px] leading-[1.55] text-[var(--text)]'
            },
            React.createElement('code', null, codeLines.join('\n'))
          )
        )
      )
      continue
    }

    // Headings
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/)
    if (headingMatch) {
      const level = headingMatch[1].length
      const content = headingMatch[2].trim()
      const key = `blk-${blockIdx++}`
      if (level === 1) {
        blocks.push(
          React.createElement(
            'h1',
            {
              key,
              className:
                'text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)] mt-[12px] first:mt-0 mb-[6px]'
            },
            renderInlineMarkdown(content, key)
          )
        )
      } else if (level === 2) {
        blocks.push(
          React.createElement(
            'h2',
            {
              key,
              className:
                'text-[14px] font-semibold tracking-[-0.01em] text-[var(--text)] mt-[12px] first:mt-0 mb-[5px]'
            },
            renderInlineMarkdown(content, key)
          )
        )
      } else {
        blocks.push(
          React.createElement(
            'h3',
            {
              key,
              className:
                'text-[13px] font-semibold text-[var(--text)] mt-[10px] first:mt-0 mb-[4px]'
            },
            renderInlineMarkdown(content, key)
          )
        )
      }
      i++
      continue
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      blocks.push(
        React.createElement('hr', {
          key: `blk-${blockIdx++}`,
          className: 'border-0 border-t border-[var(--line)] my-[10px]'
        })
      )
      i++
      continue
    }

    // Blockquote
    if (line.trimStart().startsWith('> ')) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i].trimStart().startsWith('> ')) {
        quoteLines.push(lines[i].trimStart().slice(2))
        i++
      }
      const key = `blk-${blockIdx++}`
      blocks.push(
        React.createElement(
          'blockquote',
          {
            key,
            className:
              'border-l-2 border-[var(--accent)] pl-[10px] py-[2px] my-[6px] text-[12.5px] text-[var(--muted)]'
          },
          renderInlineMarkdown(quoteLines.join(' '), key)
        )
      )
      continue
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: React.ReactNode[] = []
      const listKey = `blk-${blockIdx++}`
      let itemIdx = 0
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\s*[-*•]\s+/, '')
        const itemKey = `${listKey}-li-${itemIdx++}`
        items.push(
          React.createElement(
            'li',
            { key: itemKey, className: 'leading-[1.55]' },
            renderInlineMarkdown(itemText, itemKey)
          )
        )
        i++
      }
      blocks.push(
        React.createElement(
          'ul',
          {
            key: listKey,
            className: 'list-disc pl-[18px] space-y-[3px] my-[6px] text-[12.5px] text-[var(--text)]'
          },
          items
        )
      )
      continue
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: React.ReactNode[] = []
      const listKey = `blk-${blockIdx++}`
      let itemIdx = 0
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\s*\d+\.\s+/, '')
        const itemKey = `${listKey}-ol-${itemIdx++}`
        items.push(
          React.createElement(
            'li',
            { key: itemKey, className: 'leading-[1.55]' },
            renderInlineMarkdown(itemText, itemKey)
          )
        )
        i++
      }
      blocks.push(
        React.createElement(
          'ol',
          {
            key: listKey,
            className:
              'list-decimal pl-[18px] space-y-[3px] my-[6px] text-[12.5px] text-[var(--text)]'
          },
          items
        )
      )
      continue
    }

    // Paragraph
    const paraLines: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].startsWith('```') &&
      !/^#{1,3}\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !lines[i].trimStart().startsWith('> ') &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i])
      i++
    }
    const key = `blk-${blockIdx++}`
    blocks.push(
      React.createElement(
        'p',
        {
          key,
          className: 'text-[12.5px] text-[var(--text)] leading-[1.6] my-[6px] first:mt-0 last:mb-0'
        },
        renderInlineMarkdown(paraLines.join(' '), key)
      )
    )
  }

  return React.createElement('div', { className: 'flex flex-col' }, blocks)
}
