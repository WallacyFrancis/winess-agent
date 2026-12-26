import React, { useId } from 'react'

export interface WinessLogoProps extends React.SVGProps<SVGSVGElement> {
  size?: number
}

/**
 * Renders the "W de Taças" glyph from `winess-A-16px.svg` without the background block
 * (only the stroke and wine gradient fill).
 */
export const WinessLogo: React.FC<WinessLogoProps> = ({
  size = 18,
  className = '',
  ...props
}) => {
  const uid = useId().replace(/:/g, '')
  const wineGradId = `winess-logo-w-${uid}`

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1024 1024"
      width={size}
      height={size}
      aria-hidden={props['aria-label'] ? undefined : true}
      className={className}
      {...props}
    >
      <defs>
        <linearGradient id={wineGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#b3265a" />
          <stop offset="1" stopColor="#7b1e3a" />
        </linearGradient>
      </defs>
      <path
        d="M240.8 372 L443.2 372 L342 602.0 Z M580.8 372 L783.2 372 L682 602.0 Z"
        fill={`url(#${wineGradId})`}
      />
      <path
        d="M172 236 L342 572 L512 236 L682 572 L852 236"
        fill="none"
        stroke="var(--logo-stroke, #f3f1f7)"
        strokeWidth="100"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M342 572 V764 M682 572 V764"
        stroke="var(--logo-stroke, #f3f1f7)"
        strokeWidth="86"
        strokeLinecap="round"
      />
      <path
        d="M248.0 764 H436.0 M588.0 764 H776.0"
        stroke="var(--logo-stroke, #f3f1f7)"
        strokeWidth="92"
        strokeLinecap="round"
      />
    </svg>
  )
}

/**
 * Renders the full `winess-A-original.svg` icon (with dark rounded square background,
 * subtle indigo glow, and W de Taças), defaulted to 64px for WelcomeScreen and SetupWizard.
 */
export const WinessOriginalIcon: React.FC<WinessLogoProps> = ({
  size = 64,
  className = '',
  ...props
}) => {
  const uid = useId().replace(/:/g, '')
  const bgId = `winess-orig-bg-${uid}`
  const glId = `winess-orig-gl-${uid}`
  const wId = `winess-orig-w-${uid}`

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1024 1024"
      width={size}
      height={size}
      aria-hidden={props['aria-label'] ? undefined : true}
      className={className}
      {...props}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b1a21" />
          <stop offset="1" stopColor="#0c0c0e" />
        </linearGradient>
        <radialGradient id={glId} cx="0.5" cy="0.62" r="0.5">
          <stop offset="0" stopColor="#6366f1" stopOpacity="0.20" />
          <stop offset="1" stopColor="#6366f1" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={wId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#b3265a" />
          <stop offset="1" stopColor="#7b1e3a" />
        </linearGradient>
      </defs>
      <rect width="1024" height="1024" rx="228" fill={`url(#${bgId})`} />
      <rect width="1024" height="1024" rx="228" fill={`url(#${glId})`} />
      <rect
        x="2"
        y="2"
        width="1020"
        height="1020"
        rx="226"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.07"
        strokeWidth="4"
      />
      <path
        d="M277.2 388 L456.8 388 L367 608.0 Z M567.2 388 L746.8 388 L657 608.0 Z"
        fill={`url(#${wId})`}
      />
      <path
        d="M222 264 L367 590 L512 264 L657 590 L802 264"
        fill="none"
        stroke="#f3f1f7"
        strokeWidth="60"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M367 590 V738 M657 590 V738"
        stroke="#f3f1f7"
        strokeWidth="52"
        strokeLinecap="round"
      />
      <path
        d="M299.0 738 H435.0 M589.0 738 H725.0"
        stroke="#f3f1f7"
        strokeWidth="52"
        strokeLinecap="round"
      />
    </svg>
  )
}

export default WinessLogo
