import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

// Nova's 3D "voice core": a glowing sphere inside a liquid wireframe shell, three orbit rings and
// a particle halo. Each state has its own colour and motion, and getLevel() (0..1, from the mic
// while listening or from Nova's voice while speaking) makes the shell ripple with the sound.

export type CoreState = 'Idle' | 'Listening' | 'Transcribing' | 'Thinking' | 'Speaking'

type Look = { color: string; spin: number; ripple: number; glow: number; ringSpeed: number; orbit: number }
const LOOKS: Record<CoreState, Look> = {
  Idle: { color: '#3de7ff', spin: 0.08, ripple: 0.05, glow: 0.7, ringSpeed: 0.15, orbit: 0.2 },
  Listening: { color: '#ff5a5f', spin: 0.12, ripple: 0.12, glow: 1.0, ringSpeed: 0.3, orbit: 0.35 },
  Transcribing: { color: '#3de7ff', spin: 0.5, ripple: 0.08, glow: 0.9, ringSpeed: 2.2, orbit: 1.2 },
  Thinking: { color: '#8da5ff', spin: 0.25, ripple: 0.1, glow: 0.85, ringSpeed: 0.8, orbit: 2.0 },
  Speaking: { color: '#74f5ff', spin: 0.15, ripple: 0.16, glow: 1.15, ringSpeed: 0.45, orbit: 0.5 },
}

// Vertex displacement on the GPU: layered sine "noise" plus the audio level.
const shellVertex = /* glsl */ `
  uniform float uTime;
  uniform float uRipple;
  uniform float uLevel;
  varying float vDisp;
  float wave(vec3 p, float t) {
    return sin(p.x * 3.1 + t * 1.3) * sin(p.y * 2.7 - t * 1.1) * sin(p.z * 3.4 + t * 0.9)
         + 0.5 * sin(p.x * 6.3 - t * 2.1 + p.y * 4.0) * sin(p.z * 5.7 + t * 1.7);
  }
  void main() {
    vec3 n = normalize(position);
    float d = wave(n, uTime) * (uRipple + uLevel * 0.45);
    vDisp = d;
    vec3 p = position + n * d;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`
const shellFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uGlow;
  varying float vDisp;
  void main() {
    float a = 0.35 + clamp(vDisp * 2.5, 0.0, 0.6);
    gl_FragColor = vec4(uColor * uGlow * (0.8 + vDisp * 2.0), a);
  }
`
// Inner sphere: dark centre with a bright rim (fresnel), like a lit glass ball.
const coreVertex = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`
const coreFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uGlow;
  uniform float uLevel;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float rim = pow(1.0 - max(dot(vNormal, vView), 0.0), 2.2);
    vec3 base = vec3(0.02, 0.07, 0.11);
    vec3 col = base + uColor * (rim * (1.1 + uLevel) * uGlow + 0.08 + uLevel * 0.35);
    gl_FragColor = vec4(col, 1.0);
  }
