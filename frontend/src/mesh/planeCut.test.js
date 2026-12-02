import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { describe, expect, it } from 'vitest'
import { computeVolume, isWatertightAuthoritative, prepareExportChunks, splitMeshByPlane } from './meshProcessor'

describe('free plane cuts', () => {
  it('caps an offset diagonal cut through a curved sculpture and conserves its volume', async () => {
    const sculpture = new THREE.TorusKnotGeometry(36, 8, 120, 12)
    const normal = new THREE.Vector3(1, 2, 3).normalize()
    const distance = 7.25
    const parts = await splitMeshByPlane(sculpture, { normal: normal.toArray(), distance })
    expect(parts.length).toBeGreaterThanOrEqual(2)
    let positive = false
    let negative = false
    for (const part of parts) {
      const position = part.geometry.attributes.position
      const heights = Array.from({ length: position.count }, (_, i) =>
        new THREE.Vector3().fromBufferAttribute(position, i).dot(normal) - distance)
      expect(Math.min(...heights) >= -1e-4 || Math.max(...heights) <= 1e-4).toBe(true)
      expect(heights.filter(h => Math.abs(h) < 1e-4).length).toBeGreaterThanOrEqual(3)
      positive ||= Math.max(...heights) > 1
      negative ||= Math.min(...heights) < -1
      expect(await isWatertightAuthoritative(part.geometry)).toBe(true)
    }
    expect(positive && negative).toBe(true)
    expect(parts.reduce((sum, p) => sum + p.volume, 0) / computeVolume(sculpture)).toBeCloseTo(1, 5)
    const { exportable, failed } = await prepareExportChunks(parts)
    expect(exportable).toHaveLength(parts.length)
    expect(failed).toHaveLength(0)
  })

  it('keeps an enclosed void with its shell and exports a detached ornament separately', async () => {
    const shell = new THREE.BoxGeometry(30, 30, 30)
    const cavity = new THREE.BoxGeometry(8, 8, 8)
    const indices = cavity.index.array
    for (let i = 0; i < indices.length; i += 3) {
      [indices[i], indices[i + 1]] = [indices[i + 1], indices[i]]
    }
    const hollow = mergeGeometries([shell, cavity, new THREE.BoxGeometry(4, 4, 4).translate(-25, 0, 0)])
    const pieces = await splitMeshByPlane(hollow, { normal: [1, 0, 0], distance: 8 })
    expect(pieces).toHaveLength(3)
    expect(pieces.some(p => Math.abs(p.volume - 64) < 1e-8)).toBe(true)
    for (const piece of pieces) expect(await isWatertightAuthoritative(piece.geometry)).toBe(true)
    expect(pieces.reduce((sum, p) => sum + p.volume, 0)).toBeCloseTo(30 ** 3 - 8 ** 3 + 64)
    expect(pieces.reduce((sum, p) => sum + computeVolume(p.geometry), 0)).toBeCloseTo(30 ** 3 - 8 ** 3 + 64)
  })

  it('rejects a plane in the gap between disconnected bodies', async () => {
    const bodies = mergeGeometries([
      new THREE.BoxGeometry(8, 8, 8).translate(-10, 0, 0),
      new THREE.BoxGeometry(8, 8, 8).translate(10, 0, 0),
    ])
    await expect(splitMeshByPlane(bodies, { normal: [1, 0, 0], distance: 0 })).rejects.toThrow(/through the model/)
  })

  it.each([5, 20])('rejects a tangent or off-model cut at %s mm', async distance => {
    await expect(splitMeshByPlane(new THREE.BoxGeometry(10, 10, 10), { normal: [1, 0, 0], distance }))
      .rejects.toThrow(/through the model/)
  })
})
