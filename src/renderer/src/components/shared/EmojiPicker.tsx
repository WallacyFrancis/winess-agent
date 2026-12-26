import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

export interface EmojiEntry {
  emoji: string
  shortcode: string
  keywords: string[]
}

export interface EmojiCategory {
  id: string
  label: string
  icon: string
  items: EmojiEntry[]
}

const RECENT_STORAGE_KEY = 'winess:kanban-recent-emojis'
const DEFAULT_RECENTS = ['📊', '🧹', '📝', '🍷', '🎨', '🔒', '⏰', '📚', '📁', '🚀']

const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'people',
    label: 'Pessoas',
    icon: '😀',
    items: [
      { emoji: '😀', shortcode: ':grinning:', keywords: ['sorriso', 'feliz', 'smile', 'rosto'] },
      { emoji: '😃', shortcode: ':smiley:', keywords: ['sorriso', 'feliz', 'alegre'] },
      { emoji: '😄', shortcode: ':smile:', keywords: ['sorriso', 'feliz'] },
      { emoji: '😁', shortcode: ':grin:', keywords: ['sorriso', 'dentes'] },
      { emoji: '😆', shortcode: ':laughing:', keywords: ['risada', 'rir'] },
      { emoji: '🥹', shortcode: ':holding_back_tears:', keywords: ['emocionado', 'lagrimas'] },
      { emoji: '😅', shortcode: ':sweat_smile:', keywords: ['suor', 'alivio'] },
      { emoji: '😂', shortcode: ':joy:', keywords: ['chorando', 'rir'] },
      { emoji: '🤣', shortcode: ':rofl:', keywords: ['rolando', 'rir'] },
      { emoji: '🥲', shortcode: ':smiling_tear:', keywords: ['sorriso', 'lagrima'] },
      { emoji: '☺️', shortcode: ':relaxed:', keywords: ['calmo', 'timido'] },
      { emoji: '😊', shortcode: ':blush:', keywords: ['sorriso', 'meigo'] },
      { emoji: '😇', shortcode: ':innocent:', keywords: ['anjo', 'santo'] },
      { emoji: '🙂', shortcode: ':slightly_smiling:', keywords: ['sorriso', 'ok'] },
      { emoji: '🙃', shortcode: ':upside_down:', keywords: ['invertido', 'ironia'] },
      { emoji: '😉', shortcode: ':wink:', keywords: ['piscada', 'piscar'] },
      { emoji: '😌', shortcode: ':relieved:', keywords: ['aliviado', 'paz'] },
      { emoji: '😍', shortcode: ':heart_eyes:', keywords: ['amor', 'apaixonado'] },
      { emoji: '🥰', shortcode: ':smiling_hearts:', keywords: ['amor', 'carinho'] },
      { emoji: '😘', shortcode: ':kissing_heart:', keywords: ['beijo', 'coracao'] },
      { emoji: '😗', shortcode: ':kissing:', keywords: ['beijo'] },
      { emoji: '😙', shortcode: ':kissing_smiling:', keywords: ['beijo'] },
      { emoji: '😚', shortcode: ':kissing_closed:', keywords: ['beijo'] },
      { emoji: '😋', shortcode: ':yum:', keywords: ['delicia', 'comida'] },
      { emoji: '😛', shortcode: ':stuck_out_tongue:', keywords: ['lingua'] },
      { emoji: '😝', shortcode: ':stuck_out_tongue_closed:', keywords: ['lingua'] },
      { emoji: '😜', shortcode: ':stuck_out_tongue_wink:', keywords: ['lingua', 'piscada'] },
      { emoji: '🤪', shortcode: ':zany_face:', keywords: ['maluco', 'doido'] },
      { emoji: '🤨', shortcode: ':raised_eyebrow:', keywords: ['duvida', 'desconfiado'] },
      { emoji: '🧐', shortcode: ':monocle_face:', keywords: ['monoculo', 'analise', 'revisao'] },
      { emoji: '🤓', shortcode: ':nerd_face:', keywords: ['nerd', 'oculos', 'estudo'] },
      { emoji: '😎', shortcode: ':sunglasses:', keywords: ['oculos', 'cool', 'legal'] },
      { emoji: '🥸', shortcode: ':disguised_face:', keywords: ['disfarce'] },
      { emoji: '🤩', shortcode: ':star_struck:', keywords: ['estrelas', 'incrivel'] },
      { emoji: '🥳', shortcode: ':partying_face:', keywords: ['festa', 'celebrar'] },
      { emoji: '😏', shortcode: ':smirk:', keywords: ['sorriso', 'malicioso'] },
      { emoji: '😒', shortcode: ':unamused:', keywords: ['tedio', 'serio'] },
      { emoji: '😞', shortcode: ':disappointed:', keywords: ['triste', 'desapontado'] },
      { emoji: '😔', shortcode: ':pensive:', keywords: ['pensativo', 'triste'] },
      { emoji: '😟', shortcode: ':worried:', keywords: ['preocupado'] },
      { emoji: '😕', shortcode: ':confused:', keywords: ['confuso'] },
      { emoji: '👀', shortcode: ':eyes:', keywords: ['olhos', 'revisao', 'ver', 'review'] },
      { emoji: '🤖', shortcode: ':robot:', keywords: ['robo', 'agente', 'ia', 'bot'] }
    ]
  },
  {
    id: 'nature',
    label: 'Natureza',
    icon: '🐻',
    items: [
      { emoji: '🐛', shortcode: ':bug:', keywords: ['bug', 'erro', 'inseto', 'lagarta'] },
      { emoji: '🐻', shortcode: ':bear:', keywords: ['urso', 'animal'] },
      { emoji: '🦊', shortcode: ':fox:', keywords: ['raposa'] },
      { emoji: '🐱', shortcode: ':cat:', keywords: ['gato'] },
      { emoji: '🐶', shortcode: ':dog:', keywords: ['cachorro'] },
      { emoji: '🦁', shortcode: ':lion:', keywords: ['leao'] },
      { emoji: '🐸', shortcode: ':frog:', keywords: ['sapo'] },
      { emoji: '🐝', shortcode: ':bee:', keywords: ['abelha'] },
      { emoji: '🦋', shortcode: ':butterfly:', keywords: ['borboleta'] },
      { emoji: '🐢', shortcode: ':turtle:', keywords: ['tartaruga', 'lento'] },
      { emoji: '🐍', shortcode: ':snake:', keywords: ['cobra', 'python'] },
      { emoji: '🐙', shortcode: ':octopus:', keywords: ['polvo', 'github'] },
      { emoji: '🌱', shortcode: ':seedling:', keywords: ['planta', 'novo', 'inicio'] },
      { emoji: '🌲', shortcode: ':evergreen_tree:', keywords: ['arvore'] },
      { emoji: '🍀', shortcode: ':four_leaf_clover:', keywords: ['trevo', 'sorte'] },
      { emoji: '🔥', shortcode: ':fire:', keywords: ['fogo', 'urgente', 'quente', 'hot'] },
      { emoji: '⚡', shortcode: ':zap:', keywords: ['raio', 'rapido', 'andamento', 'execucao'] },
      { emoji: '🌈', shortcode: ':rainbow:', keywords: ['arco-iris', 'cores'] },
      { emoji: '☀️', shortcode: ':sunny:', keywords: ['sol', 'claro'] },
      { emoji: '🌙', shortcode: ':crescent_moon:', keywords: ['lua', 'escuro', 'noite'] }
    ]
  },
  {
    id: 'food',
    label: 'Comidas',
    icon: '🍔',
    items: [
      { emoji: '🍷', shortcode: ':wine_glass:', keywords: ['vinho', 'taca', 'winess'] },
      { emoji: '☕', shortcode: ':coffee:', keywords: ['cafe', 'bebida'] },
      { emoji: '🍵', shortcode: ':tea:', keywords: ['cha'] },
      { emoji: '🍔', shortcode: ':hamburger:', keywords: ['hamburguer', 'lanche'] },
      { emoji: '🍕', shortcode: ':pizza:', keywords: ['pizza'] },
      { emoji: '🌮', shortcode: ':taco:', keywords: ['taco'] },
      { emoji: '🍣', shortcode: ':sushi:', keywords: ['sushi'] },
      { emoji: '🍜', shortcode: ':ramen:', keywords: ['lamen', 'macarrao'] },
      { emoji: '🍩', shortcode: ':doughnut:', keywords: ['donut', 'doce'] },
      { emoji: '🍪', shortcode: ':cookie:', keywords: ['biscoito', 'cookie'] },
      { emoji: '🎂', shortcode: ':birthday:', keywords: ['bolo', 'festa'] },
      { emoji: '🍎', shortcode: ':apple:', keywords: ['maca', 'fruta'] },
      { emoji: '🍓', shortcode: ':strawberry:', keywords: ['morango'] },
      { emoji: '🥑', shortcode: ':avocado:', keywords: ['abacate'] },
      { emoji: '🍺', shortcode: ':beer:', keywords: ['cerveja'] },
      { emoji: '🥂', shortcode: ':clinking_glasses:', keywords: ['brinde', 'festa'] },
      { emoji: '🧊', shortcode: ':ice_cube:', keywords: ['gelo', 'congelado'] }
    ]
  },
  {
    id: 'activity',
    label: 'Atividades',
    icon: '⚽',
    items: [
      { emoji: '🎨', shortcode: ':art:', keywords: ['arte', 'design', 'paleta', 'ui', 'estilo'] },
      { emoji: '🎯', shortcode: ':dart:', keywords: ['alvo', 'meta', 'objetivo', 'foco'] },
      { emoji: '🎮', shortcode: ':video_game:', keywords: ['jogo', 'controle'] },
      { emoji: '🎲', shortcode: ':game_die:', keywords: ['dado', 'aleatorio', 'sorte'] },
      { emoji: '🧩', shortcode: ':jigsaw:', keywords: ['quebra-cabeca', 'plugin', 'peca'] },
      { emoji: '🏆', shortcode: ':trophy:', keywords: ['trofeu', 'vitoria', 'premio'] },
      { emoji: '🥇', shortcode: ':first_place:', keywords: ['medalha', 'ouro', 'primeiro'] },
      { emoji: '⚽', shortcode: ':soccer:', keywords: ['futebol', 'bola'] },
      { emoji: '🏀', shortcode: ':basketball:', keywords: ['basquete'] },
      { emoji: '🎸', shortcode: ':guitar:', keywords: ['guitarra', 'musica'] },
      { emoji: '🎬', shortcode: ':clapper:', keywords: ['filme', 'video', 'acao'] }
    ]
  },
  {
    id: 'travel',
    label: 'Viagens',
    icon: '🚗',
    items: [
      { emoji: '🚀', shortcode: ':rocket:', keywords: ['foguete', 'deploy', 'lancar', 'performance'] },
      { emoji: '🛸', shortcode: ':flying_saucer:', keywords: ['ovni', 'espaco'] },
      { emoji: '✈️', shortcode: ':airplane:', keywords: ['aviao', 'viagem'] },
      { emoji: '🚗', shortcode: ':car:', keywords: ['carro'] },
      { emoji: '🏎️', shortcode: ':racing_car:', keywords: ['corrida', 'veloz'] },
      { emoji: '🏠', shortcode: ':house:', keywords: ['casa', 'home', 'inicio'] },
      { emoji: '🏢', shortcode: ':office:', keywords: ['escritorio', 'empresa'] },
      { emoji: '🏗️', shortcode: ':building_construction:', keywords: ['construcao', 'obra', 'arquitetura'] },
      { emoji: '🗺️', shortcode: ':world_map:', keywords: ['mapa', 'roteiro', 'roadmap'] },
      { emoji: '🧭', shortcode: ':compass:', keywords: ['bussola', 'navegacao', 'direcao'] }
    ]
  },
  {
    id: 'objects',
    label: 'Objetos',
    icon: '💡',
    items: [
      { emoji: '📊', shortcode: ':bar_chart:', keywords: ['grafico', 'relatorio', 'metricas', 'dados'] },
      { emoji: '🧹', shortcode: ':broom:', keywords: ['vassoura', 'limpar', 'limpeza', 'deps'] },
      { emoji: '⏰', shortcode: ':alarm_clock:', keywords: ['relogio', 'alarme', 'rotina', 'horario'] },
      { emoji: '🖥️', shortcode: ':desktop_computer:', keywords: ['computador', 'monitor', 'terminal', 'tela'] },
      { emoji: '💻', shortcode: ':laptop:', keywords: ['notebook', 'codigo', 'dev'] },
      { emoji: '⌨️', shortcode: ':keyboard:', keywords: ['teclado', 'atalho', 'digitar'] },
      { emoji: '📚', shortcode: ':books:', keywords: ['livros', 'biblioteca', 'documentacao', 'docs'] },
      { emoji: '📝', shortcode: ':memo:', keywords: ['nota', 'texto', 'markdown', 'escrever'] },
      { emoji: '✏️', shortcode: ':pencil2:', keywords: ['lapis', 'editar', 'renomear'] },
      { emoji: '📋', shortcode: ':clipboard:', keywords: ['prancheta', 'lista', 'a fazer', 'todo', 'tarefa'] },
      { emoji: '📦', shortcode: ':package:', keywords: ['pacote', 'dependencia', 'build', 'entrega'] },
      { emoji: '🗄️', shortcode: ':file_cabinet:', keywords: ['arquivo', 'banco', 'dados', 'storage'] },
      { emoji: '📐', shortcode: ':triangular_ruler:', keywords: ['regua', 'medida', 'layout', 'tamanho'] },
      { emoji: '🧪', shortcode: ':test_tube:', keywords: ['teste', 'experimento', 'lab', 'qa'] },
      { emoji: '🔍', shortcode: ':mag:', keywords: ['busca', 'lupa', 'pesquisar'] },
      { emoji: '💡', shortcode: ':bulb:', keywords: ['ideia', 'lampada', 'dica'] },
      { emoji: '⚙️', shortcode: ':gear:', keywords: ['engrenagem', 'configuracao', 'setup', 'sistema'] },
      { emoji: '🛠️', shortcode: ':hammer_and_wrench:', keywords: ['ferramentas', 'manutencao', 'conserto'] },
      { emoji: '🔒', shortcode: ':lock:', keywords: ['cadeado', 'seguranca', 'auth'] },
      { emoji: '🔑', shortcode: ':key:', keywords: ['chave', 'token', 'acesso'] },
      { emoji: '📁', shortcode: ':file_folder:', keywords: ['pasta', 'diretorio', 'projeto'] },
      { emoji: '📌', shortcode: ':pushpin:', keywords: ['alfinete', 'fixar'] },
      { emoji: '🗑️', shortcode: ':wastebasket:', keywords: ['lixeira', 'excluir', 'limpar'] }
    ]
  },
  {
    id: 'symbols',
    label: 'Símbolos',
    icon: '🔣',
    items: [
      { emoji: '✅', shortcode: ':white_check_mark:', keywords: ['concluido', 'feito', 'ok', 'sucesso', 'check'] },
      { emoji: '☑️', shortcode: ':ballot_box_with_check:', keywords: ['check', 'marcado'] },
      { emoji: '❌', shortcode: ':x:', keywords: ['erro', 'cancelar', 'fechar'] },
      { emoji: '⚠️', shortcode: ':warning:', keywords: ['alerta', 'aviso', 'atencao'] },
      { emoji: '✨', shortcode: ':sparkles:', keywords: ['brilho', 'novo', 'magia', 'ia', 'skill'] },
      { emoji: '💬', shortcode: ':speech_balloon:', keywords: ['chat', 'mensagem', 'conversa'] },
      { emoji: '🔔', shortcode: ':bell:', keywords: ['sino', 'notificacao', 'lembrete'] },
      { emoji: '🔗', shortcode: ':link:', keywords: ['link', 'conexao', 'url'] },
      { emoji: '🔄', shortcode: ':arrows_counterclockwise:', keywords: ['sincronizar', 'atualizar', 'reload'] },
      { emoji: '💯', shortcode: ':100:', keywords: ['cem', 'perfeito', 'total'] }
    ]
  },
  {
    id: 'flags',
    label: 'Bandeiras',
    icon: '🏳️',
    items: [
      { emoji: '🏁', shortcode: ':checkered_flag:', keywords: ['chegada', 'final', 'release', 'meta'] },
      { emoji: '🚩', shortcode: ':triangular_flag_on_post:', keywords: ['bandeira', 'marco', 'alerta'] },
      { emoji: '🏳️', shortcode: ':white_flag:', keywords: ['bandeira', 'branca'] },
      { emoji: '🏴', shortcode: ':black_flag:', keywords: ['bandeira', 'preta'] },
      { emoji: '🇧🇷', shortcode: ':flag_br:', keywords: ['brasil', 'portugues', 'pt-br'] },
      { emoji: '🇺🇸', shortcode: ':flag_us:', keywords: ['eua', 'ingles'] }
    ]
  }
]

