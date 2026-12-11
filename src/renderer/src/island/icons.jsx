// Los íconos de la isla: dibujados a mano para que se vean nítidos a cualquier tamaño

// nivel: 0…100; cargando: true si está enchufada
export function BatteryIcon({ nivel, cargando }) {
  const low = nivel <= 20 && !cargando
  const w = Math.max(1.5, (16 * Math.max(0, Math.min(100, nivel))) / 100)
  return (
    <svg className={`island-battery${low ? ' is-low' : ''}${cargando ? ' is-charging' : ''}`} width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
      <rect x="0.75" y="0.75" width="19.5" height="10.5" rx="3.25" fill="none" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.2" />
      <rect x="21.2" y="4" width="1.8" height="4" rx="0.9" fill="currentColor" fillOpacity="0.5" />
      <rect className="island-battery-fill" x="2.5" y="2.5" width={w} height="7" rx="1.75" />
      {cargando && <path d="M11.4 1.6 7.6 6.6h2.6l-0.9 3.8 3.9-5h-2.6z" fill="#000" stroke="#000" strokeWidth="0.6" strokeLinejoin="round" />}
      {cargando && <path d="M11.4 1.6 7.6 6.6h2.6l-0.9 3.8 3.9-5h-2.6z" className="island-bolt" />}
    </svg>
  )
}

export function WifiIcon({ online }) {
  return (
    <svg className={`island-wifi${online ? '' : ' is-off'}`} width="16" height="12" viewBox="0 0 16 12" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <path d="M0.9 3.9A10 10 0 0 1 15.1 3.9" />
        <path d="M3.3 6.3A6.6 6.6 0 0 1 12.7 6.3" />
        <path d="M5.7 8.7A3.2 3.2 0 0 1 10.3 8.7" />
      </g>
      <circle cx="8" cy="10.6" r="1.25" fill="currentColor" />
      {!online && <path d="M2 1.2 14 11" stroke="#000" strokeWidth="3.2" strokeLinecap="round" />}
      {!online && <path d="M2 1.2 14 11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" className="island-wifi-slash" />}
    </svg>
  )
}

export function MoonIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="currentColor" />
    </svg>
  )
}

export function Chevron({ dir }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d={dir === 'left' ? 'M8.5 3 4.5 7l4 4' : 'M5.5 3l4 4-4 4'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
