import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AdPlacement from '../AdPlacement.vue'

const example = {
  sponsor: 'Example manufacturer', url: 'https://example.test/printers',
  en: { headline: 'Sample printer', action: 'See the printer' },
  th: { headline: 'เครื่องพิมพ์ตัวอย่าง', action: 'ดูเครื่องพิมพ์' },
}
function slot(placement, locale, inventory) {
  return mount(AdPlacement, { props: { placement, locale, ...(inventory && { inventory }) } })
}
describe('sponsorship placements', () => {
  it.each(['after-walkthrough', 'below-parts'])('collapses the empty %s placement', name => {
    expect(slot(name, 'en').find('aside').exists()).toBe(false)
  })
  it('labels a localized sponsor and keeps the workspace open when its link is followed', () => {
    const wrapper = slot('below-parts', 'th', { 'below-parts': example })
    expect(wrapper.get('aside').attributes('aria-label')).toBe('โฆษณา')
    expect(wrapper.text()).toContain('Example manufacturer')
    const link = wrapper.get('a')
    expect(link.text()).toContain('เครื่องพิมพ์ตัวอย่าง')
    expect(link.attributes()).toMatchObject({ href: example.url, target: '_blank' })
    expect(link.attributes('rel')).toContain('sponsored')
  })
  it('collapses an untranslated or invalid placement', () => {
    expect(slot('below-parts', 'th', { 'below-parts': { ...example, th: undefined } }).find('a').exists()).toBe(false)
    expect(slot('below-parts', 'en', { 'below-parts': { ...example, url: 'about:blank' } }).find('a').exists()).toBe(false)
  })
})
