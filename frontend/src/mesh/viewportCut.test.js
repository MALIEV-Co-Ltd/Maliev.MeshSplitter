import { describe, expect, it } from 'vitest'
import { BoxGeometry, Group, Mesh, PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three'
import { planeFromViewportStroke } from './viewportCut'

function view(position = [7, 9, 8]) {
  const camera = new PerspectiveCamera(48, 1.7, 0.1, 200)
  camera.up.set(0, 0, 1)
  camera.position.set(...position)
  camera.lookAt(1, 0, 2)
  camera.updateMatrixWorld()
  return camera
}

describe('drawing a cut in the current camera view', () => {
  it('places the plane through both endpoint rays and the scaled model surface independent of drawing direction', () => {
    const camera = view()
    const model = new Mesh(new BoxGeometry(2, 3, 4))
    model.scale.setScalar(1.5)
    model.position.set(1, 0, 2)
    model.updateMatrixWorld()
    const start = new Vector2(-0.47, 0.38)
    const end = new Vector2(0.57, -0.18)
    const result = planeFromViewportStroke(camera, [model], start, end)
    const reversed = planeFromViewportStroke(camera, [model], end, start)
    const normal = new Vector3(...result.normal)
    expect(normal.length()).toBeCloseTo(1)
    expect(normal.z).toBeGreaterThan(0)
    expect(new Vector3(...reversed.normal).distanceTo(normal)).toBeLessThan(1e-8)
    for (const pixel of [start, end]) {
      const point = new Vector3(pixel.x, pixel.y, 0.72).unproject(camera)
      expect(normal.dot(point)).toBeCloseTo(result.distance, 8)
    }
    const anchor = new Vector3().copy(result.anchor)
    expect(normal.dot(anchor)).toBeCloseTo(result.distance, 8)
    const centerRay = new Raycaster()
    centerRay.setFromCamera(start.clone().lerp(end, 0.5), camera)
    expect(centerRay.intersectObject(model)[0].point.distanceTo(anchor)).toBeLessThan(1e-8)
  })

  it('finds a narrow off-center target under a stroke with both endpoints and midpoint in empty space', () => {
    const camera = new PerspectiveCamera(45, 1, 0.1, 100)
    camera.position.z = 12
    camera.updateMatrixWorld()
    const group = new Group()
    group.scale.setScalar(2)
    const tip = new Mesh(new BoxGeometry(0.05, 0.5, 0.25))
    tip.position.x = -1.1
    group.add(tip)
    group.updateMatrixWorld(true)
    const end = new Vector2(0.9, 0)
    const hit = planeFromViewportStroke(camera, [tip], new Vector2(-0.9, 0), end)
    expect(hit.anchor.x).toBeCloseTo(-2.2, 0)
    expect(Math.abs(hit.anchor.y)).toBeLessThan(1e-7)
    expect(planeFromViewportStroke(camera, [tip], new Vector2(0.1, 0), end)).toBeNull()
    expect(planeFromViewportStroke(camera, [tip], end, end)).toBeNull()
  })
})
