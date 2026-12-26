import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import { ArrowDownAZ, ChevronDown, Database, Plus, Search, Timer, X } from 'lucide-react'
import { types, remaining } from './model.mjs'
import './KeyList.module-view.css'

export default deskUI.view(
  'KeyList',
  ($input, $send) => {
    const props = $input
    const emit = $send
    const query = deskUI.binding($input, 'query')
    const type = deskUI.binding($input, 'type')
    const order = deskUI.binding($input, 'order')
    const search = deskUI.cell()
    const rows = deskUI.derive(() => {
      const needle = query.value.trim().toLowerCase()
      const items = [...props.state.keys].filter(
        ([key, entry]) => (!type.value || type.value === entry.type) && key.toLowerCase().includes(needle),
      )
      if (order.value === 'name')
        items.sort(([a], [b]) =>
          a.localeCompare(b, 'zh-CN', {
            numeric: true,
          }),
        )
      if (order.value === 'expiry')
        items.sort(([, a], [, b]) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity))
      if (order.value === 'size') items.sort(([, a], [, b]) => b.size - a.size)
      return items
    })
    function focus() {
      search.value?.focus()
      search.value?.select()
    }
    deskUI.publish({
      focus,
    })
    return () => (
      <>
        <aside
          {...deskUI.attributeProps($input)}
          data-ui-6ca9635b={''}
          aria-label={'键空间'}
          className={'keys'}
        >
          <div data-ui-6ca9635b={''} className={'tools'}>
            <div data-ui-6ca9635b={''} className={'line'}>
              <Database data-ui-6ca9635b={''} size={17} />
              <h2 data-ui-6ca9635b={''}>{'键空间'}</h2>
              <span data-ui-6ca9635b={''} className={'count'}>
                {deskUI.text($input.state.keys.size)}
              </span>
              <span data-ui-6ca9635b={''} className={'push'} />
              <button
                data-ui-6ca9635b={''}
                aria-label={'新建键'}
                className={'action'}
                onClick={($event: any) => {
                  emit('new')
                }}
              >
                <Plus data-ui-6ca9635b={''} size={15} />
                {'新建键'}
              </button>
              {$input.mobile ? (
                <button
                  data-ui-6ca9635b={''}
                  aria-label={'关闭键空间'}
                  onClick={($event: any) => {
                    emit('close')
                  }}
                >
                  <X data-ui-6ca9635b={''} size={18} />
                </button>
              ) : null}
            </div>
            <div data-ui-6ca9635b={''} className={'search'}>
              <Search data-ui-6ca9635b={''} size={15} />
              <input
                data-ui-6ca9635b={''}
                value={query.value ?? ''}
                ref={deskUI.attach(search)}
                placeholder={'搜索键名'}
                aria-label={'搜索键名'}
                onChange={($event: any) => {
                  query.value = $event.target.value
                }}
                onKeyDown={($event: any) => {
                  if ($event.key === 'Enter') {
                    rows.value.length && emit('pick', rows.value[0][0])
                  }
                }}
              />
              {query.value ? (
                <button
                  data-ui-6ca9635b={''}
                  aria-label={'清空搜索'}
                  onClick={($event: any) => {
                    query.value = ''
                    focus()
                  }}
                >
                  <X data-ui-6ca9635b={''} size={14} />
                </button>
              ) : !$input.mobile ? (
                <kbd data-ui-6ca9635b={''}>{'/'}</kbd>
              ) : null}
            </div>
            <div data-ui-6ca9635b={''} className={'filters'}>
              <label data-ui-6ca9635b={''}>
                <select
                  data-ui-6ca9635b={''}
                  value={type.value ?? ''}
                  aria-label={'按类型筛选'}
                  onChange={($event: any) => {
                    type.value = $event.target.value
                  }}
                >
                  <option data-ui-6ca9635b={''} value={''}>
                    {'所有类型'}
                  </option>
                  {deskUI.entries(types).map(([item], $index0) => (
                    <option data-ui-6ca9635b={''} key={item} value={item}>
                      {deskUI.text(item)}
                    </option>
                  ))}
                </select>
                <ChevronDown data-ui-6ca9635b={''} size={13} />
              </label>
              <label data-ui-6ca9635b={''}>
                <ArrowDownAZ data-ui-6ca9635b={''} size={15} />
                <select
                  data-ui-6ca9635b={''}
                  value={order.value ?? ''}
                  aria-label={'排序方式'}
                  onChange={($event: any) => {
                    order.value = $event.target.value
                  }}
                >
                  <option data-ui-6ca9635b={''} value={'default'}>
                    {'默认顺序'}
                  </option>
                  <option data-ui-6ca9635b={''} value={'name'}>
                    {'按键名'}
                  </option>
                  <option data-ui-6ca9635b={''} value={'expiry'}>
                    {'即将过期'}
                  </option>
                  <option data-ui-6ca9635b={''} value={'size'}>
                    {'按大小'}
                  </option>
                </select>
                <ChevronDown data-ui-6ca9635b={''} size={13} />
              </label>
            </div>
          </div>
          <div data-ui-6ca9635b={''} className={'rows'}>
            {deskUI.entries(rows.value).map(([[key, entry]], $index1) => (
              <button
                data-ui-6ca9635b={''}
                key={key}
                title={key}
                aria-pressed={$input.selected === key}
                className={'item'}
                onClick={($event: any) => {
                  emit('pick', key)
                }}
              >
                <span data-ui-6ca9635b={''} className={deskUI.classes('type', entry.type)}>
                  {deskUI.text(entry.type)}
                </span>
                <code data-ui-6ca9635b={''}>{deskUI.text(key)}</code>
                {entry.expiresAt !== null ? (
                  <span
                    data-ui-6ca9635b={''}
                    title={'剩余 ' + remaining($input.state, key) + ' 秒'}
                    className={deskUI.classes('ttl', {
                      soon: remaining($input.state, key) <= 60,
                    })}
                  >
                    <Timer data-ui-6ca9635b={''} size={12} /> {deskUI.text(remaining($input.state, key))}
                    {'s '}
                  </span>
                ) : null}
              </button>
            ))}
            {!rows.value.length && $input.state.keys.size ? (
              <p data-ui-6ca9635b={''}>
                {'没有匹配的键'}
                <br data-ui-6ca9635b={''} />
                <button
                  data-ui-6ca9635b={''}
                  className={'link'}
                  onClick={($event: any) => {
                    query.value = ''
                    type.value = ''
                  }}
                >
                  {'清除筛选'}
                </button>
              </p>
            ) : null}
            {!$input.state.keys.size ? (
              <p data-ui-6ca9635b={''}>
                {'键空间为空'}
                <br data-ui-6ca9635b={''} />
                <button
                  data-ui-6ca9635b={''}
                  className={'link'}
                  onClick={($event: any) => {
                    emit('new')
                  }}
                >
                  {'创建第一个键'}
                </button>
              </p>
            ) : null}
          </div>
          <footer data-ui-6ca9635b={''}>
            {'显示 '}
            {deskUI.text(rows.value.length)}
            {' / '}
            {deskUI.text($input.state.keys.size)}
            {' 个键'}
            <span data-ui-6ca9635b={''} className={'push'} />
            <b data-ui-6ca9635b={''} />
            {' 本页内存'}
          </footer>
        </aside>
      </>
    )
  },
  () => ({ mobile: false }),
)
