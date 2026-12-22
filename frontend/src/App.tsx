import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import Core3D from './Core3D'

// UI designed in Figma, wired to the local Nova backend:
//   /api/health      model status            /api/chat        streamed replies (llama.cpp)
//   /api/transcribe  speech -> text (Whisper) /api/speak       text -> speech (Piper)

const paths = {
  mic: <><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-3 0h6"/></>,
  chat: <path d="M20 11.5a2 2 0 0 1-2 2H9l-5 4V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2zM8 7h8m-8 3h5"/>,
  plus: <path d="M12 5v14M5 12h14"/>,
  settings: <><path d="m9 3-.6 2.2-2 .9-2-.9L2.8 8l1.6 1.5v2.6L2.8 14l1.6 2.8 2-.9 2 .9.6 2.2h3.3l.6-2.2 2-.9 2 .9 1.6-2.8-1.6-1.9V9.5L18.5 8 17 5.2l-2 .9-2-.9-.6-2.2z" transform="translate(1 1)"/><circle cx="11.7" cy="12" r="2.7"/></>,
  volume: <><path d="M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
  terminal: <path d="m4 6 5 5-5 5m8 1h8"/>,
  send: <path d="m3 4 18 8-18 8 3-8zm3 8h15"/>,
  stop: <rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor" stroke="none"/>,
  wave: <path d="M2 12h3l2-5 4 11 3-14 3 12 2-4h3"/>,
  user: <><circle cx="12" cy="8" r="3"/><path d="M5 20v-2a7 5 0 0 1 14 0v2"/></>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  check: <path d="m4 12 5 5L20 6"/>,
  alert: <><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3h.01"/></>,
}

