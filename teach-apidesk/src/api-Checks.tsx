import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { CircleCheck, CircleAlert, Plus, Trash2 } from 'lucide-react'
import { evaluateChecks, parsePayload } from './response-checks.mjs'
import './api-Checks.module-view.css'

export default deskUI.view(
  'api-Checks',
  ($input, $send) => {
    const rules = deskUI.binding($input, 'modelValue')
    const props = $input
    const panel = deskUI.cell()
    const addButton = deskUI.cell()
    const payload = deskUI.derive(() => parsePayload(props.response))
    const report = deskUI.derive(() => {
      if (props.stale) return null
      return evaluateChecks(
        rules.value,
        props.response.status,
        rules.value.fields.length ? payload.value : null,
      )
    })
    function focusRule(index) {
      deskUI.afterPaint(() => (panel.value.querySelectorAll('.field-path')[index] || addButton.value).focus())
    }
    function addField() {
      rules.value.fields.push({
        path: '',
        operator: 'exists',
        expected: '',
      })
      focusRule(rules.value.fields.length - 1)
    }
    function removeField(index) {
      rules.value.fields.splice(index, 1)
      focusRule(index)
    }
    return () => (
      <>
        <section
          {...deskUI.attributeProps($input)}
          data-ui-8ed21196={''}
          ref={deskUI.attach(panel)}
          aria-label={'响应校验'}
          className={'checks'}
        >
          <div data-ui-8ed21196={''} className={'checks-head'}>
            <span
              data-ui-8ed21196={''}
              role={'status'}
              className={deskUI.classes({
                failed: !report.value || report.value.passed !== report.value.rows.length,
              })}
            >
              {$input.stale ? (
                <React.Fragment>{'请求或环境已变更，请重新发送'}</React.Fragment>
              ) : (
                <React.Fragment>
                  {deskUI.text(report.value.passed)}
                  {' / '}
                  {deskUI.text(report.value.rows.length)}
                  {' 项通过'}
                </React.Fragment>
              )}
            </span>
            <button
              data-ui-8ed21196={''}
              ref={deskUI.attach(addButton)}
              disabled={rules.value.fields.length >= 20}
              onClick={addField}
              className={'btn sm'}
            >
              <Plus data-ui-8ed21196={''} size={14} />
              {'添加字段 '}
            </button>
          </div>
          <div data-ui-8ed21196={''} className={'checks-grid'}>
            <div data-ui-8ed21196={''} className={'check-row'}>
              <strong data-ui-8ed21196={''}>{'HTTP 状态码'}</strong>
              <span data-ui-8ed21196={''} className={'muted'}>
                {'匹配'}
              </span>
              <input
                data-ui-8ed21196={''}
                value={rules.value.status ?? ''}
                maxLength={3}
                placeholder={'200 或 2xx'}
                aria-label={'预期状态码'}
                spellCheck={'false'}
                className={'input mono'}
                onChange={($event: any) => {
                  rules.value.status = $event.target.value
                }}
              />
              {report.value ? (
                <span
                  data-ui-8ed21196={''}
                  className={deskUI.classes('outcome', {
                    failed: !report.value.rows[0].pass,
                  })}
                >
                  <deskUI.Dynamic
                    data-ui-8ed21196={''}
                    as={report.value.rows[0].pass ? CircleCheck : CircleAlert}
                    size={15}
                  />{' '}
                  {deskUI.text(report.value.rows[0].message)}
                </span>
              ) : null}
            </div>
            {deskUI.entries(rules.value.fields).map(([field, i], $index0) => (
              <div data-ui-8ed21196={''} key={i} className={'check-row'}>
                <input
                  data-ui-8ed21196={''}
                  value={field.path ?? ''}
                  aria-label={'字段路径' + (i + 1)}
                  placeholder={'/data/0/status'}
                  maxLength={512}
                  autoComplete={'off'}
                  spellCheck={'false'}
                  className={'input mono field-path'}
                  onChange={($event: any) => {
                    field.path = $event.target.value
                  }}
                />
                <select
                  data-ui-8ed21196={''}
                  value={field.operator ?? ''}
                  aria-label={'校验方式' + (i + 1)}
                  className={'input'}
                  onChange={($event: any) => {
                    field.operator = $event.target.value
                  }}
                >
                  <option data-ui-8ed21196={''} value={'exists'}>
                    {'存在'}
                  </option>
                  <option data-ui-8ed21196={''} value={'equals'}>
                    {'等于'}
                  </option>
                </select>
                {field.operator === 'equals' ? (
                  <input
                    data-ui-8ed21196={''}
                    value={field.expected ?? ''}
                    aria-label={'预期值' + (i + 1)}
                    maxLength={1024}
                    autoComplete={'off'}
                    spellCheck={'false'}
                    placeholder={'如 "completed"'}
                    className={'input mono'}
                    onChange={($event: any) => {
                      field.expected = $event.target.value
                    }}
                  />
                ) : (
                  <span data-ui-8ed21196={''} className={'muted unused'}>
                    {'无需预期值'}
                  </span>
                )}
                {report.value ? (
                  <span
                    data-ui-8ed21196={''}
                    className={deskUI.classes('outcome', {
                      failed: !report.value.rows[i + 1].pass,
                    })}
                  >
                    <deskUI.Dynamic
                      data-ui-8ed21196={''}
                      as={report.value.rows[i + 1].pass ? CircleCheck : CircleAlert}
                      size={15}
                    />{' '}
                    {deskUI.text(report.value.rows[i + 1].message)}
                  </span>
                ) : null}
                <button
                  data-ui-8ed21196={''}
                  aria-label={'移除校验' + (i + 1)}
                  className={'icon-btn remove'}
                  onClick={($event: any) => {
                    removeField(i)
                  }}
                >
                  <Trash2 data-ui-8ed21196={''} size={15} />
                </button>
              </div>
            ))}
          </div>
          <p data-ui-8ed21196={''} className={'api-hint'}>
            {'路径示例 '}
            <code data-ui-8ed21196={''}>{'/data/0/status'}</code>
            {' 指向第一条记录的状态。文本加双引号，如 '}
            <code data-ui-8ed21196={''}>{'"shipping"'}</code>
            {'。规则仅保留在当前标签页。'}
          </p>
        </section>
      </>
    )
  },
  () => ({ stale: false }),
)
