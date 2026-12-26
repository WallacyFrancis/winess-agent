import React from 'react'
import { WinessOriginalIcon } from './WinessLogo'

interface WelcomeScreenProps {
  project?: {
    name: string
    path: string
  } | null
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ project }) => {
  if (project) {
    return (
      <div className="w-full max-w-[700px] mx-auto py-12 flex flex-col items-center justify-center text-center">
        <WinessOriginalIcon size={64} className="w-16 h-16 mb-3 shrink-0" />
        <h2 className="text-[16px] font-semibold text-[var(--text)]">{project.name}</h2>
        <div className="mt-1.5 font-mono text-[11.5px] text-[var(--faint)] truncate max-w-full">
          {project.path}
        </div>
        <p className="text-[13px] text-[var(--muted)] mt-2.5 max-w-md leading-relaxed">
          Todos os comandos e prompts deste chat são executados diretamente nesta pasta.
        </p>
      </div>
    )
  }

  return (
    <div className="w-full max-w-[700px] mx-auto py-12 flex flex-col items-center justify-center text-center">
      <WinessOriginalIcon size={64} className="w-16 h-16 mb-3 shrink-0" />
      <h2 className="text-[16px] font-semibold text-[var(--text)]">Chat livre</h2>
      <p className="text-[13px] text-[var(--muted)] mt-1.5 max-w-md leading-relaxed">
        Chats livres não ficam presos a um projeto e rodam na sua pasta inicial. Se quiser trabalhar
        dentro de um projeto, abra um chat em <b className="font-semibold text-[var(--text)]">Projetos</b> na barra lateral.
      </p>
    </div>
  )
}