const ALL_EMOJI_ENTRIES: EmojiEntry[] = EMOJI_CATEGORIES.flatMap((c) => c.items)
const EMOJI_MAP = new Map<string, EmojiEntry>(ALL_EMOJI_ENTRIES.map((item) => [item.emoji, item]))

function getRecentEmojis(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.slice(0, 10)
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_RECENTS
}

function saveRecentEmoji(emoji: string): void {
  try {
    const current = getRecentEmojis()
    const next = [emoji, ...current.filter((e) => e !== emoji)].slice(0, 10)
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore
  }
}

export interface EmojiPickerProps {
  anchorRect: DOMRect | null
  onSelect: (emoji: string) => void
  onRemove: () => void
  onClose: () => void
}

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  anchorRect,
  onSelect,
  onRemove,
  onClose
}) => {
  const popoverRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [activeCategoryId, setActiveCategoryId] = useState<string>('people')
  const [hoveredEmoji, setHoveredEmoji] = useState<EmojiEntry>(() => ({
    emoji: '📊',
    shortcode: ':bar_chart:',
    keywords: []
  }))
  const [recents, setRecents] = useState<string[]>(getRecentEmojis)
  const [position, setPosition] = useState<{ top: number; left: number }>({
    top: anchorRect ? anchorRect.bottom + 6 : 120,
    left: anchorRect ? anchorRect.left : 200
  })

  useLayoutEffect(() => {
    if (!anchorRect) return
    const width = 352
    const height = 390
    let left = anchorRect.left
    let top = anchorRect.bottom + 6

    if (left + width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - width - 12)
    }
    if (top + height > window.innerHeight - 12) {
      top = Math.max(12, anchorRect.top - height - 6)
    }
    setPosition({ top, left })
  }, [anchorRect])

  useEffect(() => {
    searchInputRef.current?.focus()
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    const handleMouseDown = (e: MouseEvent): void => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('mousedown', handleMouseDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('mousedown', handleMouseDown)
    }
  }, [onClose])

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return null
    return ALL_EMOJI_ENTRIES.filter(
      (item) =>
        item.emoji.includes(q) ||
        item.shortcode.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.toLowerCase().includes(q))
    )
  }, [query])

  const activeCategory =
    EMOJI_CATEGORIES.find((c) => c.id === activeCategoryId) || EMOJI_CATEGORIES[0]

  const handlePick = (emoji: string): void => {
    saveRecentEmoji(emoji)
    setRecents(getRecentEmojis())
    onSelect(emoji)
    onClose()
  }

  const handleRandom = (): void => {
    const randomItem =
      ALL_EMOJI_ENTRIES[Math.floor(Math.random() * ALL_EMOJI_ENTRIES.length)] ||
      ALL_EMOJI_ENTRIES[0]
    handlePick(randomItem.emoji)
  }

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Seletor de emoji"
      style={{ top: position.top, left: position.left }}
      className="fixed z-50 w-[352px] p-0 bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-winess-menu select-none text-[var(--text)]"
    >
      {/* Tabs */}
      <div className="flex items-end gap-[16px] px-[12px] h-[38px] border-b border-[var(--line)] text-[12.5px]">
        <span className="pb-[9px] text-[var(--text)] border-b-[1.5px] border-[var(--accent)] -mb-[1px] font-medium">
          Emoji
        </span>
        <span className="pb-[9px] text-[var(--faint)] border-b-[1.5px] border-transparent -mb-[1px]">
          Ícones
        </span>
        <span className="pb-[9px] text-[var(--faint)] border-b-[1.5px] border-transparent -mb-[1px]">
          Enviar
        </span>
        <button
          type="button"
          onClick={() => {
            onRemove()
            onClose()
          }}
          className="ml-auto self-center text-[var(--muted)] hover:text-[var(--text)] text-[12px] transition-colors cursor-pointer"
        >
          Remover
        </button>
      </div>

      {/* Search + Random */}
      <div className="flex gap-[6px] pt-[10px] px-[10px] pb-[4px]">
        <div className="flex-1 flex items-center gap-[7px] h-[30px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[var(--faint)] text-[12.5px] focus-within:border-[var(--accent)]">
          <svg
            className="w-[13px] h-[13px] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="6" />
            <path d="M20 20l-4.5-4.5" />
          </svg>
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar…"
            aria-label="Filtrar emojis"
            className="w-full bg-transparent text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none text-[12.5px]"
          />
        </div>
        <button
          type="button"
          onClick={handleRandom}
          title="Emoji aleatório"
          aria-label="Emoji aleatório"
          className="w-[30px] h-[30px] rounded-[8px] border border-[var(--fieldline)] hover:bg-[var(--hover)] grid place-items-center text-[15px] cursor-pointer"
        >
          <i className="emo">🎲</i>
        </button>
      </div>

      {/* Emoji Grids */}
      <div className="max-h-[248px] overflow-y-auto">
        {filteredItems ? (
          <>
            <div className="text-[11px] text-[var(--faint)] pt-[8px] px-[12px] pb-[4px] font-medium">
              Resultados ({filteredItems.length})
            </div>
            {filteredItems.length === 0 ? (
              <div className="px-[12px] py-[16px] text-[12px] text-[var(--faint)] text-center">
                Nenhum emoji encontrado
              </div>
            ) : (
              <div className="grid grid-cols-10 px-[7px] text-[21px] text-center">
                {filteredItems.map((entry) => (
                  <button
                    key={entry.emoji}
                    type="button"
                    onClick={() => handlePick(entry.emoji)}
                    onMouseEnter={() => setHoveredEmoji(entry)}
                    className="h-[33px] leading-[33px] rounded-[6px] hover:bg-[var(--sel)] grid place-items-center cursor-pointer"
                  >
                    <i className="emo">{entry.emoji}</i>
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="text-[11px] text-[var(--faint)] pt-[8px] px-[12px] pb-[4px] font-medium">
              Recentes
            </div>
            <div className="grid grid-cols-10 px-[7px] text-[21px] text-center">
              {recents.map((emo) => {
                const entry = EMOJI_MAP.get(emo) || {
                  emoji: emo,
                  shortcode: `:emoji:`,
                  keywords: []
                }
                return (
                  <button
                    key={`rec-${emo}`}
                    type="button"
                    onClick={() => handlePick(emo)}
                    onMouseEnter={() => setHoveredEmoji(entry)}
                    className="h-[33px] leading-[33px] rounded-[6px] hover:bg-[var(--sel)] grid place-items-center cursor-pointer"
                  >
                    <i className="emo">{emo}</i>
                  </button>
                )
              })}
            </div>

            <div className="text-[11px] text-[var(--faint)] pt-[8px] px-[12px] pb-[4px] font-medium">
              {activeCategory.label}
            </div>
            <div className="grid grid-cols-10 px-[7px] text-[21px] text-center">
              {activeCategory.items.map((entry) => (
                <button
                  key={entry.emoji}
                  type="button"
                  onClick={() => handlePick(entry.emoji)}
                  onMouseEnter={() => setHoveredEmoji(entry)}
                  className="h-[33px] leading-[33px] rounded-[6px] hover:bg-[var(--sel)] grid place-items-center cursor-pointer"
                >
                  <i className="emo">{entry.emoji}</i>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Category Bar */}
      <div className="flex justify-between px-[12px] py-[6px] border-t border-[var(--line)] mt-[6px] text-[15px]">
        <button
          type="button"
          title="Recentes"
          onClick={() => setActiveCategoryId('people')}
          className="w-[28px] h-[26px] grid place-items-center rounded-[6px] grayscale opacity-55 hover:opacity-80 cursor-pointer"
        >
          <i className="emo">🕘</i>
        </button>
        {EMOJI_CATEGORIES.map((cat) => {
          const isOn = !filteredItems && activeCategoryId === cat.id
          return (
            <button
              key={cat.id}
              type="button"
              title={cat.label}
              aria-label={`Categoria ${cat.label}`}
              onClick={() => {
                setQuery('')
                setActiveCategoryId(cat.id)
              }}
              className={`w-[28px] h-[26px] grid place-items-center rounded-[6px] cursor-pointer transition-all ${
                isOn ? 'bg-[var(--sel)] opacity-100' : 'grayscale opacity-55 hover:opacity-80'
              }`}
            >
              <i className="emo">{cat.icon}</i>
            </button>
          )
        })}
      </div>

      {/* Footer Hint */}
      <div className="flex items-center gap-[8px] px-[12px] pt-[6px] pb-[9px] text-[11.5px] text-[var(--faint)] border-t border-[var(--line)]">
        <i className="emo text-[18px]">{hoveredEmoji.emoji}</i>
        <span className="truncate">{hoveredEmoji.shortcode}</span>
        <span className="flex-1" />
        <span>Pele</span>
        <i className="emo">✋</i>
      </div>
    </div>
  )
}
