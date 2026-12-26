// Only explicit, static view identifiers can be restored. Never persist action arguments.
export function initialView(fragment, saved, views) {
  const id = fragment ? /^#view=([a-z0-9_-]+)$/i.exec(fragment)?.[1] : saved
  return views.find(view=>view.id===id) || views[0]
}

export function packSettings(app, ui, accents, views) {
  const theme = {
    mode: ui.mode, color: accents.indexOf(ui.accent), font: ui.font,
    compact: ui.tight, width: ui.width
  }
  return { format:'desk-settings/1', app, theme, start:initialView('',ui.home,views).id }
}

export function readSettings(text, app, accents, views) {
  const data = JSON.parse(text)
  const t = data?.theme
  if (data?.format !== 'desk-settings/1' || !['GitDesk','DockDesk','DevDesk'].includes(data.app) ||
      !t || !['light','dark','system'].includes(t.mode) || ![13,14,15].includes(t.font) ||
      !Number.isInteger(t.color) || !accents[t.color] || typeof t.compact !== 'boolean' ||
      !Number.isInteger(t.width) || t.width < 214 || t.width > 430) throw new Error('Invalid settings')
  const start = app === data.app ? views.find(view=>view.id===data.start) : undefined
  if (app === data.app && !start) throw new Error('Unknown view')
  const ui = { mode:t.mode, font:t.font, accent:accents[t.color], tight:t.compact, width:t.width }
  if (start) ui.home = start.id
  return {source:data.app,ui,view:start?.label}
}
