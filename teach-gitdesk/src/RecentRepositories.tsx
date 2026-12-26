import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { BookOpen, CircleCheck, FolderGit2, FolderOpen, LoaderCircle, X } from 'lucide-react'
import './RecentRepositories.module-view.css'

export default deskUI.view('RecentRepositories', ($input, $send) => {
  const props = $input
  const matches = (name) => name.toLowerCase().includes(props.query.trim().toLowerCase())
  const filtered = deskUI.derive(() =>
    props.entries.filter((item) => matches([item.name, item.path, item.label].join(' '))),
  )
  const modes = {
    history: '历史',
    compare: '比较',
    work: '工作区',
    lab: '文本合并',
  }
  return () => (
    <>
      <button
        {...deskUI.attributeProps($input)}
        data-ui-9b238293={''}
        className={'tree-row'}
        onClick={($event: any) => {
          $send('open')
        }}
      >
        <FolderOpen data-ui-9b238293={''} size={15} />
        {'打开本机仓库'}
      </button>
      {matches('order-service 订单示例') ? (
        <button
          {...deskUI.attributeProps($input)}
          data-ui-9b238293={''}
          className={deskUI.classes('tree-row', {
            active: !$input.current,
          })}
          onClick={($event: any) => {
            $send('sample')
          }}
        >
          <BookOpen data-ui-9b238293={''} size={15} />
          {'订单示例 '}
        </button>
      ) : null}
      <div {...deskUI.attributeProps($input)} data-ui-9b238293={''} className={'list-head'}>
        <strong data-ui-9b238293={''}>{'本页仓库'}</strong>
        <span data-ui-9b238293={''}>
          {deskUI.text($input.entries.length)}
          {' / '}
          {deskUI.text($input.limit)}
        </span>
        <span data-ui-9b238293={''} className={'spacer'} />
        <button
          data-ui-9b238293={''}
          aria-label={'清空仓库清单'}
          disabled={!$input.entries.length}
          onClick={($event: any) => {
            $send('clear')
          }}
        >
          {'清空清单'}
        </button>
      </div>
      <ul {...deskUI.attributeProps($input)} data-ui-9b238293={''} aria-label={'本页仓库清单'}>
        {deskUI.entries(filtered.value).map(([item], $index0) => (
          <li data-ui-9b238293={''} key={item.path}>
            <button
              data-ui-9b238293={''}
              aria-pressed={$input.current === item.path}
              aria-label={'切换仓库 ' + item.path}
              title={item.path}
              className={'recent-repo'}
              onClick={($event: any) => {
                $send('switch', item.path)
              }}
            >
              <span data-ui-9b238293={''} className={'name'}>
                {item.path === $input.switching ? (
                  <LoaderCircle data-ui-9b238293={''} size={15} className={'loader'} />
                ) : $input.current === item.path ? (
                  <CircleCheck data-ui-9b238293={''} size={15} />
                ) : (
                  <FolderGit2 data-ui-9b238293={''} size={15} />
                )}
                <strong data-ui-9b238293={''} className={'truncate'}>
                  {deskUI.text(item.name)}
                </strong>
              </span>
              <bdi data-ui-9b238293={''} dir={'ltr'} className={'truncate path'}>
                {deskUI.text(item.path)}
              </bdi>
              <span data-ui-9b238293={''} className={'place'}>
                {deskUI.text(modes[item.mode])}
                {' · '}
                <span data-ui-9b238293={''} className={'truncate'}>
                  {deskUI.text(item.label)}
                </span>
                {item.selected ? (
                  <code data-ui-9b238293={''}>{deskUI.text(item.selected.slice(0, 7))}</code>
                ) : null}
              </span>
            </button>
            <button
              data-ui-9b238293={''}
              aria-label={'从清单移除 ' + item.path}
              title={'仅从清单移除'}
              className={'icon-btn'}
              onClick={($event: any) => {
                $send('forget', item.path)
              }}
            >
              <X data-ui-9b238293={''} size={14} />
            </button>
          </li>
        ))}
      </ul>
      {!filtered.value.length ? (
        <p {...deskUI.attributeProps($input)} data-ui-9b238293={''}>
          {deskUI.text($input.entries.length ? '找不到匹配的仓库。' : '打开本机仓库后，可在这里切换。')}
        </p>
      ) : null}
      <p {...deskUI.attributeProps($input)} data-ui-9b238293={''} className={'privacy'}>
        {'本页最多记住 '}
        {deskUI.text($input.limit)}
        {' 个仓库。刷新后清单消失，移除记录不会修改磁盘文件。'}
      </p>
    </>
  )
})