function Icon({ name, size = 16 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{paths[name]}</svg>
}

function NovaMark({ size = 28 }: {size?: number}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32" fill="none" className="shrink-0 text-cyan drop-shadow-[0_0_7px_#3de7ff65]"><circle cx="16" cy="16" r="11" stroke="currentColor" strokeWidth="1.1" strokeDasharray="16 3 10 4 22 4"/><ellipse cx="16" cy="16" rx="14.5" ry="5.1" transform="rotate(-41 16 16)" stroke="currentColor" strokeWidth="1.2"/><circle cx="16" cy="16" r="2.4" fill="currentColor"/></svg>
}

const states = [
  { name: 'Idle', color: '#3de7ff', caption: 'Standing by.', motion: 'Slow breathing glow' },
  { name: 'Listening', color: '#ff5a5f', caption: 'Listening…', motion: 'Circular waveform pulses' },
  { name: 'Transcribing', color: '#3de7ff', caption: 'Processing speech…', motion: 'Rings spin quickly' },
  { name: 'Thinking', color: '#8da5ff', caption: 'Thinking…', motion: 'Dots orbit the core' },
  { name: 'Speaking', color: '#74f5ff', caption: 'Speaking…', motion: 'Waveform ripples outward' },
] as const
type VoiceState = (typeof states)[number]['name']
type Status = 'ready' | 'connecting' | 'offline'
type Message = { id: number; role: 'user' | 'nova'; via: 'Chat' | 'Voice'; text: string; time: string; streaming?: boolean }

const STORAGE_KEY = 'nova-console-history'
function loadHistory(): Message[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    return Array.isArray(saved) ? saved.filter(m => m && typeof m.text === 'string' && m.text).map(m => ({...m, streaming: false})) : []
  } catch {
    return []
  }
}

const mono = 'font-mono uppercase tracking-[.12em]'
const small = `text-xs ${mono}`
const ghost = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-sm border border-edge px-3 text-sm text-muted transition-colors hover:border-cyan/60 hover:bg-cyan/8 hover:text-cyan'
const compact = 'inline-flex min-h-11 items-center justify-center gap-1.5 px-1.5 font-mono text-sm text-muted transition-colors hover:text-cyan'
const panel = 'relative min-w-0 rounded-md border border-cyan/20 bg-[#0b1422]/85 backdrop-blur-md'
const watchTime = (date: Date) => date.toLocaleTimeString('en-GB', { hour12: false })
const messageTime = (date = new Date()) => watchTime(date).slice(0, 5)

function StatusChip({ status }: { status: Status }) {
  const styles = {
    ready: ['MODEL READY', 'text-[#7ae489] border-[#3fb950]/30 bg-[#3fb950]/8'],
    connecting: ['CONNECTING', 'text-[#ffce7b] border-[#ffce7b]/30 bg-[#ffce7b]/8'],
    offline: ['OFFLINE', 'text-[#ff8589] border-coral/40 bg-coral/8'],
  }
  return <span role="status" className={`${small} ${styles[status][1]} inline-flex items-center gap-2 whitespace-nowrap rounded-sm border px-2.5 py-1.5`}><span className="size-1.5 rounded-full bg-current shadow-[0_0_8px_currentColor]"/>{styles[status][0]}</span>
}

function ModeSwitch({ mode, setMode }: {mode: 'Chat' | 'Voice'; setMode: (value: 'Chat' | 'Voice') => void}) {
  return <div role="group" aria-label="Assistant mode" className="flex w-max gap-1 rounded-md border border-edge bg-[#070d17] p-1">
    {(['Chat', 'Voice'] as const).map(value => <button type="button" key={value} aria-pressed={mode === value} onClick={() => setMode(value)} className={`${mono} flex min-h-11 min-w-[90px] items-center justify-center gap-2 rounded-sm border px-3 text-sm leading-none sm:min-w-[106px] ${mode === value ? 'border-cyan/40 bg-[#102b3a] text-cyan shadow-[inset_0_0_14px_#3de7ff14,0_0_12px_#3de7ff14]' : 'border-transparent text-muted hover:text-cyan'}`}><Icon name={value === 'Voice' ? 'wave' : 'chat'}/>{value}</button>)}
  </div>
}

function Brackets() {
  return <div aria-hidden="true" className="pointer-events-none absolute inset-[-1px] z-10 text-[#56c8da]">{['top-0 left-0 border-t border-l rounded-tl-md', 'top-0 right-0 border-t border-r rounded-tr-md', 'bottom-0 left-0 border-b border-l rounded-bl-md', 'bottom-0 right-0 border-b border-r rounded-br-md'].map(p => <i key={p} className={`absolute size-4 ${p}`}/>)}</div>
}

const TAU = Math.PI * 2
const polar = (angle: number, r: number) => [210 + Math.cos(angle) * r, 210 + Math.sin(angle) * r]
function meshPoint(phi: number, theta: number) {
  const x = Math.sin(phi) * Math.cos(theta)
  const y = Math.cos(phi)
  const z = Math.sin(phi) * Math.sin(theta)
  const tilted = y * .89 - z * .46
  return [210 + 106 * (x * .94 - tilted * .34), 210 - 106 * (tilted * .94 + x * .34), y * .46 + z * .89]
}
const meshLines = [
  ...Array.from({length: 23}, (_, j) => Array.from({length: 101}, (_, i) => meshPoint((j + 1) * Math.PI / 24, i * TAU / 100))),
  ...Array.from({length: 36}, (_, j) => Array.from({length: 81}, (_, i) => meshPoint(i * Math.PI / 80, j * TAU / 36))),
]
function meshPath(points: number[][], front: boolean) {
  return points.map(([x, y, z], i) => (z >= 0) === front ? `${i && (points[i - 1][2] >= 0) === front ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}` : '').join('')
}
const meshes = [false, true].map(front => meshLines.map(line => meshPath(line, front)).join(''))
const stars = Array.from({length: 120}, (_, i) => {
  const phi = Math.acos(1 - 2 * (i + .5) / 120)
  return meshPoint(phi, i * 2.39996)
})
const waveform = Array.from({length: 160}, (_, i) => {
  const a = i * TAU / 160
  const growth = 1 + 15 * Math.abs(Math.sin(i * 1.81) * Math.cos(i * .13))
  const [x, y] = polar(a, 162 + growth)
  return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`
}).join('') + 'Z'

function Orb({ state, mini = false }: {state: VoiceState; mini?: boolean}) {
  const id = useId()
  const config = states.find(item => item.name === state)!
  const active = state === 'Listening' || state === 'Speaking'
  return <svg role="img" aria-label={`Nova core: ${state.toLowerCase()}. ${config.motion}.`} viewBox="0 0 420 420" className={mini ? 'size-16 shrink-0' : `relative z-[1] aspect-square w-[min(57vw,244px)] ${state === 'Speaking' ? 'sm:w-[min(100%,330px)]' : 'sm:w-[min(100%,380px)] [@media(min-width:1280px)_and_(min-height:900px)]:w-[min(100%,402px)]'}`} style={{color: config.color}}>
    <defs>
      <radialGradient id={`${id}halo`}><stop stopColor="currentColor" stopOpacity=".16"/><stop offset=".57" stopColor="currentColor" stopOpacity=".11"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></radialGradient>
      <radialGradient id={`${id}sphere`} cx=".37" cy=".32" r=".72"><stop stopColor="#183e4e"/><stop offset=".49" stopColor="#0c2636"/><stop offset=".83" stopColor="#041725"/><stop offset="1" stopColor="currentColor" stopOpacity=".54"/></radialGradient>
      <radialGradient id={`${id}shine`} cx=".38" cy=".3" r=".72"><stop stopColor="#d7ffff" stopOpacity=".5"/><stop offset=".4" stopColor="currentColor" stopOpacity=".15"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></radialGradient>
      <filter id={`${id}glow`} x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="4"/></filter>
    </defs>
    <circle cx="210" cy="210" r="207" fill={`url(#${id}halo)`}/>
    <g fill="none" stroke="currentColor">
      {[198, 180, 157, 148, 135, 120].map((r, i) => <circle key={r} cx="210" cy="210" r={r} strokeOpacity={[.2,.33,.19,.49,.25,.42][i]} strokeWidth={i === 3 ? 1.2 : .8} strokeDasharray={i === 0 ? '1 6' : undefined}/>)}
      {Array.from({length: 144}, (_, i) => {
        const a = i * TAU / 144
        const [x1, y1] = polar(a, i % 12 === 0 ? 170 : i % 3 === 0 ? 174 : 177)
        const [x2, y2] = polar(a, 182)
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={i % 12 === 0 ? 1.5 : .8} opacity={i % 12 === 0 ? .82 : .34}/>
      })}
      <g className={`${state === 'Transcribing' ? 'animate-fast-orbit' : 'animate-orbit'} origin-center`}>
        <circle cx="210" cy="210" r="189" strokeWidth="3" strokeDasharray="105 86 21 168 49 117 95 176 48 323" transform="rotate(-69 210 210)" opacity=".71"/>
        <circle cx="210" cy="210" r="149" strokeWidth="2" strokeDasharray="109 198 42 65 89 220 45 168" transform="rotate(-119 210 210)" opacity=".83"/>
        {[22, 107, 207, 291].map((deg, i) => {
          const [cx, cy] = polar(deg * Math.PI / 180, i % 2 ? 149 : 189)
          return <circle key={deg} cx={cx} cy={cy} r={state === 'Thinking' ? 4 : 2} fill="currentColor" className="drop-shadow-[0_0_5px_currentColor]"/>
        })}
      </g>
      {active && <path d={waveform} className="animate-breathe" strokeWidth="1.5" opacity=".8"/>}
      {state === 'Speaking' && <circle cx="210" cy="210" r="195" strokeWidth="2" className="animate-breathe"/>}
    </g>
    <g className="animate-breathe">
      <circle cx="210" cy="210" r="110" fill="none" stroke="currentColor" strokeWidth="5" opacity=".7" filter={`url(#${id}glow)`}/>
      <circle cx="210" cy="210" r="106" fill={`url(#${id}sphere)`} stroke="currentColor" strokeOpacity=".86"/>
      <path d={meshes[0]} fill="none" stroke="currentColor" strokeWidth=".5" opacity=".16"/>
      <path d={meshes[1]} fill="none" stroke="currentColor" strokeWidth=".72" opacity=".65"/>
      <circle cx="210" cy="210" r="106" fill={`url(#${id}shine)`}/>
      {stars.map(([cx, cy, z], i) => z > .05 && <circle key={i} cx={cx} cy={cy} r={i % 7 === 0 ? 1.6 : .85} fill={i % 7 === 0 ? '#d5ffff' : 'currentColor'} opacity={.24 + z * .71}/>)}
    </g>
    <g stroke="currentColor" opacity=".64"><path d="M201 11h18m-9-6v12m-9 392h18m-9-6v12M5 210h12m-6-9v18m392-9h12m-6-9v18"/><path d="m69 69 8 8m266 266 8 8m0-282-8 8M77 343l-8 8" opacity=".5"/></g>
  </svg>
}

function Readout({ label, value, right = false }: {label: string; value: string; right?: boolean}) {
  return <div className={`flex min-w-0 flex-col gap-1 sm:w-27 ${right ? 'sm:items-end sm:text-right' : ''}`}><span className={`${small} text-muted`}>{label}</span><span className="font-mono text-xs whitespace-nowrap text-[#b8e1ec] sm:text-sm">{value}</span><span aria-hidden="true" className={`hidden h-px w-full sm:block ${right ? 'bg-linear-to-l' : 'bg-linear-to-r'} from-cyan/55 to-transparent`}/></div>
}

function MicButton({ state, disabled, onClick, onHold }: {state: VoiceState; disabled: boolean; onClick: () => void; onHold: (active: boolean) => void}) {
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const held = useRef(false)
  const recording = state === 'Listening'
  useEffect(() => () => clearTimeout(hold.current), [])
  return <button type="button" aria-label={recording ? 'Stop listening' : 'Click or hold to talk'} aria-pressed={recording} disabled={disabled} onPointerDown={event => {
    held.current = false
    if (!recording && event.button === 0) {
      event.currentTarget.setPointerCapture(event.pointerId)
      hold.current = setTimeout(() => { held.current = true; onHold(true) }, 320)
    }
  }} onPointerUp={() => { clearTimeout(hold.current); if (held.current) onHold(false) }} onPointerCancel={() => { clearTimeout(hold.current); if (held.current) onHold(false); held.current = false }} onClick={event => {
    if (!held.current || event.detail === 0) onClick()
    held.current = false
  }} className={`relative grid size-[72px] touch-none place-items-center rounded-full border transition-colors before:pointer-events-none before:absolute before:inset-[-7px] before:rounded-full before:border before:border-current/25 disabled:cursor-not-allowed disabled:border-edge disabled:bg-[#101824] disabled:text-muted disabled:shadow-none ${recording ? 'border-coral/80 bg-[#371b29] text-coral shadow-[0_0_26px_#ff5a5f40]' : 'border-cyan/75 bg-[#103041] text-cyan shadow-[inset_0_0_18px_#3de7ff20,0_0_30px_#3de7ff26] enabled:hover:bg-[#19526a]'}`}><Icon size={28} name={recording ? 'stop' : 'mic'}/></button>
}

function VoicePanel({ state, empty, mic, disabled, stop, suggestions, spokenText, latency, getLevel }: {state: VoiceState; empty: boolean; mic: { onClick: () => void; onHold: (value: boolean) => void }; disabled: boolean; stop: () => void; suggestions: ReactNode; spokenText?: string; latency: string; getLevel: () => number}) {
  const config = states.find(item => item.name === state)!
  return <section aria-labelledby="voice-title" className={`${panel} flex min-h-0 flex-col overflow-hidden ${empty ? '' : 'max-md:pb-0'}`}>
    <Brackets/>
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,#103448_0%,transparent_66%),linear-gradient(#3de7ff07_1px,transparent_1px),linear-gradient(90deg,#3de7ff07_1px,transparent_1px)] bg-size-[auto,32px_32px,32px_32px]"/>
    <header className="relative flex min-h-15 items-center justify-between gap-2 border-b border-edge bg-[#0c1725]/85 px-4 sm:px-5"><h2 id="voice-title" className="flex items-center gap-2.5 font-hud text-sm tracking-[.16em] text-[#d9edf7]"><span className="text-cyan"><Icon name="wave" size={19}/></span> VOICE CORE</h2><span className={`${small} text-muted`}>SYS / 01</span></header>
    <div className={`relative flex grow flex-col items-center justify-center gap-2 px-4 pt-4 sm:gap-1 sm:px-6 sm:pt-1 ${empty ? 'pb-7' : 'pb-4 sm:pb-5'}`}>
      <div className={`relative flex w-full flex-col items-center ${empty ? 'max-w-[760px]' : 'max-w-[720px]'}`}>
        {!empty && <div aria-hidden="true" className="pointer-events-none absolute inset-x-[8%] top-1/2 hidden border-t border-dashed border-cyan/15 sm:block"/>}
        {!empty && <div className="order-2 grid w-full grid-cols-2 gap-2 pt-2 min-[370px]:grid-cols-4 sm:pointer-events-none sm:absolute sm:inset-x-0 sm:top-1/2 sm:-translate-y-1/2 sm:grid-cols-[auto_1fr_auto] sm:gap-0 sm:pt-0">
          <div className="contents sm:col-start-1 sm:flex sm:flex-col sm:gap-21"><Readout label="Latency" value={latency}/><Readout label="Voice" value="lessac"/></div>
          <div className="contents sm:col-start-3 sm:flex sm:flex-col sm:gap-21"><Readout label="Model" value="nova-1.7b q8" right/><Readout label="STT" value="whisper-base" right/></div>
        </div>}
        <Core3D state={state} getLevel={getLevel} label={`Nova core: ${state.toLowerCase()}. ${config.motion}.`} className="relative z-[1] aspect-square w-[min(72vw,280px)] sm:w-[min(100%,400px,40vh)]" fallback={<Orb state={state}/>}/>
      </div>
      <div className="relative flex min-h-19 flex-col items-center justify-center gap-1 text-center sm:-mt-2">
        <div aria-live="polite" className={`${small} flex items-center gap-2 rounded-full border border-current/25 bg-ink/55 px-2.5 py-1`} style={{color: config.color}}><span className="size-1.5 rounded-full bg-current shadow-[0_0_8px_currentColor]"/> {state}</div>
        <p className={empty ? 'mt-2 font-hud text-xl text-[#e3f8ff] sm:text-2xl' : 'max-w-[560px] text-sm text-[#b6c9d9]'} title={spokenText}>{empty && state === 'Idle' ? "Hello Anand. I'm Nova." : state === 'Speaking' && spokenText ? firstSentence(spokenText) : config.caption}</p>
        {state === 'Speaking' && <button type="button" onClick={stop} className={`${compact} text-coral`}><Icon name="stop"/>STOP</button>}
      </div>
      {empty && suggestions}
      <div className="mt-3 hidden flex-col items-center gap-4 md:flex">
        <MicButton state={state} disabled={disabled} {...mic}/>
        <div className={`${small} text-center text-muted`}>HOLD TO TALK <span className="px-1.5 text-cyan">/</span> CLICK TO TALK</div>
      </div>
    </div>
  </section>
}

const firstSentence = (text: string) => {
  const plain = text.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/[`*#>_]/g, '').replace(/\s+/g, ' ').trim()
  return plain.split(/(?<=[.!?])\s/)[0] || plain
}

function CopyButton({ value }: { value: string }) {
  const [status, setStatus] = useState('COPY')
  useEffect(() => {
    if (status === 'COPY') return
    const timer = setTimeout(() => setStatus('COPY'), 1600)
    return () => clearTimeout(timer)
  }, [status])
  return <button type="button" className={compact} aria-label={status === 'COPY' ? 'Copy to clipboard' : status} onClick={async () => {
    try { await navigator.clipboard.writeText(value); setStatus('COPIED') } catch { setStatus('UNAVAILABLE') }
  }}><Icon name={status === 'COPIED' ? 'check' : 'copy'} size={14}/>{status}</button>
}

// Light syntax colouring that works for Python, JavaScript and SQL.
const KEYWORD = /^(def|class|if|elif|else|return|for|while|in|import|from|as|function|const|let|var|new|try|except|catch|finally|with|lambda|async|await|yield|break|continue|pass|raise|throw|not|and|or|is|SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|HAVING|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|AS|AND|OR|LIMIT)$/
const LITERAL = /^(True|False|None|null|true|false|undefined|\d+(\.\d+)?)$/
const BUILTIN = /^(print|len|range|int|str|float|bool|list|dict|set|all|any|sum|min|max|console|log|Math|Object|Array|JSON|COUNT|SUM|AVG|MAX|MIN)$/

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const tokens = code.split(/(#[^\n]*|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\b[A-Za-z_]\w*\b|\b\d+(?:\.\d+)?\b)/g)
  const colour = (token: string) =>
    /^(#|\/\/)/.test(token) ? 'text-[#6f8799]' :
    /^["']/.test(token) ? 'text-[#a5e3a0]' :
    KEYWORD.test(token) ? 'text-[#c6a8ff]' :
    LITERAL.test(token) ? 'text-[#ffd298]' :
    BUILTIN.test(token) ? 'text-[#75efff]' : undefined
  return <div className="overflow-hidden rounded-sm border border-[#233b51] bg-[#080f1b]">
    <div className="flex min-h-11 items-center justify-between border-b border-[#233b51] bg-[#0b1625] px-3"><span className="flex items-center gap-2 font-mono text-sm text-[#adc4d4]"><Icon name="terminal" size={14}/>{lang || 'code'}</span><CopyButton value={code}/></div>
    <pre tabIndex={0} aria-label={`${lang || 'Code'} example`} className="overflow-x-auto px-3 py-2.5 font-mono text-sm leading-[1.5] text-[#c1d7e8]"><code>{tokens.map((token, i) => <span key={i} className={colour(token)}>{token}</span>)}</code></pre>
  </div>
}

// Splits a reply into text and ``` code blocks (an unclosed block while streaming counts too).
function parseBlocks(text: string) {
  const blocks: { type: 'text' | 'code'; value: string; lang: string }[] = []
  const fence = /```([\w+-]*)[^\n]*\n?([\s\S]*?)(?:```|$)/g
  let last = 0
  let match: RegExpExecArray | null
  const pushText = (value: string) => { const trimmed = value.replace(/^\n+|\s+$/g, ''); if (trimmed) blocks.push({ type: 'text', value: trimmed, lang: '' }) }
  while ((match = fence.exec(text)) !== null) {
    pushText(text.slice(last, match.index))
    blocks.push({ type: 'code', lang: match[1], value: match[2].replace(/\n$/, '') })
    last = fence.lastIndex
    if (last >= text.length) break
  }
  pushText(text.slice(last))
  return blocks
}

function InlineText({ text }: { text: string }) {
  return <>{text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((piece, i) => {
    if (piece.length > 2 && piece.startsWith('`') && piece.endsWith('`')) return <code key={i} className="rounded-sm bg-[#080f1b] px-1 font-mono text-[13px] text-[#9fefff]">{piece.slice(1, -1)}</code>
    if (piece.length > 4 && piece.startsWith('**') && piece.endsWith('**')) return <strong key={i} className="font-semibold text-[#eef8ff]">{piece.slice(2, -2)}</strong>
    return piece
  })}</>
}

function MessageBubble({ item, playing, listen }: {item: Message; playing: boolean; listen: () => void}) {
  const user = item.role === 'user'
  const blocks = user ? [{ type: 'text' as const, value: item.text, lang: '' }] : parseBlocks(item.text)
  const cursor = item.streaming && <span aria-label="Streaming" className="ml-1 inline-block h-3.5 w-1.5 animate-cursor align-middle bg-cyan shadow-[0_0_8px_#3de7ff]"/>
  return <article aria-label={`${user ? 'You' : 'Nova'}, ${item.via.toLowerCase()} message`} className={`flex items-start gap-2.5 ${user ? 'flex-row-reverse' : ''}`}>
    <span className={`hidden size-8 shrink-0 items-center justify-center rounded-sm border sm:flex ${user ? 'border-[#374b74] bg-[#151f36] text-[#9eb4fc]' : 'border-cyan/25 bg-[#0e2735] text-cyan'}`}>{user ? <Icon name="user" size={16}/> : <NovaMark size={19}/>}</span>
    <div className={`min-w-0 max-w-[94%] rounded-md border px-3 pt-2.5 sm:max-w-[90%] ${user ? 'border-[#33456a] bg-[#141f35] pb-2.5' : 'border-[#235064] bg-[#0d1d2b]'}`}>
      <div className="mb-1.5 flex items-center gap-2">
        <span className={`${small} ${user ? 'text-[#adc1ff]' : 'text-cyan'}`}>{user ? 'You' : 'Nova'}</span>
        {(item.via === 'Voice' || !user) && <span className={`${small} inline-flex items-center gap-1 rounded border border-[#355368] bg-[#122737] px-1.5 py-0.5 leading-none text-[#b7cfde]`}>{item.via === 'Voice' && <Icon name="mic" size={11}/>} {item.via}</span>}
        <time className="ml-auto font-mono text-xs text-muted">{item.time}</time>
      </div>
      {blocks.length === 0 && <p className="text-sm leading-[1.5] text-muted">{cursor}</p>}
      {blocks.map((block, i) => block.type === 'code'
        ? <div key={i} className="my-2"><CodeBlock lang={block.lang} code={block.value}/></div>
        : <p key={i} className="wrap-anywhere whitespace-pre-wrap text-sm leading-[1.5] text-[#d6e6f0] [&+p]:mt-2"><InlineText text={block.value}/>{i === blocks.length - 1 && cursor}</p>)}
      {blocks.length > 0 && blocks[blocks.length - 1].type === 'code' && cursor}
      {!user && <div className="flex items-center gap-3"><button type="button" className={compact} aria-pressed={playing} disabled={item.streaming} onClick={listen}><Icon name={playing ? 'stop' : 'volume'} size={15}/>{playing ? 'PLAYING' : 'LISTEN'}</button><CopyButton value={item.text}/>{item.streaming && <span className={`${small} ml-auto text-cyan max-[350px]:hidden`}>● STREAMING</span>}</div>}
    </div>
  </article>
}

function Transcript({ items, draft, setDraft, submit, stop, mic, micDisabled, disabled, playing, listen, mode, state }: {items: Message[]; draft: string; setDraft: (text: string) => void; submit: (event: FormEvent) => void; stop: () => void; mic: () => void; micDisabled: boolean; disabled: boolean; playing: number | null; listen: (item: Message) => void; mode: 'Chat' | 'Voice'; state: VoiceState}) {
  const pending = items.some(item => item.streaming) || state === 'Thinking'
  const viewport = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight
  }, [items])
  return <section aria-labelledby="transcript-title" className={`${panel} flex min-h-0 flex-col`}>
    <Brackets/>
    <header className="flex min-h-15 items-center justify-between gap-2 border-b border-edge bg-[#0c1725]/85 px-4 sm:px-5">
      <div className="flex items-center gap-3">{mode === 'Chat' && <Orb state={state} mini/>}<h2 id="transcript-title" className="flex items-center gap-2.5 font-hud text-sm tracking-[.16em] text-[#d9edf7]"><span className="text-cyan"><Icon name="terminal" size={19}/></span> TRANSCRIPT</h2></div><span className={`${small} whitespace-nowrap rounded-sm border border-edge bg-[#0a1421] px-2 py-1 text-muted`}>{String(items.length).padStart(2, '0')} MESSAGES</span>
    </header>
    <div ref={viewport} className="flex min-h-0 grow flex-col gap-3 overflow-y-auto p-3 [scrollbar-color:#2b5c70_transparent] sm:p-4">
      {items.length ? items.map(item => <MessageBubble key={item.id} item={item} playing={playing === item.id} listen={() => listen(item)}/>) : <p className="m-auto text-sm text-muted">No messages yet. Send a message to start the session.</p>}
    </div>
    <form onSubmit={submit} className="border-t border-edge bg-[#091320]/95 p-3 sm:p-4">
      <div className="flex items-center gap-2 rounded-md border border-[#2b485b] bg-[#060e19] p-1 focus-within:border-cyan/65">
        <button type="button" aria-label={state === 'Listening' ? 'Stop listening' : 'Start voice input'} aria-pressed={state === 'Listening'} disabled={micDisabled} onClick={mic} className={`grid size-11 shrink-0 place-items-center rounded-sm disabled:opacity-50 ${state === 'Listening' ? 'text-coral' : 'text-muted hover:text-cyan'}`}><Icon name={state === 'Listening' ? 'stop' : 'mic'} size={19}/></button>
        <input aria-label="Message Nova" value={draft} onChange={event => setDraft(event.target.value)} placeholder={state === 'Listening' ? 'Listening… click ■ when you’re done' : state === 'Transcribing' ? 'Transcribing…' : 'Message Nova…'} className="min-h-11 min-w-0 grow bg-transparent text-sm text-[#e5f2fa] outline-none placeholder:text-muted"/>
        {pending ? <button type="button" onClick={stop} className="flex min-h-11 items-center gap-2 rounded-sm border border-coral/45 bg-coral/10 px-3 font-mono text-sm text-[#ff9699] hover:bg-coral/20"><Icon name="stop"/>STOP</button> : <button type="submit" disabled={!draft.trim() || disabled} className="flex min-h-11 items-center gap-2 rounded-sm bg-cyan px-3 font-mono text-sm font-bold text-ink hover:bg-[#94f3ff] disabled:bg-[#173847] disabled:text-[#a3cbd5]"><Icon name="send"/>SEND</button>}
      </div>
    </form>
  </section>
}

const suggestions = ['What can you do?', 'Write a Python function', 'Explain SQL joins']

// Development only: /?preview=Speaking holds the core in that state with a simulated sound level,
// to check the 3D core's look without a microphone.
const PREVIEW = import.meta.env.DEV
  ? (states.find(s => s.name === new URLSearchParams(location.search).get('preview'))?.name ?? null)
  : null

export default function App() {
  const [mode, setMode] = useState<'Chat' | 'Voice'>('Voice')
  const [liveState, setState] = useState<VoiceState>('Idle')
  const state = PREVIEW ?? liveState
  const [status, setStatus] = useState<Status>('connecting')
  const [now, setNow] = useState(() => new Date())
  const [items, setItems] = useState<Message[]>(loadHistory)
  const [session, setSession] = useState(1)
  const [draft, setDraft] = useState('')
  const [playing, setPlaying] = useState<number | null>(null)
  const [spokenText, setSpokenText] = useState('')
  const [toast, setToast] = useState('')
  const [latency, setLatency] = useState('—')
  const dialog = useRef<HTMLDialogElement>(null)
  const settings = useRef<HTMLButtonElement>(null)
  const audioGeneration = useRef(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const nextId = useRef(items.reduce((max, item) => Math.max(max, item.id), 0) + 1)
  // Refs so async callbacks (recorder, streaming) always see the latest values.
  const itemsRef = useRef(items)
  itemsRef.current = items
  const statusRef = useRef(status)
  statusRef.current = status
  const recorderRef = useRef<MediaRecorder | null>(null)
  const starting = useRef(false)
  const stopRequested = useRef(false)
  const discard = useRef(false)

  // Loudness for the 3D core: an analyser on the mic (listening) or on Nova's voice (speaking).
  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const levelBuf = useRef<Uint8Array<ArrayBuffer> | null>(null)
  function audioCtx() {
    if (!audioCtxRef.current) {
      try { audioCtxRef.current = new AudioContext() } catch { return null }
    }
    return audioCtxRef.current
  }
  // Call from a click/submit so the browser lets the context start.
  function wakeAudio() { audioCtx()?.resume().catch(() => {}) }
  function attachAnalyser(node: AudioNode, toSpeakers: boolean) {
    const ctx = audioCtxRef.current
    if (!ctx) return
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    node.connect(analyser)
    if (toSpeakers) analyser.connect(ctx.destination)
    analyserRef.current = analyser
    levelBuf.current = new Uint8Array(new ArrayBuffer(analyser.fftSize))
  }
  const getLevel = useCallback(() => {
    if (PREVIEW) return 0.35 + 0.3 * Math.sin(performance.now() / 140) * Math.sin(performance.now() / 410)
    const analyser = analyserRef.current
    const buf = levelBuf.current
    if (!analyser || !buf) return 0
    analyser.getByteTimeDomainData(buf)
    let sum = 0
    for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v }
    return Math.min(1, Math.sqrt(sum / buf.length) * 4)
  }, [])

  const disabled = status !== 'ready'
  const empty = !items.length && mode === 'Voice'
  const busy = state === 'Thinking' || state === 'Transcribing'

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => {
      clearInterval(timer)
      abortRef.current?.abort()
      audioGeneration.current++
      audioRef.current?.pause()
    }
  }, [])

  // Ask the backend whether the model is loaded, every 10 seconds.
  useEffect(() => {
    let alive = true
    const check = async () => {
      try {
        const res = await fetch('/api/health')
        if (alive) setStatus(res.ok ? 'ready' : 'offline')
      } catch {
        if (alive) setStatus('offline')
      }
    }
    check()
    const timer = setInterval(check, 10000)
    return () => { alive = false; clearInterval(timer) }
  }, [])
  useEffect(() => {
    if (status === 'offline') setToast('Backend offline — start the Nova server')
    else if (status === 'ready') setToast(current => current.startsWith('Backend offline') ? '' : current)
  }, [status])

  // Keep the conversation in the browser so it survives a refresh.
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.filter(item => item.text).map(({ streaming, ...item }) => item)))
  }, [items])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 5200)
    return () => clearTimeout(timer)
  }, [toast])

  function stopAudio() {
    audioGeneration.current++
    audioRef.current?.pause()
    audioRef.current = null
    analyserRef.current = null
    setPlaying(null)
  }
  function cancelRecording() {
    if (recorderRef.current) { discard.current = true; recorderRef.current.stop() }
    else if (starting.current) { discard.current = true; stopRequested.current = true }
  }
  function stop() {
    abortRef.current?.abort()
    abortRef.current = null
    cancelRecording()
    stopAudio()
    setState('Idle')
    setItems(previous => previous.map(item => item.streaming ? {...item, streaming: false} : item))
  }

  // Read a reply aloud with Piper (POST /api/speak returns a WAV).
  async function speak(item: Message) {
    if (playing === item.id) { stopAudio(); setState('Idle'); return }
    stopAudio()
    wakeAudio()
    const token = audioGeneration.current
    setPlaying(item.id)
    setSpokenText(item.text)
    setState('Speaking')
    const fail = (message?: string) => {
      if (audioGeneration.current !== token) return
      audioRef.current = null
      setPlaying(null)
      setState('Idle')
      if (message) setToast(message)
    }
    try {
      const res = await fetch('/api/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: item.text }) })
      if (!res.ok) throw new Error(`speak failed: ${res.status}`)
      const url = URL.createObjectURL(await res.blob())
      if (audioGeneration.current !== token) { URL.revokeObjectURL(url); return }
      const audio = new Audio(url)
      audioRef.current = audio
      // Route through an analyser so the core pulses with the voice. Only when the audio context
      // is running: a suspended context would play silence.
      const ctx = audioCtxRef.current
      if (ctx && ctx.state === 'running') {
        try { attachAnalyser(ctx.createMediaElementSource(audio), true) } catch { /* play without the analyser */ }
      }
      audio.onended = () => { URL.revokeObjectURL(url); fail() }
      audio.onerror = () => { URL.revokeObjectURL(url); fail('Could not play Nova’s voice.') }
      await audio.play()
    } catch (err) {
      console.error(err)
      fail('Could not play Nova’s voice. Is the backend running?')
    }
  }

  // Send a message to the model and stream the reply into the transcript.
  async function respond(text: string, via: Message['via']) {
    const clean = text.trim()
    if (statusRef.current !== 'ready' || !clean || abortRef.current) return
    wakeAudio()
    stopAudio()
    const sent: Message = { id: nextId.current++, role: 'user', via, text: clean, time: messageTime() }
    const replyId = nextId.current++
    const history = [...itemsRef.current, sent]
    setItems([...history, { id: replyId, role: 'nova', via, text: '', time: messageTime(), streaming: true }])
    setDraft('')
    setState('Thinking')

    const controller = new AbortController()
    abortRef.current = controller
    const started = performance.now()
    let reply = ''
    let finished = false
    const update = (patch: Partial<Message>) => setItems(previous => previous.map(item => item.id === replyId ? {...item, ...patch} : item))

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: via === 'Voice' ? 'voice' : 'chat',
          messages: history.filter(item => item.text).map(item => ({ role: item.role === 'nova' ? 'assistant' : 'user', content: item.text })),
        }),
        signal: controller.signal,
      })
      if (!res.ok || !res.body) throw new Error(`Backend error ${res.status}`)
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        reply += decoder.decode(value, { stream: true })
        update({ text: reply })
      }
      finished = true
      setLatency(`${((performance.now() - started) / 1000).toFixed(1)}s`)
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        reply += `${reply ? '\n\n' : ''}⚠ ${(err as Error).message || 'Could not reach the Nova backend.'}`
        update({ text: reply })
        setToast('Could not reach the Nova backend.')
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      // Drop an empty reply (stopped before the first word), otherwise just end streaming.
      setItems(previous => previous.flatMap(item => item.id !== replyId ? [item] : reply ? [{...item, text: reply, streaming: false}] : []))
    }

    if (!finished) { if (!controller.signal.aborted) setState('Idle'); return }
    if (via === 'Voice' && reply.trim()) speak({ id: replyId, role: 'nova', via, text: reply, time: '' })
    else setState('Idle')
  }

  // Microphone: record with MediaRecorder, transcribe with Whisper, then ask Nova in Voice mode.
  async function startListening() {
    if (statusRef.current !== 'ready' || starting.current || recorderRef.current) return
    stop()
    wakeAudio()
    starting.current = true
    stopRequested.current = false
    discard.current = false
    setState('Listening')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      starting.current = false
      setState('Idle')
      setToast('Microphone blocked — allow it in the browser’s address bar and try again.')
      return
    }
    starting.current = false
    const chunks: Blob[] = []
    const recorder = new MediaRecorder(stream)
    recorderRef.current = recorder
    // Mic loudness drives the core while listening (not routed to the speakers).
    let micSource: MediaStreamAudioSourceNode | null = null
    const ctx = audioCtxRef.current
    if (ctx) {
      try { micSource = ctx.createMediaStreamSource(stream); attachAnalyser(micSource, false) } catch { micSource = null }
    }
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
    recorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop())
      micSource?.disconnect()
      analyserRef.current = null
      recorderRef.current = null
      if (discard.current) { discard.current = false; return }
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
      if (blob.size < 1000) { setState('Idle'); return }
      setState('Transcribing')
      try {
        const form = new FormData()
        form.append('audio', blob, 'speech.webm')
        const res = await fetch('/api/transcribe', { method: 'POST', body: form })
        if (!res.ok) throw new Error(`transcribe failed: ${res.status}`)
        const { text } = await res.json()
        if (text?.trim()) respond(text, 'Voice')
        else { setState('Idle'); setToast('I didn’t catch that. Try again.') }
      } catch (err) {
        console.error(err)
        setState('Idle')
        setToast('Could not transcribe the recording. Is the backend running?')
      }
    }
    recorder.start()
    if (stopRequested.current) recorder.stop()
  }
  function finishListening() {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
    else if (starting.current) stopRequested.current = true
  }
  const mic = {
    onClick: () => { if (state === 'Listening') finishListening(); else startListening() },
    onHold: (active: boolean) => { if (active) startListening(); else finishListening() },
  }
  const micDisabled = disabled || busy

  return <div className="relative isolate flex min-h-dvh flex-col overflow-x-clip bg-[radial-gradient(ellipse_at_40%_52%,#0b2433_0%,#05080f_68%)]">
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle,#3de7ff25_1px,transparent_1px),repeating-linear-gradient(0deg,transparent_0px,transparent_4px,#0003_5px)] bg-size-[22px_22px,auto]"/>
    <header className="border-b border-[#1b3546] bg-[#070d18]/95">
      <div className="mx-auto grid max-w-[1680px] grid-cols-[1fr_auto] items-center gap-x-2 gap-y-3 px-3 py-2 min-[980px]:min-h-[72px] min-[980px]:grid-cols-[1fr_auto_1fr] sm:px-6 xl:px-8">
        <div className="flex min-w-0 items-center gap-2 sm:gap-4"><div className="flex items-center gap-1.5 sm:gap-2.5"><NovaMark size={34}/><h1 className="font-hud text-xl font-extrabold tracking-[.2em] text-[#ecfbff] sm:text-2xl">NOVA</h1></div><StatusChip status={status}/></div>
        <div className="col-span-2 row-start-2 mx-auto min-[980px]:col-span-1 min-[980px]:row-start-1"><ModeSwitch mode={mode} setMode={setMode}/></div>
        <div className="flex items-center justify-end gap-2 sm:gap-3 min-[980px]:col-start-3 min-[980px]:row-start-1">
          <div className="mr-1 hidden text-right font-mono text-xs leading-[1.4] text-muted min-[680px]:block"><div className="text-sm text-[#c8e4ef]">{watchTime(now)}</div><div>{now.toLocaleDateString('en-US', {month: 'short', day: '2-digit', year: 'numeric'}).toUpperCase()}</div></div>
          <button type="button" aria-label="New session" onClick={() => { stop(); setSession(value => value + 1); setItems([]); setDraft(''); setLatency('—') }} className={ghost}><Icon name="plus"/><span className={`${mono} hidden min-[520px]:inline`}>NEW SESSION</span></button>
          <button type="button" ref={settings} aria-label="Settings" className={`${ghost} size-11 p-0`} onClick={() => dialog.current?.showModal()}><Icon name="settings" size={20}/></button>
        </div>
      </div>
    </header>
    <main className="mx-auto flex w-full max-w-[1680px] grow flex-col px-3 sm:px-6 xl:px-8">
      <div className={`${small} flex min-h-12 items-center justify-between gap-2 text-muted`}><div className="flex items-center gap-2"><span className="text-cyan">//</span><span>PERSONAL AI CONSOLE</span></div><span className="text-right">SESSION <span className="text-cyan">/ {String(session).padStart(2, '0')}</span></span></div>
      <div className={`grid grow gap-4 ${mode === 'Voice' && !empty ? 'lg:grid-cols-[minmax(0,1.13fr)_minmax(0,1fr)]' : ''} lg:min-h-[720px] lg:h-[calc(100dvh-158px)]`}>
        {mode === 'Voice' && <VoicePanel state={state} empty={empty} mic={mic} disabled={micDisabled} stop={stop} spokenText={spokenText} latency={latency} getLevel={getLevel} suggestions={<div className="flex flex-wrap justify-center gap-2">{suggestions.map(text => <button type="button" key={text} disabled={disabled || busy} className={`${ghost} disabled:cursor-not-allowed`} onClick={() => respond(text, 'Chat')}>{text}</button>)}</div>}/>}
        {!empty && <Transcript items={items} draft={draft} setDraft={setDraft} submit={event => { event.preventDefault(); if (!abortRef.current && !busy) respond(draft, mode) }} stop={stop} mic={mic.onClick} micDisabled={micDisabled} disabled={disabled} mode={mode} state={state} playing={playing} listen={speak}/>}
      </div>
      <footer className={`${small} flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1 pb-1 text-muted max-md:pb-36 max-md:pt-3`}><span className="flex items-center gap-2"><span className={`size-1.5 rounded-full ${status === 'ready' ? 'bg-[#3fb950] shadow-[0_0_7px_#3fb950]' : status === 'connecting' ? 'bg-[#ffce7b]' : 'bg-coral'}`}/> SYS // {status === 'ready' ? 'ONLINE' : status.toUpperCase()} <span className="text-edge">|</span> LOCAL MODELS</span><span>MODE: <span className="text-cyan">{mode}</span> <span className="mx-2 text-edge">|</span> NOVA CONSOLE v1.0</span></footer>
    </main>
    {mode === 'Voice' && <div className="fixed bottom-7 left-1/2 z-30 -translate-x-1/2 md:hidden"><MicButton state={state} disabled={micDisabled} {...mic}/></div>}
    <dialog ref={dialog} aria-labelledby="settings-title" onClose={() => settings.current?.focus()} className="m-auto w-[calc(100%-32px)] max-w-md rounded-md border border-cyan/40 bg-[#0c1725] p-5 text-[#e5f2fa] shadow-[0_0_45px_#3de7ff26] backdrop:bg-ink/80">
      <div className="mb-3 flex items-center justify-between gap-2"><h2 id="settings-title" className="font-hud text-sm tracking-[.16em] text-cyan">CONSOLE SETTINGS</h2><button type="button" className={`${ghost} size-11 p-0`} aria-label="Close settings" onClick={() => dialog.current?.close()}><Icon name="close"/></button></div>
      <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 font-mono text-sm">
        <dt className="text-muted">BACKEND</dt><dd className={status === 'ready' ? 'text-[#7ae489]' : 'text-[#ff8589]'}>{status === 'ready' ? 'online · 127.0.0.1:8000' : status}</dd>
        <dt className="text-muted">MODEL</dt><dd>nova.gguf · Qwen3-1.7B LoRA · q8_0</dd>
        <dt className="text-muted">VOICE</dt><dd>Piper · en_US-lessac-medium</dd>
        <dt className="text-muted">STT</dt><dd>Whisper base · int8</dd>
      </dl>
      <p className="mb-4 text-sm leading-relaxed text-muted">Everything runs on this PC. Conversation history is saved in this browser.</p>
      <button type="button" className={`${ghost} w-full border-coral/40 text-[#ff9ca0] hover:border-coral hover:bg-coral/10 hover:text-[#ffb3b6]`} onClick={() => { stop(); setItems([]); setLatency('—'); dialog.current?.close() }}>CLEAR CONVERSATION HISTORY</button>
    </dialog>
    {toast && <div role="alert" className="fixed right-3 bottom-5 left-3 z-40 flex w-auto items-center gap-3 rounded-md border border-coral/55 bg-[#291722] px-3 text-sm text-[#ff9ca0] shadow-[0_0_24px_#ff5a5f26] sm:right-8 sm:left-auto"><Icon name="alert" size={19}/><span className="grow">{toast}</span><button type="button" aria-label="Dismiss alert" onClick={() => setToast('')} className="grid size-11 place-items-center"><Icon name="close"/></button></div>}
  </div>
}
