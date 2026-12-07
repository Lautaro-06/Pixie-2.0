// Ajustes → Extensión de Chrome: un solo lugar para instalarla y ver si está conectada
// (antes los pasos estaban adentro de Classroom y Gmail decía «están acá arriba»).
import { useState } from 'react'
import { api } from '../api.js'
import { Card, SectionHeader } from './parts.jsx'

export function extensionState(ext) {
  if (!ext) return { ok: false, text: 'Todavía estoy arrancando.' }
  if (ext.vieja) return { ok: false, warn: true, text: 'Está desactualizada: en chrome://extensions tocá el botón de recargar de «Pixie para Chrome».' }
  if (ext.conectada) return { ok: true, text: `Conectada${ext.version ? ` (versión ${ext.version})` : ''}. Chrome tiene que estar abierto para que la use.` }
  return { ok: false, text: 'Todavía no está conectada (o Chrome está cerrado).' }
}

export default function ExtensionSection({ s, say }) {
  const ext = s.agenda?.classroom?.extension ?? s.agenda?.mails?.extension ?? null
  const st = extensionState(ext)
  const [steps, setSteps] = useState(!ext?.conectada)
  return (
    <>
      <SectionHeader
        title="Extensión de Chrome"
        text="Con mi extensión manejo YouTube (like, anuncios, subtítulos, velocidad), miro tus mails sin leer de Gmail y leo tus tareas de Classroom. Usa la sesión que ya tenés abierta en Chrome."
      />
      <Card title="Cómo está">
        <p className={`big-status${st.ok ? ' ok' : st.warn ? ' warn' : ''}`}>{st.text}</p>
        {ext?.conectada && (
          <button type="button" className="button secondary" onClick={() => setSteps(!steps)}>
            {steps ? 'Ocultar los pasos' : 'Ver cómo se instala'}
          </button>
        )}
      </Card>
      {steps && (
        <Card
          title="Instalarla en 5 pasos"
          note="Si ya la tenías instalada desde la carpeta del proyecto, quitala y cargá esta: con cada versión nueva de Pixie se actualiza sola y solo tenés que tocar recargar."
        >
          <ol className="steps">
            <li>
              <span>
                Abrí la carpeta de la extensión. Es <b>extension-chrome</b>, adentro de la carpeta de Pixie.
              </span>
              <button type="button" className="button secondary" onClick={() => api.settings.openExtensionFolder()}>
                Abrir la carpeta
              </button>
            </li>
            <li>
              <span>
                En Chrome, pegá <b>chrome://extensions</b> en la barra de direcciones y apretá Enter.
              </span>
              <button
                type="button"
                className="button secondary"
                onClick={async () => {
                  await api.settings.copyExtensionsAddress()
                  say('Copiado: pegalo en la barra de Chrome con Ctrl+V.')
                }}
              >
                Copiar
              </button>
            </li>
            <li>
              <span>
                Prendé <b>«Modo de desarrollador»</b> (arriba a la derecha).
              </span>
            </li>
            <li>
              <span>
                Tocá <b>«Cargar extensión sin empaquetar»</b> y elegí la carpeta <b>extension-chrome</b> del paso 1.
              </span>
            </li>
            <li>
              <span>
                <b>Listo:</b> en menos de un minuto se conecta. Para Classroom y Gmail, en Chrome tenés que haber entrado con tu cuenta.
              </span>
            </li>
          </ol>
        </Card>
      )}
      <Card
        title="Qué ve"
        note="De Gmail, solo el aviso de mails sin leer (quién, el asunto y las primeras palabras), y un mail entero únicamente cuando me pedís que te lo lea. De Classroom, tus Pendientes, cada 2 horas en una pestaña de fondo que cierro enseguida. De YouTube, el video que tenés abierto cuando me pedís algo. Lo que veo queda en tu compu."
      />
    </>
  )
}
