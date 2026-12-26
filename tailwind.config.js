/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/renderer/index.html',
    './src/renderer/src/**/*.{js,ts,jsx,tsx}'
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['var(--code-font)', 'ui-monospace', 'SFMono-Regular', 'monospace']
      },
      colors: {
        winess: {
          bg: 'var(--bg)',
          side: 'var(--side)',
          panel: 'var(--panel)',
          raise: 'var(--raise)',
          hover: 'var(--hover)',
          'hover-strong': 'var(--hover-strong)',
          sel: 'var(--sel)',
          line: 'var(--line)',
          'line-strong': 'var(--line-strong)',
          menu: 'var(--menu)',
          menuline: 'var(--menuline)',
          modal: 'var(--modal)',
          'drag-card': 'var(--drag-card)',
          text: 'var(--text)',
          muted: 'var(--muted)',
          faint: 'var(--faint)',
          accent: 'var(--accent)',
          'accent-text': 'var(--accent-text)',
          'accent-soft': 'var(--accent-soft)',
          'accent-tint': 'var(--accent-tint)',
          'accent-soft-hover': 'var(--accent-soft-hover)',
          'accent-line': 'var(--accent-line)',
          'accent-focus': 'var(--accent-focus)',
          'accent-ring': 'var(--accent-ring)',
          bubble: 'var(--bubble)',
          code: 'var(--code)',
          field: 'var(--field)',
          fieldline: 'var(--fieldline)',
          'switch-off': 'var(--switch-off)',
          'switch-track-off': 'var(--switch-track-off)',
          'knob-off': 'var(--knob-off)',
          invalid: 'var(--invalid)',
          'logo-stroke': 'var(--logo-stroke)',
          red: 'var(--red)',
          'red-text': 'var(--red-text)',
          'red-soft': 'var(--red-soft)',
          'red-soft-hover': 'var(--red-soft-hover)',
          'red-line': 'var(--red-line)',
          green: 'var(--green)',
          'green-text': 'var(--green-text)',
          'green-soft': 'var(--green-soft)',
          'green-line': 'var(--green-line)',
          amber: 'var(--amber)',
          'amber-text': 'var(--amber-text)',
          'amber-soft': 'var(--amber-soft)',
          'amber-soft-hover': 'var(--amber-soft-hover)',
          'amber-line': 'var(--amber-line)',
          'amber-btn': 'var(--amber-btn)'
        }
      },
      boxShadow: {
        'winess-menu': 'var(--shadow-menu)',
        'winess-modal': 'var(--shadow-modal)',
        'winess-drag': 'var(--shadow-drag)',
        'winess-drawer': 'var(--shadow-drawer)',
        'winess-panel-drawer': 'var(--shadow-panel-drawer)'
      }
    }
  },
  plugins: []
}
