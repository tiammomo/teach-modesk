import * as React from 'react'
import * as deskUI from './desk/state'
import { Download, Upload, Link, ExternalLink, ArrowRight } from 'lucide-react'
import { readSettings, packSettings } from './preferences.mjs'
import { views } from './views.js'
import './StartPrefs.module-view.css'

export default deskUI.view('StartPrefs', ($input, $send) => {
  const props = $input
  const emit = $send
  const browse = deskUI.cell(null)
  const preview = deskUI.cell(null)
  const message = deskUI.cell('')
  const error = deskUI.cell('')
  const selected = deskUI.derive(() => views.find((view) => view.id === props.ui.home))
  const url = deskUI.derive(() => location.origin + '/#view=' + selected.value.id)
  let reading = 0
  function reset() {
    reading++
    message.value = error.value = ''
    preview.value = null
  }
  function change(id) {
    reset()
    emit('apply', {
      home: id,
    })
    message.value = '下次从根地址打开时生效。'
  }
  async function copyLink() {
    reset()
    try {
      await navigator.clipboard.writeText(url.value)
      message.value = '已复制本机入口，只含页面编号。'
    } catch {
      error.value = '浏览器未允许复制，请手动复制下方链接。'
    }
  }
  function save() {
    reset()
    const data = packSettings(props.app, props.ui, props.accents, views)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2) + '\n'], {
        type: 'application/json',
      }),
    )
    a.download = props.app.toLowerCase() + '-settings.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
  async function load(file) {
    if (!file) return
    reset()
    const id = reading
    try {
      if (file.size > 8192) throw new Error()
      const text = await file.text()
      if (id === reading) preview.value = readSettings(text, props.app, props.accents, views)
    } catch {
      if (id === reading) error.value = '无法读取此设置。请选择工具导出的 JSON 文件，最大 8 KiB。'
    }
  }
  function apply() {
    emit('apply', preview.value.ui)
    reset()
    message.value = '设置已应用。'
  }
  return () => (
    <>
      <section {...deskUI.attributeProps($input)} data-ui-4f3dbd7e={''} className={'launch'}>
        <h3 data-ui-4f3dbd7e={''}>{'启动页面'}</h3>
        <div data-ui-4f3dbd7e={''} className={'line'}>
          <select
            data-ui-4f3dbd7e={''}
            aria-label={'启动页面'}
            value={$input.ui.home}
            className={'input'}
            onChange={($event: any) => {
              change($event.target.value)
            }}
          >
            {deskUI.entries(views).map(([v], $index0) => (
              <option data-ui-4f3dbd7e={''} key={v.id} value={v.id}>
                {deskUI.text(v.label)}
              </option>
            ))}
          </select>
          <button
            data-ui-4f3dbd7e={''}
            disabled={!$input.current || $input.current === $input.ui.home}
            className={'btn'}
            onClick={($event: any) => {
              change($input.current)
            }}
          >
            {'使用当前页'}
          </button>
        </div>
        <p data-ui-4f3dbd7e={''}>
          {deskUI.text(selected.value.description || '只记录页面名称。新标签页会加载内置示例。')}
        </p>
        <div data-ui-4f3dbd7e={''} className={'entry'}>
          <a data-ui-4f3dbd7e={''} href={url.value} target={'_blank'} rel={'noopener noreferrer'}>
            {deskUI.text(url.value)} <ExternalLink data-ui-4f3dbd7e={''} size={13} />
          </a>
          <button
            data-ui-4f3dbd7e={''}
            aria-label={'复制启动页链接'}
            title={'复制启动页链接'}
            onClick={copyLink}
            className={'icon-btn'}
          >
            <Link data-ui-4f3dbd7e={''} size={15} />
          </button>
        </div>
        <div data-ui-4f3dbd7e={''} className={'divider'} />
        <h3 data-ui-4f3dbd7e={''}>{'迁移设置'}</h3>
        <p data-ui-4f3dbd7e={''}>{'文件只包含外观和启动页。跨工具导入时仅应用外观，保留本工具的启动页。'}</p>
        <div data-ui-4f3dbd7e={''} className={'line'}>
          <button data-ui-4f3dbd7e={''} onClick={save} className={'btn'}>
            <Download data-ui-4f3dbd7e={''} size={15} />
            {'导出设置'}
          </button>
          <button
            data-ui-4f3dbd7e={''}
            className={'btn'}
            onClick={($event: any) => {
              browse.value.click()
            }}
          >
            <Upload data-ui-4f3dbd7e={''} size={15} />
            {'导入设置'}
          </button>
          <input
            data-ui-4f3dbd7e={''}
            ref={deskUI.attach(browse)}
            type={'file'}
            hidden={true}
            accept={'.json'}
            aria-label={'选择设置文件'}
            onChange={($event: any) => {
              load($event.target.files[0])
              $event.target.value = ''
            }}
          />
        </div>
        {preview.value ? (
          <div data-ui-4f3dbd7e={''} className={'preview'}>
            <strong data-ui-4f3dbd7e={''}>
              {deskUI.text(preview.value.source)} <ArrowRight data-ui-4f3dbd7e={''} size={13} />{' '}
              {deskUI.text($input.app)}
            </strong>
            <p data-ui-4f3dbd7e={''}>
              {deskUI.text(
                {
                  system: '系统主题',
                  dark: '深色',
                  light: '浅色',
                }[preview.value.ui.mode],
              )}
              {' · '}
              {deskUI.text(preview.value.ui.font)}
              {' px · '}
              {deskUI.text(preview.value.ui.tight ? '紧凑' : '标准')}
              {' · 侧栏 '}
              {deskUI.text(preview.value.ui.width)}
              {' px'}
            </p>
            <p data-ui-4f3dbd7e={''}>
              {deskUI.text(
                preview.value.view ? '启动时打开「' + preview.value.view + '」' : '保留当前启动页',
              )}
            </p>
            <div data-ui-4f3dbd7e={''} className={'line'}>
              <button data-ui-4f3dbd7e={''} onClick={reset} className={'btn sm'}>
                {'取消'}
              </button>
              <button data-ui-4f3dbd7e={''} onClick={apply} className={'btn sm primary'}>
                {'确认应用'}
              </button>
            </div>
          </div>
        ) : null}
        {error.value ? (
          <p data-ui-4f3dbd7e={''} role={'alert'} className={'warn'}>
            {deskUI.text(error.value)}
          </p>
        ) : null}
        {message.value ? (
          <p data-ui-4f3dbd7e={''} role={'status'}>
            {deskUI.text(message.value)}
          </p>
        ) : null}
      </section>
    </>
  )
})
