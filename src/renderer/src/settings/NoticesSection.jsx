// Ajustes → Cuándo te hablo: cuánto habla Pixie por su cuenta, de qué, en voz alta y «no molestar».
// Lo que le pediste vos (tu agenda, tus timers, el Pomodoro) llega siempre.
import { Card, Row, Toggle, Segmented, SectionHeader } from './parts.jsx'

const LEVELS = [
  ['poco', 'Poco', 'Solo lo importante: tu agenda, tus timers, el Pomodoro y la batería. Nada de charla.'],
  ['normal', 'Normal', 'Te saludo, te propongo pausas y saco charla hasta 3 veces por día.'],
  ['mucho', 'Mucho', 'Charlo más seguido: hasta 6 veces por día, y con menos espera entre avisos.']
]

const QUIET = [
  [30, '30 minutos'],
  [60, '1 hora'],
  [180, '3 horas'],
  ['manana', 'Hasta mañana a las 8']
]

const VOICE = [
  ['todos', 'Todo'],
  ['importantes', 'Solo lo importante'],
  ['ninguno', 'Nada']
]

const NEWS = { nunca: 'Nunca', aveces: 'A veces (unas 2 por día)', seguido: 'Más seguido (unas 4 por día)' }

export default function NoticesSection({ s, change, go }) {
  const a = s.avisos
  const few = a.nivel === 'poco'
  const groups = [...new Set(a.temas.map((t) => t.grupo))]
  return (
    <>
      <SectionHeader
        title="Cuándo te hablo"
        text="Elegí cuánto hablo por mi cuenta y de qué. Lo que me pedís vos (recordatorios, timers, el Pomodoro) te lo digo siempre."
      />

      <Card title="No molestar" note="Los recordatorios de tu agenda y la batería muy baja te los aviso igual, sin hablar. También podés decirme «no me molestes por una hora».">
        {a.silencio ? (
          <div className="quiet-now">
            <p className="big-status quiet">En silencio {a.silencio}.</p>
            <button type="button" className="button secondary" onClick={() => change({ silencio: 0 })}>
              Volver a hablar
            </button>
          </div>
        ) : (
          <div className="buttons">
            {QUIET.map(([value, label]) => (
              <button key={value} type="button" className="button secondary" onClick={() => change({ silencio: value })}>
                {label}
              </button>
            ))}
          </div>
        )}
      </Card>

      <Card title="Cuánto hablo por mi cuenta" note="Si no le das bola a un aviso, lo digo menos seguido. Si lo cerrás con la ×, también. Y en pantalla completa o en una reunión me quedo callada.">
        <div className="choices" role="radiogroup" aria-label="Cuánto hablo por mi cuenta">
          {LEVELS.map(([id, name, text]) => (
            <button key={id} type="button" role="radio" aria-checked={a.nivel === id} className={`choice${a.nivel === id ? ' selected' : ''}`} onClick={() => change({ hablaPorSuCuenta: id })}>
              <span className="choice-title">{name}</span>
              <span className="choice-text">{text}</span>
            </button>
          ))}
        </div>
      </Card>

      <Card title="De qué te hablo">
        {few && <p className="callout">Con «Poco» no saco ninguno de estos temas. Elegí «Normal» o «Mucho» para prenderlos.</p>}
        <div className={`topics${few ? ' is-off' : ''}`}>
          {groups.map((g) => (
            <div key={g} className="topic-group">
              <p className="topic-label">{g}</p>
              {a.temas
                .filter((t) => t.grupo === g)
                .map((t) => (
                  <Row key={t.id} label={t.nombre} hint={t.texto}>
                    <Toggle label={t.nombre} on={t.activo && !few} disabled={few} onChange={(activo) => change({ avisoTema: { id: t.id, activo } })} />
                  </Row>
                ))}
            </div>
          ))}
          <div className="topic-group">
            <p className="topic-label">Afuera</p>
            <Row label="Noticias" hint={few ? 'Con «Poco», solo cuando me las pedís.' : `Por mi cuenta: ${NEWS[a.noticias] ?? NEWS.aveces}.`}>
              <button type="button" className="button secondary" onClick={() => go('noticias')}>
                Elegir
              </button>
            </Row>
            <Row label="Mails nuevos" hint="Solo si me pediste que te avise. Se elige en Agenda y Gmail.">
              <button type="button" className="button secondary" onClick={() => go('agenda')}>
                Elegir
              </button>
            </Row>
          </div>
        </div>
      </Card>

      <Card title="Cómo te aviso">
        <Row label="Hablar en voz alta" hint="Apagado, te contesto solo escrito. También está en el botón «Voz» de mi barra.">
          <Toggle label="Hablar en voz alta" on={a.hablarEnVozAlta} onChange={(v) => change({ hablarEnVozAlta: v })} />
        </Row>
        <Row label="Lo que digo por mi cuenta, en voz alta" hint="«Solo lo importante»: tu agenda, tus timers y la batería. Lo demás aparece escrito arriba de mi cara.">
          <Segmented label="Lo que digo por mi cuenta, en voz alta" options={VOICE} value={a.voz} disabled={!a.hablarEnVozAlta} onChange={(vozEnAvisos) => change({ vozEnAvisos })} />
        </Row>
        <Row label="Sonidos" hint="Los soniditos cuando reacciono, cuando termina un bloque del Pomodoro y cuando me llamás.">
          <Toggle label="Sonidos" on={a.sonidos} onChange={(v) => change({ sonidos: v })} />
        </Row>
      </Card>
    </>
  )
}