`

function webglAvailable() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

export default function Core3D({ state, getLevel, className, fallback, label }: {
  state: CoreState
  getLevel: () => number
  className?: string
  fallback: React.ReactNode
  label: string
}) {
  const mount = useRef<HTMLDivElement>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const levelRef = useRef(getLevel)
  levelRef.current = getLevel
  const [supported] = useState(webglAvailable)

  useEffect(() => {
    const el = mount.current
    if (!el || !supported) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setClearColor(0x000000, 0)
    el.appendChild(renderer.domElement)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100)
    camera.position.set(0, 0, 6.2)
    const root = new THREE.Group()
    root.rotation.x = 0.35
    scene.add(root)

    const color = new THREE.Color(LOOKS.Idle.color)
    const shared = { uColor: { value: color }, uGlow: { value: LOOKS.Idle.glow }, uLevel: { value: 0 } }

    // Inner glowing sphere
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(1, 64, 64),
      new THREE.ShaderMaterial({ uniforms: shared, vertexShader: coreVertex, fragmentShader: coreFragment }),
    )
    root.add(core)

    // Liquid wireframe shell
    const shellUniforms = { ...shared, uTime: { value: 0 }, uRipple: { value: LOOKS.Idle.ripple } }
    const shell = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.32, 12),
      new THREE.ShaderMaterial({
        uniforms: shellUniforms, vertexShader: shellVertex, fragmentShader: shellFragment,
        wireframe: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    )
    root.add(shell)

    // Orbit rings with a bright "satellite" each
    const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
    const rings = [1.75, 2.0, 2.25].map((r, i) => {
      const g = new THREE.Group()
      g.add(new THREE.Mesh(new THREE.TorusGeometry(r, 0.006 + i * 0.002, 6, 160), ringMat))
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 12), dotMat)
      dot.position.set(r, 0, 0)
      g.add(dot)
      g.rotation.set([1.2, 0.4, -0.7][i], [0.3, -0.9, 0.6][i], 0)
      root.add(g)
      return g
    })

    // Particle halo
    const COUNT = 700
    const pos = new Float32Array(COUNT * 3)
    const seeds = new Float32Array(COUNT * 3)
    for (let i = 0; i < COUNT; i++) {
      seeds[i * 3] = Math.random() * Math.PI * 2 // angle
      seeds[i * 3 + 1] = 1.55 + Math.random() * 0.9 // radius
      seeds[i * 3 + 2] = (Math.random() - 0.5) * 0.9 // height
    }
    const pGeo = new THREE.BufferGeometry()
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const pMat = new THREE.PointsMaterial({ color, size: 0.025, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })
    const particles = new THREE.Points(pGeo, pMat)
    root.add(particles)

    const resize = () => {
      const w = el.clientWidth || 1
      const h = el.clientHeight || 1
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    resize()

    // Smoothly animate towards the current state's look.
    const cur = { ...LOOKS.Idle }
    const target = new THREE.Color()
    let level = 0
    let orbitAngle = 0
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05) * (reduced ? 0.25 : 1)
      last = now
      const look = LOOKS[stateRef.current]
      const k = 1 - Math.exp(-dt * 4)
      cur.spin += (look.spin - cur.spin) * k
      cur.ripple += (look.ripple - cur.ripple) * k
      cur.glow += (look.glow - cur.glow) * k
      cur.ringSpeed += (look.ringSpeed - cur.ringSpeed) * k
      cur.orbit += (look.orbit - cur.orbit) * k
      target.set(look.color)
      color.lerp(target, k)

      const raw = stateRef.current === 'Listening' || stateRef.current === 'Speaking' ? levelRef.current() : 0
      level += (raw - level) * (raw > level ? 0.5 : 0.12) // fast attack, slow release
      const breathe = 1 + Math.sin(now / 1000 * 1.6) * 0.015

      shellUniforms.uTime.value += dt * (1 + level * 2)
      shellUniforms.uRipple.value = cur.ripple
      shared.uGlow.value = cur.glow * breathe
      shared.uLevel.value = level

      root.rotation.y += dt * cur.spin
      core.scale.setScalar(breathe + level * 0.08)
      rings.forEach((g, i) => { g.rotation.z += dt * cur.ringSpeed * (i % 2 ? -1 : 1) * (1 + i * 0.3) })
      ringMat.opacity = 0.35 + cur.glow * 0.25

      orbitAngle += dt * cur.orbit
      for (let i = 0; i < COUNT; i++) {
        const a = seeds[i * 3] + orbitAngle * (0.6 + (i % 7) * 0.08)
        const r = seeds[i * 3 + 1] + level * 0.35 * Math.sin(i + now / 300)
        pos[i * 3] = Math.cos(a) * r
        pos[i * 3 + 1] = seeds[i * 3 + 2] * (1 + level)
        pos[i * 3 + 2] = Math.sin(a) * r
      }
      pGeo.attributes.position.needsUpdate = true

      renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        const mat = m.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else mat?.dispose()
      })
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [supported])

  if (!supported) return <>{fallback}</>
  return <div ref={mount} role="img" aria-label={label} className={className} />
}
