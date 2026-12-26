import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ExternalLink, Globe, RotateCw, X } from 'lucide-react'
import {
  BROWSER_PARTITION,
  isAllowedBrowserUrl,
  normalizeBrowserUrlInput
} from '../../../../shared/workspaceBrowser'
import type { WebviewElement } from '../../webview'

interface BrowserTabProps {
  activeProjectId?: string
  initialUrl?: string
  onPersistUrl: (url: string) => void
}

interface LoadErrorState {
  code: number
  description: string
  url: string
}

interface WebviewNavigateEvent extends Event {
  url: string
}

interface WebviewFailLoadEvent extends Event {
  errorCode: number
  errorDescription: string
  validatedURL: string
  isMainFrame: boolean
}

const QUICK_CHIPS = ['localhost:3000', 'localhost:5173']

function isAbortedLoadError(err: unknown): boolean {
  if (!err) return false
  const candidate = err as { code?: unknown; errno?: unknown; message?: unknown }
  if (candidate.errno === -3 || candidate.code === 'ERR_ABORTED') return true
  const message = typeof candidate.message === 'string' ? candidate.message : String(err)
  return message.includes('ERR_ABORTED') || message.includes('(-3)')
}

function loadWebviewUrl(webview: WebviewElement, url: string): void {
  try {
    void Promise.resolve(webview.loadURL(url)).catch((err: unknown) => {
      if (isAbortedLoadError(err)) return
    })
  } catch (err: unknown) {
    if (isAbortedLoadError(err)) return
  }
}

