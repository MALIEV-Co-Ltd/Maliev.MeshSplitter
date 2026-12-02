import { Plane, Raycaster, Vector2, Vector3 } from 'three'

// In a perspective view a screen line defines a plane through the camera and
// both endpoint rays. Coordinates use the displayed model's world millimetres.
export function planeFromViewportStroke(camera, meshes, start, end) {
  const stroke = new Vector2().subVectors(end, start)
  if (!meshes.length || stroke.lengthSq() < 1e-12) return null
  camera.updateMatrixWorld()
  const eye = camera.getWorldPosition(new Vector3())
  const startRay = new Vector3(start.x, start.y, 0).unproject(camera).sub(eye)
  const endRay = new Vector3(end.x, end.y, 0).unproject(camera).sub(eye)
  const normal = startRay.cross(endRay).normalize()
  // Either normal defines the same solid cut. Keep the displayed angles
  // consistent when the same stroke is drawn in the opposite direction.
  const firstAxis = [normal.z, normal.y, normal.x].find(value => Math.abs(value) > 1e-10)
  if (firstAxis < 0) normal.negate()
  const plane = new Plane().setFromNormalAndCoplanarPoint(normal, eye)
  const midpoint = start.clone().lerp(end, 0.5)
  const raycaster = new Raycaster()
  raycaster.setFromCamera(midpoint, camera)
  meshes.forEach(mesh => mesh.updateWorldMatrix(true, false))
  const depthScale = raycaster.ray.direction.dot(camera.getWorldDirection(new Vector3()))
  raycaster.near = camera.near / depthScale
  raycaster.far = camera.far / depthScale
  const centerOnScreen = Math.abs(midpoint.x) <= 1 && Math.abs(midpoint.y) <= 1
  const centerHit = centerOnScreen ? raycaster.intersectObjects(meshes, false)[0] : null
  const anchor = centerHit?.point || findStrokeCrossing(camera, meshes, start, stroke, plane)
  if (!anchor) return null
  return { normal: normal.toArray(), distance: normal.dot(anchor), anchor: { x: anchor.x, y: anchor.y, z: anchor.z } }
}

// A stroke can cross a thin finger or a fold even when its midpoint lands in
// empty space. Intersect the plane with triangle edges and keep the crossing
// closest to the stroke midpoint. This checks the finite stroke in one pass.
function findStrokeCrossing(camera, meshes, start, stroke, plane) {
  const a = new Vector3(), b = new Vector3(), c = new Vector3()
  const world = new Vector3(), projected = new Vector3()
  const lengthSquared = stroke.lengthSq()
  let anchor = null
  let best = Infinity
  let bestDepth = Infinity

  for (const mesh of meshes) {
    const geometry = mesh.geometry
    const positions = geometry.getAttribute('position')
    const indices = geometry.index
    const localPlane = plane.clone().applyMatrix4(mesh.matrixWorld.clone().invert())
    if (geometry.boundingBox && !localPlane.intersectsBox(geometry.boundingBox)) continue

    function considerEdge(from, to, d0, d1) {
      if (d0 * d1 > 0 || d0 === d1) return
      world.lerpVectors(from, to, d0 / (d0 - d1)).applyMatrix4(mesh.matrixWorld)
      projected.copy(world).project(camera)
      if (Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1 || Math.abs(projected.z) > 1) return
      const t = ((projected.x - start.x) * stroke.x + (projected.y - start.y) * stroke.y) / lengthSquared
      if (t < 0 || t > 1) return
      const delta = Math.abs(t - 0.5)
      if (delta < best || (delta === best && projected.z < bestDepth)) {
        anchor ??= new Vector3()
        anchor.copy(world)
        best = delta
        bestDepth = projected.z
      }
    }

    const count = indices?.count ?? positions.count
    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(positions, indices ? indices.getX(i) : i)
      b.fromBufferAttribute(positions, indices ? indices.getX(i + 1) : i + 1)
      c.fromBufferAttribute(positions, indices ? indices.getX(i + 2) : i + 2)
      const da = localPlane.distanceToPoint(a)
      const db = localPlane.distanceToPoint(b)
      const dc = localPlane.distanceToPoint(c)
      if ((da > 0 && db > 0 && dc > 0) || (da < 0 && db < 0 && dc < 0)) continue
      considerEdge(a, b, da, db)
      considerEdge(b, c, db, dc)
      considerEdge(c, a, dc, da)
    }
  }
  return anchor
}
