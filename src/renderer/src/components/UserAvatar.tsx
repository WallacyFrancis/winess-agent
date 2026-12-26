import React from 'react'

interface UserAvatarProps {
  initial: string
  size?: 'sm' | 'lg'
  title?: string
}

const SIZE_CLASSES = {
  sm: 'w-[22px] h-[22px] text-[10.5px]',
  lg: 'w-[56px] h-[56px] text-[22px]'
}

export const UserAvatar: React.FC<UserAvatarProps> = ({ initial, size = 'sm', title }) => (
  <span
    title={title}
    className={`${SIZE_CLASSES[size]} rounded-full bg-gradient-to-br from-[#6366f1] to-[#8b5cf6] text-white grid place-items-center font-semibold shrink-0`}
  >
    {initial}
  </span>
)