export const BrowserTab: React.FC<BrowserTabProps> = ({
  activeProjectId,
  initialUrl,
  onPersistUrl
}) => {
  const safeInitial = initialUrl && isAllowedBrowserUrl(initialUrl) ? initialUrl : ''

  const [inputValue, setInputValue] = useState<string>(safeInitial)
  const [initialSrc, setInitialSrc] = useState<string>(safeInitial)
  const [activeUrl, setActiveUrl] = useState<string>(safeInitial)
  const [urlError, setUrlError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<LoadErrorState | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [canGoBack, setCanGoBack] = useState<boolean>(false)
  const [canGoForward, setCanGoForward] = useState<boolean>(false)

  const webviewRef = useRef<WebviewElement | null>(null)
  const activeUrlRef = useRef<string>(safeInitial)
  activeUrlRef.current = activeUrl
  const onPersistUrlRef = useRef(onPersistUrl)
  onPersistUrlRef.current = onPersistUrl

  useEffect(() => {
    const nextSafe = initialUrl && isAllowedBrowserUrl(initialUrl) ? initialUrl : ''
    setInputValue(nextSafe)
    setInitialSrc(nextSafe)
    setActiveUrl(nextSafe)
    setUrlError(null)
    setLoadError(null)
    setIsLoading(false)
    setCanGoBack(false)
    setCanGoForward(false)
  }, [activeProjectId])

  const syncNavState = useCallback(() => {
    const wv = webviewRef.current
    if (!wv) return
    try {
      setCanGoBack(wv.canGoBack())
      setCanGoForward(wv.canGoForward())
    } catch {
      // Webview may not be attached yet
    }
  }, [])

  useEffect(() => {
    const wv = webviewRef.current
    if (!wv || !initialSrc) return

    const handleStartLoading = (): void => {
      setIsLoading(true)
      setLoadError(null)
    }

    const handleStopLoading = (): void => {
      setIsLoading(false)
      syncNavState()
    }

    const handleNavigate = (event: Event): void => {
      const navEvent = event as WebviewNavigateEvent
      if (!navEvent.url || navEvent.url === 'about:blank') return
      if (isAllowedBrowserUrl(navEvent.url)) {
        setInputValue(navEvent.url)
        setActiveUrl(navEvent.url)
        onPersistUrlRef.current(navEvent.url)
      }
      syncNavState()
    }

    const handleFailLoad = (event: Event): void => {
      const failEvent = event as WebviewFailLoadEvent
      if (failEvent.errorCode === -3) return // ERR_ABORTED
      if (failEvent.isMainFrame === false) return
      setIsLoading(false)
      setLoadError({
        code: failEvent.errorCode,
        description: failEvent.errorDescription || 'Não foi possível carregar a página.',
        url: failEvent.validatedURL || activeUrlRef.current
      })
      syncNavState()
    }

    wv.addEventListener('did-start-loading', handleStartLoading)
    wv.addEventListener('did-stop-loading', handleStopLoading)
    wv.addEventListener('did-navigate', handleNavigate)
    wv.addEventListener('did-navigate-in-page', handleNavigate)
    wv.addEventListener('did-fail-load', handleFailLoad)

    return () => {
      wv.removeEventListener('did-start-loading', handleStartLoading)
      wv.removeEventListener('did-stop-loading', handleStopLoading)
      wv.removeEventListener('did-navigate', handleNavigate)
      wv.removeEventListener('did-navigate-in-page', handleNavigate)
      wv.removeEventListener('did-fail-load', handleFailLoad)
    }
  }, [initialSrc, activeProjectId, syncNavState])

  const navigateToRaw = (raw: string): void => {
    const res = normalizeBrowserUrlInput(raw)
    if (!res.ok) {
      setUrlError(res.error)
      return
    }
    setUrlError(null)
    setLoadError(null)
    setInputValue(res.url)
    setActiveUrl(res.url)
    onPersistUrl(res.url)

    if (webviewRef.current && initialSrc) {
      loadWebviewUrl(webviewRef.current, res.url)
    } else {
      setInitialSrc(res.url)
    }
  }

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault()
    navigateToRaw(inputValue)
  }

  const handleOpenExternal = async (): Promise<void> => {
    if (!activeUrl || !isAllowedBrowserUrl(activeUrl)) return
    await window.winessAPI.browserOpenExternal(activeUrl)
  }

  const handleRetry = (): void => {
    const targetUrl = loadError?.url || activeUrl
    setLoadError(null)
    if (webviewRef.current && initialSrc && targetUrl && isAllowedBrowserUrl(targetUrl)) {
      loadWebviewUrl(webviewRef.current, targetUrl)
      return
    }
    if (inputValue) {
      navigateToRaw(inputValue)
    }
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[var(--bg)]">
      {/* Top Address Bar */}
      <div className="h-[40px] min-h-[40px] px-2.5 border-b border-[var(--line)] bg-[var(--panel)] flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => webviewRef.current?.goBack()}
          disabled={!canGoBack}
          aria-label="Voltar"
          title="Voltar"
          className="w-[26px] h-[26px] flex items-center justify-center rounded-[6px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => webviewRef.current?.goForward()}
          disabled={!canGoForward}
          aria-label="Avançar"
          title="Avançar"
          className="w-[26px] h-[26px] flex items-center justify-center rounded-[6px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <ArrowRight className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (isLoading) {
              webviewRef.current?.stop()
            } else {
              setLoadError(null)
              webviewRef.current?.reload()
            }
          }}
          disabled={!activeUrl}
          aria-label={isLoading ? 'Parar carregamento' : 'Recarregar'}
          title={isLoading ? 'Parar carregamento' : 'Recarregar'}
          className="w-[26px] h-[26px] flex items-center justify-center rounded-[6px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          {isLoading ? <X className="w-3.5 h-3.5" /> : <RotateCw className="w-3.5 h-3.5" />}
        </button>

        <form onSubmit={handleSubmit} className="flex-1 min-w-0">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => {
              setInputValue(e.target.value)
              if (urlError) setUrlError(null)
            }}
            placeholder="Digite uma URL ou localhost:3000"
            aria-label="Endereço do navegador"
            className="w-full h-[28px] px-2.5 rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none focus:border-[var(--accent-focus)]"
          />
        </form>

        <button
          type="button"
          onClick={() => void handleOpenExternal()}
          disabled={!activeUrl || !isAllowedBrowserUrl(activeUrl)}
          aria-label="Abrir no navegador externo"
          title="Abrir no navegador externo"
          className="w-[26px] h-[26px] flex items-center justify-center rounded-[6px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Validation Error Banner */}
      {urlError && (
        <div
          role="alert"
          className="px-3 py-1.5 text-[11.5px] text-[var(--red-text)] bg-[var(--red-soft)] border-b border-[var(--red-line)]"
        >
          {urlError}
        </div>
      )}

      {/* Body */}
      <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
        {isLoading && (
          <div
            aria-hidden="true"
            className="absolute top-0 left-0 right-0 h-[2px] bg-[var(--accent)] animate-pulse z-10"
          />
        )}

        {!initialSrc ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none">
            <Globe className="w-8 h-8 text-[var(--faint)] mb-3 stroke-[1.5]" />
            <h3 className="text-[13px] font-medium text-[var(--text)] mb-1">
              Navegador do workspace
            </h3>
            <p className="text-[12px] text-[var(--muted)] max-w-[280px] mb-4">
              Abra localhost:porta ou uma documentação sem sair do projeto
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {QUICK_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => navigateToRaw(chip)}
                  className="px-2.5 py-1 rounded-[6px] text-[11.5px] font-mono bg-[var(--raise)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] hover:border-[var(--accent-focus)] transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <webview
              key={activeProjectId ?? 'default'}
              ref={webviewRef}
              src={initialSrc}
              partition={BROWSER_PARTITION}
              className={loadError ? 'hidden' : 'flex-1 w-full h-full bg-[var(--bg)]'}
            />

            {loadError && (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                <div className="max-w-[320px] w-full p-4 rounded-[10px] bg-[var(--panel)] border border-[var(--line)]">
                  <p className="text-[13px] font-medium text-[var(--text)] mb-1">
                    Falha ao carregar página
                  </p>
                  <p className="text-[12px] text-[var(--muted)] mb-2 break-words">
                    {loadError.description}
                  </p>
                  <p className="text-[11px] font-mono text-[var(--faint)] mb-4 break-all">
                    {loadError.url}
                  </p>
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="px-3 py-1.5 rounded-[7px] text-[12px] font-medium bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90 transition-opacity"
                  >
                    Tentar novamente
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
