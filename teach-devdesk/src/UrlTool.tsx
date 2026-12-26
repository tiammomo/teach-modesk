import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { ArrowDown, ArrowUp, CircleAlert, Copy, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { parseLink, renderLink, pairLimit } from './url-model.mjs'
import { copyText } from './inspection.js'
import './UrlTool.module-view.css'

export default deskUI.view('UrlTool', ($input, $send) => {
  const example =
    'https://shop.example.com/v1/orders/MO20261208108?city=%E6%9D%AD%E5%B7%9E&tag=completed&tag=paid&sort=created+at#delivery'
  const source = deskUI.cell(example)
  const model = deskUI.cell()
  const error = deskUI.cell('')
  const table = deskUI.cell()
  let sequence = 0
  function parse(raw) {
    source.value = raw
    error.value = ''
    try {
      const parts = parseLink(raw.trim())
      parts.pairs.forEach((pair) => Object.assign(pair, { id: ++sequence }))
      model.value = parts
    } catch (e) {
      error.value = e.message
      model.value = null
    }
  }
  parse(example)
  const result = deskUI.derive(() => {
    if (!model.value)
      return {
        error: error.value,
      }
    try {
      return {
        url: renderLink(model.value),
      }
    } catch (e) {
      return {
        error: e.message,
      }
    }
  })
  function add() {
    model.value.pairs.push({
      id: ++sequence,
      enabled: true,
      key: '',
      value: '',
      equal: true,
    })
    deskUI.afterPaint(() => table.value?.querySelector('.pair:last-child .key')?.focus())
  }
  function move(i, delta) {
    const list = model.value.pairs
    list.splice(i + delta, 0, ...list.splice(i, 1))
  }
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-82cf4494={''}
        aria-label={'URL 解析'}
        className={'dev-tool url-tool'}
      >
        <div data-ui-82cf4494={''} className={'dev-bar'}>
          <span data-ui-82cf4494={''} className={'muted'}>
            {'HTTP / HTTPS · 仅解析文本，不访问网址'}
          </span>
          <div data-ui-82cf4494={''} className={'spacer'} />
          <button
            data-ui-82cf4494={''}
            className={'btn ghost'}
            onClick={($event: any) => {
              parse(example)
            }}
          >
            <RotateCcw data-ui-82cf4494={''} size={15} />
            {'示例'}
          </button>
          <button
            data-ui-82cf4494={''}
            disabled={!result.value.url}
            className={'btn'}
            onClick={($event: any) => {
              parse(result.value.url)
            }}
          >
            {'回填网址'}
          </button>
          <button
            data-ui-82cf4494={''}
            disabled={!result.value.url}
            className={'btn primary'}
            onClick={($event: any) => {
              copyText(result.value.url, '已复制编码后的网址')
            }}
          >
            <Copy data-ui-82cf4494={''} size={15} />
            {'复制网址'}
          </button>
        </div>
        <div data-ui-82cf4494={''} className={'url-body'}>
          <label data-ui-82cf4494={''} className={'url-label'}>
            <strong data-ui-82cf4494={''}>{'输入网址'}</strong>
            <textarea
              data-ui-82cf4494={''}
              value={source.value}
              spellCheck={'false'}
              autoComplete={'off'}
              autoCapitalize={'off'}
              placeholder={'https://example.com/orders?tag=paid'}
              className={'input mono'}
              onChange={($event: any) => {
                parse($event.target.value)
              }}
            />
          </label>
          <label data-ui-82cf4494={''} className={'url-label'}>
            <strong data-ui-82cf4494={''}>{'编码结果'}</strong>
            <textarea
              data-ui-82cf4494={''}
              value={result.value.url || ''}
              spellCheck={'false'}
              readOnly={true}
              className={'input mono output'}
            />
          </label>
          {result.value.error ? (
            <p data-ui-82cf4494={''} role={'alert'} className={'dev-error'}>
              <CircleAlert data-ui-82cf4494={''} size={17} />
              {deskUI.text(result.value.error)}
            </p>
          ) : null}
          {model.value ? (
            <React.Fragment>
              <div data-ui-82cf4494={''} className={'parts'}>
                <label data-ui-82cf4494={''}>
                  {'协议'}
                  <select
                    data-ui-82cf4494={''}
                    value={model.value.scheme ?? ''}
                    className={'input'}
                    onChange={($event: any) => {
                      model.value.scheme = $event.target.value
                    }}
                  >
                    <option data-ui-82cf4494={''}>{'https'}</option>
                    <option data-ui-82cf4494={''}>{'http'}</option>
                  </select>
                </label>
                <label data-ui-82cf4494={''} className={'host'}>
                  {'主机'}
                  <input
                    data-ui-82cf4494={''}
                    maxLength={255}
                    value={model.value.host ?? ''}
                    spellCheck={'false'}
                    autoComplete={'off'}
                    className={'input mono'}
                    onChange={($event: any) => {
                      model.value.host = $event.target.value
                    }}
                  />
                </label>
                <label data-ui-82cf4494={''}>
                  {'端口'}
                  <input
                    data-ui-82cf4494={''}
                    maxLength={5}
                    inputMode={'numeric'}
                    value={model.value.port ?? ''}
                    placeholder={model.value.scheme === 'http' ? '80' : '443'}
                    className={'input mono'}
                    onChange={($event: any) => {
                      model.value.port = $event.target.value
                    }}
                  />
                </label>
                <label data-ui-82cf4494={''} className={'path'}>
                  {'路径'}
                  <input
                    data-ui-82cf4494={''}
                    maxLength={16384}
                    value={model.value.path ?? ''}
                    spellCheck={'false'}
                    autoComplete={'off'}
                    className={'input mono'}
                    onChange={($event: any) => {
                      model.value.path = $event.target.value
                    }}
                  />
                </label>
                <label data-ui-82cf4494={''}>
                  {'片段 #'}
                  <input
                    data-ui-82cf4494={''}
                    maxLength={16384}
                    value={model.value.hash ?? ''}
                    spellCheck={'false'}
                    autoComplete={'off'}
                    className={'input mono'}
                    onChange={($event: any) => {
                      model.value.hash = $event.target.value
                    }}
                  />
                </label>
              </div>
              <div data-ui-82cf4494={''} className={'pair-header'}>
                <h2 data-ui-82cf4494={''}>{'查询参数'}</h2>
                <span data-ui-82cf4494={''} className={'muted'}>
                  {deskUI.text(model.value.pairs.filter((pair) => pair.enabled).length)}
                  {' / '}
                  {deskUI.text(model.value.pairs.length)}
                </span>
                <div data-ui-82cf4494={''} className={'spacer'} />
                <label data-ui-82cf4494={''}>
                  {'空格编码 '}
                  <select
                    data-ui-82cf4494={''}
                    value={model.value.plus ?? ''}
                    className={'input'}
                    onChange={($event: any) => {
                      model.value.plus = $event.target.value === 'true'
                    }}
                  >
                    <option data-ui-82cf4494={''} value={'true'}>
                      {'+'}
                    </option>
                    <option data-ui-82cf4494={''} value={'false'}>
                      {'%20'}
                    </option>
                  </select>
                </label>
                <button
                  data-ui-82cf4494={''}
                  disabled={model.value.pairs.length >= pairLimit}
                  onClick={add}
                  className={'btn'}
                >
                  <Plus data-ui-82cf4494={''} size={15} />
                  {'添加参数'}
                </button>
              </div>
              <p data-ui-82cf4494={''} className={'muted tip'}>
                {'输入解码后的名称、值和片段。同名参数保留顺序，取消勾选可临时排除该项。路径按编码形式编辑。'}
              </p>
              <div data-ui-82cf4494={''} ref={deskUI.attach(table)} className={'pair-list'}>
                {deskUI.entries(model.value.pairs).map(([pair, i], $index0) => (
                  <div
                    data-ui-82cf4494={''}
                    key={pair.id}
                    className={deskUI.classes('pair', {
                      skipped: !pair.enabled,
                    })}
                  >
                    <input
                      data-ui-82cf4494={''}
                      type={'checkbox'}
                      aria-label={'启用参数 ' + (i + 1)}
                      checked={!!pair.enabled}
                      onChange={($event: any) => {
                        pair.enabled = $event.target.checked
                      }}
                    />
                    <input
                      data-ui-82cf4494={''}
                      maxLength={16384}
                      aria-label={'参数名 ' + (i + 1)}
                      value={pair.key ?? ''}
                      placeholder={'名称'}
                      spellCheck={'false'}
                      autoComplete={'off'}
                      className={'input mono key'}
                      onChange={($event: any) => {
                        pair.key = $event.target.value
                      }}
                    />
                    <input
                      data-ui-82cf4494={''}
                      maxLength={16384}
                      aria-label={'参数值 ' + (i + 1)}
                      value={pair.value ?? ''}
                      placeholder={'值'}
                      spellCheck={'false'}
                      autoComplete={'off'}
                      className={'input mono value'}
                      onChange={($event: any) => {
                        pair.value = $event.target.value
                      }}
                    />
                    <button
                      data-ui-82cf4494={''}
                      disabled={!!pair.value}
                      aria-pressed={pair.equal || !!pair.value}
                      aria-label={'空值保留等号 ' + (i + 1)}
                      title={'值为空时是否保留等号'}
                      className={deskUI.classes('btn sm ghost equal', {
                        chosen: pair.equal,
                      })}
                      onClick={($event: any) => {
                        pair.equal = !pair.equal
                      }}
                    >
                      {'='}
                    </button>
                    <div data-ui-82cf4494={''} className={'operations'}>
                      <button
                        data-ui-82cf4494={''}
                        title={'上移'}
                        aria-label={'上移参数 ' + (i + 1)}
                        disabled={!i}
                        className={'icon-btn'}
                        onClick={($event: any) => {
                          move(i, -1)
                        }}
                      >
                        <ArrowUp data-ui-82cf4494={''} size={15} />
                      </button>
                      <button
                        data-ui-82cf4494={''}
                        title={'下移'}
                        aria-label={'下移参数 ' + (i + 1)}
                        disabled={i === model.value.pairs.length - 1}
                        className={'icon-btn'}
                        onClick={($event: any) => {
                          move(i, 1)
                        }}
                      >
                        <ArrowDown data-ui-82cf4494={''} size={15} />
                      </button>
                      <button
                        data-ui-82cf4494={''}
                        title={'删除'}
                        aria-label={'删除参数 ' + (i + 1)}
                        className={'icon-btn'}
                        onClick={($event: any) => {
                          model.value.pairs.splice(i, 1)
                        }}
                      >
                        <Trash2 data-ui-82cf4494={''} size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {!model.value.pairs.length ? (
                <p data-ui-82cf4494={''} className={'dev-empty'}>
                  {'暂无查询参数，可点击「添加参数」。'}
                </p>
              ) : null}
            </React.Fragment>
          ) : null}
        </div>
      </section>
    </>
  )
})
