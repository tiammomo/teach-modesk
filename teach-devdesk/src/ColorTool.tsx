declare global {
  interface Window {
    EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> }
  }
}
import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Copy, RotateCcw, Pipette } from 'lucide-react'
import { notify } from '../../packages/shared/client'
import { colorValues, setOpacity } from './color.mjs'
import './ColorTool.module-view.css'

export default deskUI.view('ColorTool', ($input, $send) => {
  const colors = ['#7950C7', '#1666CB', '#087F78', '#BB4C24', '#D33B67', '#202532']
  const source = deskUI.cell(colors[0])
  const values = deskUI.derive(() => {
    try {
      return colorValues(source.value)
    } catch {
      return null
    }
  })
  const canPick = typeof window.EyeDropper === 'function'
  async function pick() {
    try {
      const sample = await new window.EyeDropper().open()
      source.value = sample.sRGBHex.toUpperCase()
    } catch (e) {
      if (e.name !== 'AbortError') notify('当前浏览器无法从屏幕取色，请点击色块选择。', 'error')
    }
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text)
      notify('已复制 ' + text)
    } catch {
      notify('请选中颜色值手动复制。', 'error')
    }
  }
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-f4225458={''}
        aria-label={'颜色转换'}
        className={'color-tool'}
      >
        <div data-ui-f4225458={''} className={'dev-bar'}>
          {deskUI.entries(colors).map(([swatch], $index0) => (
            <button
              data-ui-f4225458={''}
              key={swatch}
              aria-label={'使用 ' + swatch}
              title={swatch}
              className={'swatch'}
              style={deskUI.styles({
                backgroundColor: swatch,
              })}
              onClick={($event: any) => {
                source.value = swatch
              }}
            />
          ))}
          <div data-ui-f4225458={''} className={'spacer'} />
          <button
            data-ui-f4225458={''}
            className={'btn ghost'}
            onClick={($event: any) => {
              source.value = colors[0]
            }}
          >
            <RotateCcw data-ui-f4225458={''} size={15} />
            {'还原'}
          </button>
          {canPick ? (
            <button data-ui-f4225458={''} onClick={pick} className={'btn primary'}>
              <Pipette data-ui-f4225458={''} size={15} />
              {'屏幕取色'}
            </button>
          ) : null}
        </div>
        <div data-ui-f4225458={''} className={'colors-layout'}>
          <div data-ui-f4225458={''} className={'colors-input'}>
            <label data-ui-f4225458={''} htmlFor={'color-input'}>
              {'输入颜色'}
            </label>
            <div data-ui-f4225458={''} className={'value-row'}>
              <input
                data-ui-f4225458={''}
                type={'color'}
                aria-label={'选择颜色'}
                value={values.value?.hex.slice(0, 7) || '#7950c7'}
                onChange={($event: any) => {
                  source.value = $event.target.value.toUpperCase()
                }}
              />
              <input
                data-ui-f4225458={''}
                type={'text'}
                id={'color-input'}
                maxLength={128}
                autoComplete={'off'}
                spellCheck={'false'}
                value={source.value ?? ''}
                placeholder={'#7950C7'}
                className={'input mono'}
                onChange={($event: any) => {
                  source.value = $event.target.value
                }}
              />
            </div>
            {!values.value ? (
              <p data-ui-f4225458={''} role={'alert'}>
                {'请输入 HEX、RGB 或 HSL 色值。'}
              </p>
            ) : (
              <p data-ui-f4225458={''} className={'muted'}>
                {'点击色块选择颜色，或粘贴 HEX、RGB、HSL。带透明度的色值也可转换。'}
              </p>
            )}
            <div data-ui-f4225458={''} className={'color-preview'}>
              {values.value ? (
                <div
                  data-ui-f4225458={''}
                  style={deskUI.styles({
                    backgroundColor: values.value.hex,
                  })}
                />
              ) : null}
            </div>
            {values.value ? (
              <label data-ui-f4225458={''} className={'opacity'}>
                {' 不透明度 '}
                <input
                  data-ui-f4225458={''}
                  type={'range'}
                  min={'0'}
                  max={'100'}
                  value={values.value.opacity}
                  onChange={($event: any) => {
                    source.value = setOpacity(values.value.hex, +$event.target.value)
                  }}
                />
                <span data-ui-f4225458={''}>
                  {deskUI.text(values.value.opacity)}
                  {'%'}
                </span>
              </label>
            ) : null}
          </div>
          <section data-ui-f4225458={''} className={'colors-output'}>
            <h2 data-ui-f4225458={''}>{'转换结果'}</h2>
            {values.value ? (
              <React.Fragment>
                {deskUI.entries(['hex', 'rgb', 'hsl']).map(([name], $index1) => (
                  <div data-ui-f4225458={''} key={name} className={'format'}>
                    <h3 data-ui-f4225458={''}>{deskUI.text(name.toUpperCase())}</h3>
                    <div data-ui-f4225458={''} className={'value-row'}>
                      <code data-ui-f4225458={''}>{deskUI.text(values.value[name])}</code>
                      <button
                        data-ui-f4225458={''}
                        aria-label={'复制 ' + name.toUpperCase()}
                        title={'复制'}
                        className={'icon-btn'}
                        onClick={($event: any) => {
                          copy(values.value[name])
                        }}
                      >
                        <Copy data-ui-f4225458={''} size={16} />
                      </button>
                    </div>
                  </div>
                ))}
                <h2 data-ui-f4225458={''}>{'明度变化'}</h2>
                <div data-ui-f4225458={''} className={'shades'}>
                  {deskUI.entries(values.value.shades).map(([shade, i], $index2) => (
                    <button
                      data-ui-f4225458={''}
                      key={i}
                      aria-label={'选用 ' + shade}
                      title={shade}
                      style={deskUI.styles({
                        backgroundColor: shade,
                      })}
                      onClick={($event: any) => {
                        source.value = shade
                      }}
                    />
                  ))}
                </div>
                <p data-ui-f4225458={''} className={'muted'}>
                  {'点击色带将对应颜色设为输入。'}
                </p>
              </React.Fragment>
            ) : null}
          </section>
        </div>
      </section>
    </>
  )
})
