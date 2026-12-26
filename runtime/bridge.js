// Only the classroom that actually embedded this frame can request a theme change.
const classroom = document.querySelector('meta[name=classroom-parent]').content
window.addEventListener('message', event => {
  if (event.origin !== classroom || event.source !== parent || event.data?.type !== 'classroom-theme') return
  if (!['light','dark'].includes(event.data.theme)) return
  if (document.documentElement.dataset.theme !== event.data.theme) {
    document.querySelector('.utilities [aria-label*="切换到"]')?.click()
  }
})
window.addEventListener('load', () => {
  if (document.querySelector('#app')?.firstElementChild) parent.postMessage({type:'desk-ready'},classroom)
})
