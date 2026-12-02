import {
  ACESFilmicToneMapping, AmbientLight, CanvasTexture, DirectionalLight, Group, HemisphereLight, DoubleSide, PMREMGenerator,
  Mesh, OrthographicCamera, PCFShadowMap, PlaneGeometry, Scene, ShadowMaterial,
  Vector3, WebGLRenderer, MeshBasicMaterial,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { gunzipSync } from 'three/addons/libs/fflate.module.js'
import modelUrl from '../assets/trefoil-parts.glb.gz?url&no-inline'

// Indexed, quantized glTF of the four exported STLs. Geometry and materials
// are shared by the hero and chapter studies; only transforms vary per view.
let modelPromise
async function loadKnot() {
  const response = await fetch(modelUrl)
  if (!response.ok) throw new Error('Unable to load the sample model')
  const bytes = new Uint8Array(await response.arrayBuffer())
  const glb = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes
  const { scene } = await new GLTFLoader().parseAsync(glb.buffer, '')
  return scene
}
function getKnot() {
  modelPromise ??= loadKnot().catch(error => { modelPromise = null; throw error })
  return modelPromise
}

const offsets = [
  [-0.36, 0.04, 0.24], [-0.35, 0.10, -0.19], [0.34, 0.10, -0.17], [0.38, 0.03, 0.22],
]
const defaultViews = {
  hero: [0.61, 1.11], cut: [0.73, 0.99], inspect: [-0.82, 0.73], join: [0.21, 1.15],
}

function addLight(scene, color, power, x, y, z) {
  const light = new DirectionalLight(color, power)
  light.position.set(x, y, z)
  scene.add(light)
  return light
}

export async function createTrefoilScene(canvas, phase) {
  const source = await getKnot()
  const hero = phase === 'hero'
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setClearColor(0, 0)
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, hero ? 1.65 : 1.15))
  renderer.shadowMap.enabled = hero
  renderer.shadowMap.type = PCFShadowMap
  const scene = new Scene()
  const knot = new Group()
  const pieces = source.children.map(node => node.clone(true))
  knot.add(...pieces)
  scene.add(knot)
  const studyMaterials = []
  if (phase === 'inspect') {
    pieces.slice(1).forEach(piece => piece.traverse(node => {
      if (!node.isMesh) return
      node.material = node.material.clone()
      node.material.transparent = true
      node.material.opacity = 0.13
      node.material.depthWrite = false
      studyMaterials.push(node.material)
    }))
  }
  let environment
  if (hero) {
    const room = new RoomEnvironment()
    const generator = new PMREMGenerator(renderer)
    environment = generator.fromScene(room, 0.045, 0.1, 40, { size: 64 })
    scene.environment = environment.texture
    scene.environmentIntensity = 0.45
    room.dispose()
    generator.dispose()
  }
  for (const piece of pieces) {
    piece.traverse(node => {
      if (!node.isMesh) return
      node.castShadow = true
      node.receiveShadow = true
    })
  }
  scene.add(new HemisphereLight(0xfff7ff, 0x685872, hero ? 0.63 : 1.25))
  scene.add(new AmbientLight(0xf3e7fe, 0.16))
  const key = addLight(scene, 0xfff4e9, hero ? 1.25 : 1.82, -2.8, 4.1, 3.2)
  addLight(scene, 0xe9ddff, 0.76, 2.5, 1.5, -2.5)
  addLight(scene, 0xffddd3, 0.4, 3.2, 0.9, 2.4)
  key.castShadow = hero
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 0.1, far: 12 })
  key.shadow.normalBias = 0.01
  key.shadow.bias = -0.0003
  key.shadow.radius = 3

  const plane = new PlaneGeometry(1, 1)
  const shadowMaterial = new ShadowMaterial({ opacity: 0.014, depthWrite: false })
  const floor = new Mesh(plane, shadowMaterial)
  floor.rotation.x = -Math.PI / 2
  floor.scale.setScalar(12)
  floor.position.y = -0.56
  floor.receiveShadow = true
  scene.add(floor)
  // A broad studio fill shadow softens the directional contact at the floor.
  const swatch = document.createElement('canvas')
  swatch.width = swatch.height = 96
  const ctx = swatch.getContext('2d')
  const fade = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
  fade.addColorStop(0, 'rgba(59, 37, 77, .34)')
  fade.addColorStop(0.48, 'rgba(72, 48, 90, .17)')
  fade.addColorStop(1, 'rgba(72, 48, 90, 0)')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 96, 96)
  const shadeMap = new CanvasTexture(swatch)
  const fillShade = new MeshBasicMaterial({ map: shadeMap, transparent: true, depthWrite: false })
  const shade = new Mesh(plane, fillShade)
  shade.rotation.x = -Math.PI / 2
  shade.position.y = -0.555
  shade.scale.set(3.05, 2.6, 1)
  scene.add(shade)

  let section
  if (phase === 'cut') {
    const material = new MeshBasicMaterial({ color: 0xf4ac85, transparent: true, opacity: 0.38, side: DoubleSide, depthWrite: false })
    section = new Mesh(plane, material)
    section.rotation.y = Math.PI / 2
    section.scale.set(2.25, 1.25, 1)
    scene.add(section)
    studyMaterials.push(material)
  }

  const [startYaw, startPitch] = defaultViews[phase] || defaultViews.hero
  let yaw = startYaw, pitch = startPitch
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.05, 24)
  const target = new Vector3(0, -0.015, 0)
  function resize(width, height) {
    const aspect = width / height
    const h = Math.max(1.39, 1.60 / aspect)
    Object.assign(camera, { left: -h * aspect, right: h * aspect, top: h * 1.13, bottom: -h * 0.87 })
    camera.updateProjectionMatrix()
    renderer.setSize(width, height, false)
  }
  function render(separation, turn) {
    if (section) section.visible = separation > 0.03 && separation < 0.52
    pieces.forEach((piece, i) => {
      const [x, y, z] = offsets[i]
      piece.position.set(x * separation, y * separation, z * separation)
      piece.rotation.set((i % 2 ? -0.09 : 0.07) * separation, Math.sign(x) * 0.13 * separation, Math.sign(x) * 0.04 * separation)
    })
    const angle = yaw + turn
    camera.position.set(6 * Math.sin(angle) * Math.cos(pitch), 6 * Math.sin(pitch), 6 * Math.cos(angle) * Math.cos(pitch))
    camera.lookAt(target)
    renderer.render(scene, camera)
  }
  function orbit(dx, dy) {
    yaw -= dx
    pitch = Math.max(-1.42, Math.min(1.42, pitch + dy))
  }
  function reset() { yaw = startYaw; pitch = startPitch }
  function dispose() {
    key.shadow.dispose()
    environment?.dispose()
    studyMaterials.forEach(material => material.dispose())
    shadeMap.dispose()
    fillShade.dispose()
    shadowMaterial.dispose()
    plane.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
  return { resize, render, orbit, reset, dispose }
}

export function trefoilPose(seconds, phase) {
  const cycle = (seconds / 9.5 + ({ hero: 0, cut: 0.08, inspect: 0.35, join: 0.54 }[phase] || 0)) % 1
  const spread = Math.max(0, Math.min(1, (0.5 - 0.5 * Math.cos(cycle * Math.PI * 2) - 0.09) / 0.8))
  return { separation: spread * spread * (3 - 2 * spread), turn: 0.13 * Math.sin(cycle * Math.PI * 2) }
}
