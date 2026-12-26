import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { ArrowRight, ClipboardPaste, CircleAlert, ShieldCheck } from 'lucide-react'
import { parseCurl } from './api-curl.mjs'

export default deskUI.view('api-Import', ($input, $send) => {
  const props = $input
  const emit = $send
  const source = deskUI.cell(props.value)
  const input = deskUI.cell()
  deskUI.mountEffect(() => input.value.focus())
  const parsed = deskUI.derive(() => {
    if (!source.value.trim()) return null
    try {
      return parseCurl(source.value)
    } catch (error) {
      return {
        error: error.message,
      }
    }
  })
  return () => (
    <>
      <div {...deskUI.attributeProps($input)} className={'api-import'}>
        <p className={'api-hint'}>
          <ShieldCheck size={15} />
          {'仅在浏览器内解析文本，不执行命令。导入后需手动发送。'}
        </p>
        <textarea
          ref={deskUI.attach(input)}
          value={source.value ?? ''}
          aria-label={'粘贴 cURL 命令'}
          placeholder={"curl 'https://example.org/api/items' -H 'Accept: application/json'"}
          autoComplete={'off'}
          spellCheck={'false'}
          className={'mono'}
          onChange={($event: any) => {
            source.value = $event.target.value
          }}
        />
        {parsed.value?.error ? (
          <div role={'alert'} className={'api-error'}>
            <CircleAlert size={16} />
            {deskUI.text(parsed.value.error)}
          </div>
        ) : parsed.value ? (
          <div role={'status'} className={'api-curl-preview'}>
            <div>
              <strong className={deskUI.classes('api-method', parsed.value.spec.method)}>
                {deskUI.text(parsed.value.spec.method)}
              </strong>
              <span className={'mono'}>{deskUI.text(parsed.value.origin)}</span>
            </div>
            <p>
              {deskUI.text(parsed.value.spec.params.length)}
              {' 个参数 · '}
              {deskUI.text(parsed.value.count)}
              {' 个请求头 · '}
              {deskUI.text(
                parsed.value.spec.bodyType === '无' ? '无请求体' : parsed.value.spec.bodyType + ' 请求体',
              )}
            </p>
            {deskUI.entries(parsed.value.warnings).map(([warning], $index0) => (
              <p key={warning} className={'api-caution'}>
                {deskUI.text(warning)}
              </p>
            ))}
          </div>
        ) : (
          <div className={'api-hint'}>
            <ClipboardPaste size={15} />
            {'支持 Bash 单行或反斜线续行的 cURL，可直接粘贴到请求地址栏。'}
          </div>
        )}
        <div className={'api-modal-actions'}>
          <button
            className={'btn'}
            onClick={($event: any) => {
              emit('cancel')
            }}
          >
            {'取消'}
          </button>
          <button
            disabled={!parsed.value?.spec}
            className={'btn primary'}
            onClick={($event: any) => {
              emit('import', parsed.value.spec)
            }}
          >
            {'导入到新标签页'}
            <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </>
  )
})
