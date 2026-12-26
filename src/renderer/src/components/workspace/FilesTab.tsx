import React, { useCallback, useEffect, useRef, useState } from 'react'
import { FileTree } from './FileTree'
import { CodeViewer } from './CodeViewer'
import { ReadFileResult } from '../../types'

interface FilesTabProps {
  activeProjectId?: string
  activeProjectName?: string
  isProjectMissing?: boolean
  panelWidth: number
  splitRatio: number
  onUpdateSplitRatio: (newRatio: number) => void
}

export const FilesTab: React.FC<FilesTabProps> = ({
  activeProjectId,
  activeProjectName,
  isProjectMissing = false,
  panelWidth,
  splitRatio,
  onUpdateSplitRatio
}) => {
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null)
  const [fileData, setFileData] = useState<ReadFileResult | null>(null)
  const [isLoadingFile, setIsLoadingFile] = useState<boolean>(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [isCompactViewerOpen, setIsCompactViewerOpen] = useState<boolean>(false)
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false)

  const containerRef = useRef<HTMLDivElement>(null)

  // Reset when project changes
  useEffect(() => {
    setSelectedFilePath(null)
    setFileData(null)
    setFileError(null)
    setIsCompactViewerOpen(false)
  }, [activeProjectId])

  const loadFileContent = useCallback(async (relativePath: string) => {
    setSelectedFilePath(relativePath)
    setIsLoadingFile(true)
    setFileError(null)

    try {
      const result = await window.winessAPI.fsReadFile(relativePath)
      setFileData(result)
    } catch (err: unknown) {
      console.error('[FilesTab] Failed to read file:', err)
      setFileError(err instanceof Error ? err.message : 'Falha ao ler o arquivo')
      setFileData(null)
    } finally {
      setIsLoadingFile(false)
    }
  }, [])

  const handleSelectFile = (relativePath: string): void => {
    if (panelWidth < 380) {
      setIsCompactViewerOpen(true)
    }
    loadFileContent(relativePath)
  }

  // Vertical split resize drag handler
  const handleSplitMouseDown = (e: React.MouseEvent): void => {
    e.preventDefault()
    setIsDraggingSplit(true)

    const containerEl = containerRef.current
    if (!containerEl) return

    const containerRect = containerEl.getBoundingClientRect()
    const containerHeight = containerRect.height

    const handleMouseMove = (moveEvent: MouseEvent): void => {
      const offsetY = moveEvent.clientY - containerRect.top
      const newRatio = Math.max(0.15, Math.min(0.85, offsetY / containerHeight))
      onUpdateSplitRatio(newRatio)
    }

    const handleMouseUp = (upEvent: MouseEvent): void => {
      setIsDraggingSplit(false)
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      const offsetY = upEvent.clientY - containerRect.top
      const finalRatio = Math.max(0.15, Math.min(0.85, offsetY / containerHeight))
      onUpdateSplitRatio(finalRatio)
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }

  const isCompact = panelWidth < 380

  if (isCompact) {
    return (
      <div className="flex-1 flex flex-col h-full overflow-hidden min-h-0">
        {isCompactViewerOpen && selectedFilePath ? (
          <CodeViewer
            fileData={fileData}
            projectName={activeProjectName}
            isLoading={isLoadingFile}
            error={fileError}
            showBackButton={true}
            onBack={() => setIsCompactViewerOpen(false)}
          />
        ) : (
          <FileTree
            activeProjectId={activeProjectId}
            isProjectMissing={isProjectMissing}
            selectedFilePath={selectedFilePath}
            onSelectFile={handleSelectFile}
          />
        )}
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className={`flex-1 flex flex-col h-full overflow-hidden min-h-0 ${
        isDraggingSplit ? 'select-none pointer-events-none' : ''
      }`}
    >
      {/* Top Pane: File Tree */}
      <div
        style={{ height: `${splitRatio * 100}%` }}
        className="flex flex-col min-h-[80px] overflow-hidden"
      >
        <FileTree
          activeProjectId={activeProjectId}
          isProjectMissing={isProjectMissing}
          selectedFilePath={selectedFilePath}
          onSelectFile={handleSelectFile}
        />
      </div>

      {/* Thin Resize Handle / Divider */}
      <div
        onMouseDown={handleSplitMouseDown}
        role="separator"
        aria-orientation="horizontal"
        aria-label="Redimensionar divisão árvore e visualizador"
        tabIndex={0}
        className={`h-[1px] w-full cursor-row-resize flex items-center justify-center transition-colors duration-150 z-10 bg-[var(--line)] hover:bg-[var(--accent)] ${
          isDraggingSplit ? 'bg-[var(--accent)]' : ''
        }`}
      />

      {/* Bottom Pane: Code Viewer */}
      <div
        style={{ height: `${(1 - splitRatio) * 100}%` }}
        className="flex-1 flex flex-col min-h-[100px] overflow-hidden"
      >
        <CodeViewer
          fileData={fileData}
          projectName={activeProjectName}
          isLoading={isLoadingFile}
          error={fileError}
          showBackButton={false}
        />
      </div>
    </div>
  )
}
