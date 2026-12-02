import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import MobileActionBar from '../MobileActionBar.vue'

describe('MobileActionBar', () => {
  it('disables split when canSplit is false', () => {
    const wrapper = mount(MobileActionBar, { props: { canSplit: false, hasChunks: false } })
    expect(wrapper.find('[data-testid="bar-split"]').attributes('disabled')).toBeDefined()
  })

  it('disables export when there are no chunks', () => {
    const wrapper = mount(MobileActionBar, { props: { canSplit: true, hasChunks: false } })
    expect(wrapper.find('[data-testid="bar-export"]').attributes('disabled')).toBeDefined()
  })

  it('emits split and export-package on click', async () => {
    const wrapper = mount(MobileActionBar, { props: { canSplit: true, hasChunks: true } })
    await wrapper.find('[data-testid="bar-split"]').trigger('click')
    await wrapper.find('[data-testid="bar-export"]').trigger('click')
    expect(wrapper.emitted('split')).toBeTruthy()
    expect(wrapper.emitted('export-package')).toBeTruthy()
  })

  it('reports an in-progress download on the export button and keeps both actions disabled', () => {
    const wrapper = mount(MobileActionBar, { props: { canSplit: true, hasChunks: true, loading: true, exporting: true } })
    const split = wrapper.get('[data-testid="bar-split"]')
    const download = wrapper.get('[data-testid="bar-export"]')
    expect(split.text()).toBe('Split')
    expect(split.element.disabled).toBe(true)
    expect(download.text()).toBe('Preparing package…')
    expect(download.element.disabled).toBe(true)
  })

  it('shows a failed download at the action bar', () => {
    const wrapper = mount(MobileActionBar, { props: { hasChunks: true, error: 'Could not create the package' } })
    expect(wrapper.get('[role="alert"]').text()).toBe('Could not create the package')
  })

})
