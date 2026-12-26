import { colord } from 'colord'

export function colorValues(raw) {
  const value = raw.trim()
  const color = colord(/^[a-f0-9]{3,8}$/i.test(value)?'#'+value:value)
  if (!color.isValid()) throw new Error('请输入 HEX、RGB 或 HSL 色值。')
  const hex = color.toHex().toUpperCase()
  return {
    hex, rgb:color.toRgbString(), hsl:color.toHslString(),
    opacity:Math.round(color.alpha()*100),
    shades:[-0.24,-0.12,0,0.12,0.24].map(amount=>color.lighten(amount).toHex().toUpperCase())
  }
}

export function setOpacity(hex,percent) {
  return colord(hex).alpha(percent/100).toHex().toUpperCase()
}
