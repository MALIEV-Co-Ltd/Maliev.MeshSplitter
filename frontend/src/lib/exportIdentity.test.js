import { describe, it, expect } from 'vitest'
import { exportIdempotencyKey, planeCutIdentity } from './exportIdentity'

const meshInfo = {
  filename: 'part.stl',
  faces: 1200,
  verts: 620,
  volume: 123456.789,
  bounds: { min: { x: -10, y: -10, z: 0 }, max: { x: 10, y: 10, z: 40 } },
}

const base = {
  meshInfo,
  scaleFactor: 1,
  buildVolume: [250, 250, 250],
  connectorConfig: { type: 'Mortise & Tenon', depth: 5, clearance: 0.3, perFace: 1, tenonWidth: 6, tenonThickness: 4 },
}

describe('exportIdempotencyKey', () => {
  it('is stable for identical mesh + settings (one credit across repeat downloads)', () => {
    expect(exportIdempotencyKey(base)).toBe(exportIdempotencyKey({ ...base }))
  })

  it('changes when the build volume changes (re-charge a different output)', () => {
    expect(exportIdempotencyKey(base)).not.toBe(
      exportIdempotencyKey({ ...base, buildVolume: [200, 250, 250] }),
    )
  })

  it('changes when the connector configuration changes', () => {
    expect(exportIdempotencyKey(base)).not.toBe(
      exportIdempotencyKey({ ...base, connectorConfig: { ...base.connectorConfig, tenonWidth: 8 } }),
    )
    expect(exportIdempotencyKey(base)).not.toBe(
      exportIdempotencyKey({ ...base, connectorConfig: { type: 'Dowel', depth: 5, clearance: 0.3, perFace: 1, diameter: 6 } }),
    )
    expect(exportIdempotencyKey(base)).not.toBe(
      exportIdempotencyKey({ ...base, connectorConfig: { type: 'None' } }),
    )
  })

  it('changes when the scale changes (scaled output differs)', () => {
    expect(exportIdempotencyKey(base)).not.toBe(exportIdempotencyKey({ ...base, scaleFactor: 2 }))
  })

  it('changes for a different mesh even with the same filename', () => {
    const other = { ...meshInfo, faces: 1300, verts: 700 }
    expect(exportIdempotencyKey(base)).not.toBe(exportIdempotencyKey({ ...base, meshInfo: other }))
  })

  it('treats every "None" connector the same regardless of leftover params', () => {
    expect(exportIdempotencyKey({ ...base, connectorConfig: { type: 'None' } })).toBe(
      exportIdempotencyKey({ ...base, connectorConfig: { type: 'None', depth: 9, diameter: 3 } }),
    )
  })

  it('keys a plane-cut package by every applied plane and target part', () => {
    const first = { normal: [0, 0, 1], distance: 25 }
    const second = { normal: [1, 0, 0], distance: 12 }
    function key(plane, target, next) {
      const start = planeCutIdentity('', null, plane)
      const cutIdentity = planeCutIdentity(start, target, next)
      return exportIdempotencyKey({ ...base, splitOptions: { mode: 'plane', cutIdentity } })
    }
    expect(key(first, 0, second)).toBe(key(first, 0, { ...second, distance: second.distance + 1e-14 }))
    expect(key(first, 0, second)).not.toBe(key(first, 1, second))
    expect(key(first, 0, second)).not.toBe(key({ ...first, distance: 20 }, 0, second))
    expect(key(first, 0, second)).not.toBe(key(first, 0, { ...second, normal: [0, 1, 0] }))
    expect(exportIdempotencyKey(base)).toMatch(/::split:build-volume$/)
    expect(exportIdempotencyKey({ ...base, splitOptions: { mode: 'color', boundaryId: 'b' } })).toMatch(/::split:color,b,topology$/)
  })

  it('charges distinct selected feature boundaries as distinct printable outputs', () => {
    const feature = { mode: 'feature', boundaryId: 'feature-loop-a', method: 'topology' }
    expect(exportIdempotencyKey({ ...base, splitOptions: feature })).not.toBe(
      exportIdempotencyKey({ ...base, splitOptions: { ...feature, boundaryId: 'feature-loop-b' } }),
    )
  })
})
