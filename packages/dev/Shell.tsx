import { appName, suite } from '../shared/client'
import * as React from 'react'
import * as deskUI from '../web/state'
import {
  Monitor,
  Sun,
  Moon,
  RotateCcw,
  Check,
  ChevronDown,
  GitBranch,
  Container,
  CodeXml,
  ArrowUpRight,
  CircleHelp,
  CircleCheck,
  CircleAlert,
  Info,
  Keyboard,
  X,
  Settings2,
  Search,
  PanelsTopLeft,
  PanelLeftClose,
  PanelLeftOpen,
  BookOpen,
  Maximize,
  Minimize,
} from 'lucide-react'
import { version } from '../../package.json'
import CommandPalette from './CommandPalette.tsx'
import ServiceStatus from '../shared/ServiceStatus.tsx'
import Practice from './Practice.tsx'
import StartPrefs from './StartPrefs.tsx'
import { initialView } from './preferences.mjs'
import './Shell.module-view.css'

export default deskUI.view(
  'Shell',
  ($input, $send) => {
  const views = $input.views
    const props = $input
    const palette = deskUI.cell(null)
    const practice = deskUI.cell(null)
    const focused = deskUI.cell(false)
    function showPractice() {
      dismiss()
      practice.value.open()
    }
    function toggleFocus() {
      focused.value = !focused.value
      if (mobile.value) dismiss()
    }
    const appearance = [
      {
        value: 'system',
        label: '跟随系统',
        icon: Monitor,
      },
      {
        value: 'light',
        label: '浅色',
        icon: Sun,
      },
      {
        value: 'dark',
        label: '深色',
        icon: Moon,
      },
    ]
    const systemTheme = matchMedia('(prefers-color-scheme: dark)')
    const systemDark = deskUI.cell(systemTheme.matches)
    const panel = deskUI.binding($input, 'panel')
    const smallScreen = matchMedia('(max-width: 899px)')
    const mobile = deskUI.cell(smallScreen.matches)
    const open = deskUI.cell(!mobile.value)
    const side = deskUI.cell(null)
    const tools = [
      {
        name: 'GitDesk',
        port: 4315,
        label: '版本管理',
        icon: GitBranch,
        color: '#bb4c24',
      },
      {
        name: 'DockDesk',
        port: 4316,
        label: '容器管理',
        icon: Container,
        color: '#1666cb',
      },
      {
        name: 'DevDesk',
        port: 4317,
        label: '开发者工具箱',
        icon: CodeXml,
        color: '#7950c7',
      },
    ]
    const otherTools = tools.filter((t) => t.name !== appName)
    const dialog = deskUI.cell(null)
    const section = deskUI.cell('')
    const toast = deskUI.cell(null)
    const accents = [
      { GitDesk: '#bb4c24', DockDesk: '#1666cb', DevDesk: '#7950c7' }[appName],
      '#2465c6',
      '#8050c8',
      '#078263',
      '#c55523',
    ]
    const prefKey = appName + '.ui'
    let saved
    try {
      saved = JSON.parse(localStorage.getItem(prefKey))
    } catch {
      /* Use defaults in private browsing. */
    }
    const home = deskUI.cell(initialView('', saved?.home, views).id)
    const currentView = deskUI.derive(() => props.openTabs.find((t) => t.active)?.id)
    const ui = deskUI.derive(() => ({
      mode: mode.value,
      accent: accent.value,
      tight: tight.value,
      font: font.value,
      width: sideWidth.value,
      home: home.value,
    }))
    const savedHere = deskUI.cell(true)
    function applySettings(update) {
      const next = {
        ...ui.value,
        ...update,
      }
      mode.value = next.mode
      accent.value = next.accent
      font.value = next.font
      tight.value = next.tight
      sideWidth.value = next.width
      home.value = next.home
      savePrefs()
    }
    function startView() {
      // Only the initial load can open a static view or a confirmation dialog.
      const { id } = initialView(location.hash, home.value, views)
      if (id === views[0].id) return
      const target = [...props.openTabs, ...props.actions].find((item) => item.id === id)
      if (target && !target.disabled) target.run()
    }
    const mode = deskUI.cell(appearance.some((t) => t.value === saved?.mode) ? saved.mode : 'system')
    const dark = deskUI.derive(() => (mode.value === 'system' ? systemDark.value : mode.value === 'dark'))
    const sideWidth = deskUI.cell(
      Number.isFinite(saved?.width) && saved.width >= 214 && saved.width <= 430 ? saved.width : 254,
    )
    function clampSide(value) {
      sideWidth.value = Math.max(214, Math.min(430, Math.round(value)))
    }
    function keyboardResize(e) {
      if (e.key === 'ArrowLeft') clampSide(sideWidth.value - 12)
      else if (e.key === 'ArrowRight') clampSide(sideWidth.value + 12)
      else if (e.key === 'Home') clampSide(214)
      else if (e.key === 'End') clampSide(430)
      else if (e.key === 'Enter') clampSide(254)
      else return
      e.preventDefault()
    }
    function resize(evt) {
      if (evt.type === 'pointerdown') evt.currentTarget.setPointerCapture(evt.pointerId)
      if (evt.currentTarget.hasPointerCapture(evt.pointerId)) {
        clampSide(evt.clientX - 54)
      }
    }
    const accent = deskUI.cell(accents.includes(saved?.accent) ? saved.accent : accents[0])
    const tight = deskUI.cell(saved?.tight === true)
    const font = deskUI.cell([13, 14, 15].includes(saved?.font) ? saved.font : 13)
    const cmd = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
    const keymap = [
      ['订单实训', 'Alt + F1'],
      ['命令面板', cmd + ' + Shift + P'],
      ['上一个 / 下一个标签', 'Alt + PgUp / PgDn'],
      ['搜索侧栏', cmd + ' + K'],
      ['展开或收起侧栏', cmd + ' + B'],
      ['打开快捷键', 'F1'],
      ['关闭对话框', 'Esc'],
    ]
    let timer
    let saveTimer
    function resetPrefs() {
      home.value = views[0].id
      section.value = 'prefs'
      mode.value = 'system'
      accent.value = accents[0]
      font.value = 13
      tight.value = false
      sideWidth.value = 254
    }
    function assignTheme() {
      systemDark.value = systemTheme.matches
    }
    function toggleTheme() {
      mode.value = dark.value ? 'light' : 'dark'
    }
    function cycleTab(step) {
      const current = props.openTabs.findIndex((t) => t.active)
      const length = props.openTabs.length
      if (length > 1) props.openTabs[(current + length + step) % length].run()
    }
    const commands = deskUI.derive(() => [
      ...(suite
        ? otherTools.map((tool) => ({
            id: 'open-' + tool.name,
            label: '打开 ' + tool.name,
            alias: tool.label,
            group: '开发工具',
            icon: tool.icon,
            run: () => window.open('http://127.0.0.1:' + tool.port, '_blank', 'noopener,noreferrer'),
          }))
        : []),
      ...props.actions.map((item) => ({
        ...item,
        group: '常用操作',
      })),
      {
        id: 'desk-practice',
        label: '订单实训',
        group: '工作区',
        alias: '练习 教学',
        icon: BookOpen,
        shortcut: 'Alt + F1',
        run: showPractice,
      },
      {
        id: 'desk-focus',
        label: focused.value ? '退出专注模式' : '专注模式',
        group: '工作区',
        icon: focused.value ? Minimize : Maximize,
        run: toggleFocus,
      },
      ...props.nav.map((item) => ({
        ...item,
        id: 'nav-' + item.id,
        label: '打开' + item.label + '侧栏',
        group: '导航',
        run() {
          focused.value = false
          panel.value = item.id
          open.value = true
        },
      })),
      {
        id: 'search',
        label: '搜索侧栏',
        group: '导航',
        icon: Search,
        shortcut: cmd + ' + K',
        run: search,
      },
      {
        id: 'sidebar',
        label: open.value ? '收起侧栏' : '展开侧栏',
        group: '导航',
        icon: PanelLeftOpen,
        shortcut: cmd + ' + B',
        run: () => {
          focused.value = false
          open.value = !open.value
        },
      },
      {
        id: 'theme',
        label: dark.value ? '切换到浅色模式' : '切换到深色模式',
        alias: '外观 主题',
        group: '工作区',
        icon: dark.value ? Sun : Moon,
        run: toggleTheme,
      },
      {
        id: 'start-settings',
        label: '启动与迁移',
        alias: '导出设置 导入设置 入口 链接 启动页',
        group: '工作区',
        icon: PanelsTopLeft,
        run: () => show('launch'),
      },
      {
        id: 'settings',
        label: '界面设置',
        group: '工作区',
        icon: Settings2,
        run: () => show('prefs'),
      },
      {
        id: 'help',
        label: '快捷键与帮助',
        shortcut: 'F1',
        group: '工作区',
        icon: CircleHelp,
        run: () => show('help'),
      },
    ])
    deskUI.track(
      [dark, accent, tight, font],
      () => {
        document.documentElement.dataset.theme = dark.value ? 'dark' : 'light'
        const style = document.documentElement.style
        style.setProperty('--brand', accent.value)
        style.setProperty('--tree-height', tight.value ? '28px' : '33px')
        style.fontSize = font.value + 'px'
      },
      {
        immediate: true,
      },
    )
    function savePrefs() {
      clearTimeout(saveTimer)
      saveTimer = undefined
      try {
        localStorage.setItem(prefKey, JSON.stringify(ui.value))
        savedHere.value = true
      } catch {
        savedHere.value = false
      }
    }
    deskUI.track([mode, accent, tight, font, home], savePrefs)
    deskUI.track(sideWidth, () => {
      clearTimeout(saveTimer)
      saveTimer = setTimeout(savePrefs, 150)
    })
    function mediaChange() {
      mobile.value = smallScreen.matches
      open.value = !mobile.value
    }
    function dismiss() {
      if (mobile.value) open.value = false
    }
    function pick(id) {
      if (panel.value === id && open.value) open.value = false
      else {
        panel.value = id
        open.value = true
      }
    }
    async function search() {
      focused.value = false
      open.value = true
      await deskUI.afterPaint()
      let input = side.value.querySelector('input:not([type=checkbox]):not([type=radio])')
      if (!input) {
        panel.value = props.nav[0].id
        await deskUI.afterPaint()
        input = side.value.querySelector('input')
      }
      input?.focus()
      input?.select()
    }
    function show(name) {
      section.value = name
      dialog.value.showModal()
    }
    function onKey(evt) {
      if (evt.defaultPrevented || evt.isComposing || document.querySelector('dialog[open], .overlay')) return
      const mod = (evt.ctrlKey || evt.metaKey) && !evt.shiftKey && !evt.altKey
      if (evt.key === 'Escape' && focused.value) {
        evt.preventDefault()
        return toggleFocus()
      }
      if (evt.key === 'Escape' && mobile.value && open.value) return dismiss()
      if (evt.target.closest?.('.xterm')) return
      if ((evt.ctrlKey || evt.metaKey) && evt.shiftKey && !evt.altKey && evt.key.toLowerCase() === 'p')
        palette.value.open()
      else if (evt.altKey && !evt.ctrlKey && !evt.metaKey && ['PageUp', 'PageDown'].includes(evt.key))
        cycleTab(evt.key === 'PageUp' ? -1 : 1)
      else if (mod && evt.key.toLowerCase() === 'k') search()
      else if (mod && evt.key.toLowerCase() === 'b') {
        focused.value = false
        open.value = !open.value
      } else if (evt.altKey && evt.key === 'F1') showPractice()
      else if (evt.key === 'F1') show('help')
      else return
      evt.preventDefault()
    }
    function onSideClick(evt) {
      if (evt.target.closest('.tree-row:not([aria-expanded])')) dismiss()
    }
    function onNotice(event) {
      toast.value = event.detail
      clearTimeout(timer)
      timer = setTimeout(() => {
        toast.value = null
      }, 4000)
    }
    // A tab that only viewed a demo must not overwrite a newer preference from another tab.
    function savePending() {
      if (saveTimer !== undefined) savePrefs()
    }
    const events = {
      pagehide: savePending,
      keydown: onKey,
      'desk-notice': onNotice,
      'desk-dismiss-sidebar': dismiss,
    }
    deskUI.mountEffect(() => {
      deskUI.afterPaint(startView)
      systemTheme.addEventListener('change', assignTheme)
      smallScreen.addEventListener('change', mediaChange)
      for (const [key, fn] of Object.entries(events)) window.addEventListener(key, fn)
    })
    deskUI.cleanupEffect(() => {
      savePending()
      clearTimeout(timer)
      systemTheme.removeEventListener('change', assignTheme)
      smallScreen.removeEventListener('change', mediaChange)
      for (const [key, fn] of Object.entries(events)) window.removeEventListener(key, fn)
    })
    return () => (
      <>
        <div
          {...deskUI.attributeProps($input)}
          data-ui-8d3d6c34={''}
          className={deskUI.classes('desk', {
            expanded: open.value,
            focused: focused.value,
          })}
          style={deskUI.styles({
            '--side-width': sideWidth.value + 'px',
          })}
        >
          <header data-ui-8d3d6c34={''} className={'desk-head'}>
            <div data-ui-8d3d6c34={''} className={'wordmark'}>
              <img data-ui-8d3d6c34={''} width={'31'} height={'31'} src={'/mark.svg'} alt={''} />
              <strong data-ui-8d3d6c34={''}>{appName}</strong>
            </div>
            {suite ? (
              <React.Fragment>
                <button
                  data-ui-8d3d6c34={''}
                  popoverTarget={'workspace-apps'}
                  aria-label={'切换工具'}
                  className={'switcher'}
                >
                  <PanelsTopLeft data-ui-8d3d6c34={''} size={16} />
                  <span data-ui-8d3d6c34={''}>{'本地工作区'}</span>
                  <ChevronDown data-ui-8d3d6c34={''} size={12} />
                </button>
                <div data-ui-8d3d6c34={''} id={'workspace-apps'} popover={''}>
                  <strong data-ui-8d3d6c34={''}>{'墨圆开发工具'}</strong>
                  {deskUI.entries(otherTools).map(([tool], $index0) => (
                    <a
                      data-ui-8d3d6c34={''}
                      key={tool.name}
                      href={'http://127.0.0.1:' + tool.port}
                      target={'_blank'}
                      rel={'noopener noreferrer'}
                      onClick={($event: any) => {
                        $event.currentTarget.parentElement.hidePopover()
                      }}
                    >
                      <span
                        data-ui-8d3d6c34={''}
                        className={'app-icon'}
                        style={deskUI.styles({
                          background: tool.color,
                        })}
                      >
                        <deskUI.Dynamic data-ui-8d3d6c34={''} as={tool.icon} size={16} />
                      </span>
                      <span data-ui-8d3d6c34={''}>
                        {deskUI.text(tool.name)}{' '}
                        <small data-ui-8d3d6c34={''}>{deskUI.text(tool.label)}</small>
                      </span>
                      <ArrowUpRight data-ui-8d3d6c34={''} size={14} className={'muted'} />
                    </a>
                  ))}
                </div>
              </React.Fragment>
            ) : (
              <div data-ui-8d3d6c34={''} className={'location'}>
                <PanelsTopLeft data-ui-8d3d6c34={''} size={15} />
                {' 本地工作区'}
              </div>
            )}
            <button
              data-ui-8d3d6c34={''}
              title={'切换侧栏'}
              aria-label={'切换侧栏'}
              aria-expanded={open.value}
              className={'icon-btn collapse'}
              onClick={($event: any) => {
                open.value = !open.value
              }}
            >
              <deskUI.Dynamic
                data-ui-8d3d6c34={''}
                as={open.value ? PanelLeftClose : PanelLeftOpen}
                size={17}
              />
            </button>
            <div data-ui-8d3d6c34={''} className={'spacer'} />
            <button
              data-ui-8d3d6c34={''}
              aria-label={'命令面板'}
              title={'命令面板 (' + cmd + ' + Shift + P)'}
              className={'command-trigger'}
              onClick={($event: any) => {
                palette.value.open()
              }}
            >
              <Search data-ui-8d3d6c34={''} size={15} />
              <span data-ui-8d3d6c34={''}>{'搜索操作和标签'}</span>
              <kbd data-ui-8d3d6c34={''}>
                {deskUI.text(cmd)}
                {' ⇧ P'}
              </kbd>
            </button>
            <div data-ui-8d3d6c34={''} className={'spacer second-space'} />
            <div data-ui-8d3d6c34={''} className={'desk-tools'}>
              {$input.tools}
            </div>
            <div data-ui-8d3d6c34={''} className={'utilities'}>
              <button
                data-ui-8d3d6c34={''}
                title={dark.value ? '切换到浅色模式' : '切换到深色模式'}
                aria-label={dark.value ? '切换到浅色模式' : '切换到深色模式'}
                onClick={toggleTheme}
                className={'icon-btn'}
              >
                <deskUI.Dynamic data-ui-8d3d6c34={''} as={dark.value ? Sun : Moon} size={17} />
              </button>
              <button
                data-ui-8d3d6c34={''}
                title={'快捷键与帮助'}
                aria-label={'快捷键与帮助'}
                className={'icon-btn'}
                onClick={($event: any) => {
                  show('help')
                }}
              >
                <CircleHelp data-ui-8d3d6c34={''} size={18} />
              </button>
              <button
                data-ui-8d3d6c34={''}
                title={'界面设置'}
                aria-label={'界面设置'}
                className={'icon-btn'}
                onClick={($event: any) => {
                  show('prefs')
                }}
              >
                <Settings2 data-ui-8d3d6c34={''} size={18} />
              </button>
            </div>
          </header>
          {mobile.value && open.value ? (
            <button data-ui-8d3d6c34={''} aria-label={'收起菜单'} onClick={dismiss} className={'veil'} />
          ) : null}
          <nav data-ui-8d3d6c34={''} aria-label={'工作区导航'} className={'rail'}>
            {deskUI.entries($input.nav).map(([item], $index1) => (
              <button
                data-ui-8d3d6c34={''}
                key={item.id}
                aria-pressed={open.value && item.id === panel.value}
                title={item.label}
                onClick={($event: any) => {
                  pick(item.id)
                }}
              >
                <deskUI.Dynamic data-ui-8d3d6c34={''} as={item.icon} size={19} strokeWidth={1.8} />
                {deskUI.text(item.label)}
              </button>
            ))}
            <div data-ui-8d3d6c34={''} className={'rule'} />
            <button data-ui-8d3d6c34={''} title={'搜索侧栏'} onClick={search}>
              <Search data-ui-8d3d6c34={''} size={18} />
              {'搜索'}
            </button>
            <div data-ui-8d3d6c34={''} className={'spacer'} />
            <button
              data-ui-8d3d6c34={''}
              className={'rail-settings'}
              onClick={($event: any) => {
                dismiss()
                palette.value.open()
              }}
            >
              <Keyboard data-ui-8d3d6c34={''} size={18} />
              {'操作'}
            </button>
            <button
              data-ui-8d3d6c34={''}
              className={'rail-settings'}
              onClick={($event: any) => {
                show('prefs')
              }}
            >
              <Settings2 data-ui-8d3d6c34={''} size={18} />
              {'界面'}
            </button>
            {suite ? (
              <button
                data-ui-8d3d6c34={''}
                popoverTarget={'workspace-apps'}
                title={'切换工具'}
                className={'rail-switch'}
              >
                <PanelsTopLeft data-ui-8d3d6c34={''} size={18} />
                {'切换'}
              </button>
            ) : null}
            <span data-ui-8d3d6c34={''} title={'墨圆开发工具'} className={'seal'}>
              {'墨'}
            </span>
          </nav>
          <aside
            data-ui-8d3d6c34={''}
            ref={deskUI.attach(side)}
            onClick={onSideClick}
            className={'desk-sidebar'}
            style={deskUI.styles(open.value ? {} : { display: 'none' })}
          >
            {$input.sidebar}
          </aside>
          {open.value && !mobile.value ? (
            <div
              data-ui-8d3d6c34={''}
              title={'拖动调整侧栏宽度，双击恢复'}
              tabIndex={0}
              role={'separator'}
              aria-label={'侧栏宽度'}
              aria-orientation={'vertical'}
              aria-valuemin={214}
              aria-valuemax={430}
              aria-valuenow={sideWidth.value}
              onKeyDown={keyboardResize}
              onPointerDown={resize}
              onPointerMove={resize}
              className={'desk-grip'}
              onDoubleClick={($event: any) => {
                sideWidth.value = 254
              }}
            />
          ) : null}
          <main data-ui-8d3d6c34={''} inert={mobile.value && open.value} className={'desk-main'}>
            {$input.children}
          </main>
          <footer data-ui-8d3d6c34={''} className={'desk-status'}>
            <div data-ui-8d3d6c34={''} className={'metrics'}>
              {$input.status}
            </div>
            <div data-ui-8d3d6c34={''} className={'spacer'} />
            <button
              data-ui-8d3d6c34={''}
              title={'订单实训 (Alt + F1)'}
              aria-label={'订单实训'}
              onClick={showPractice}
            >
              <BookOpen data-ui-8d3d6c34={''} size={14} />
              <span data-ui-8d3d6c34={''} className={'optional'}>
                {'实训'}
              </span>
            </button>
            <button
              data-ui-8d3d6c34={''}
              title={focused.value ? '退出专注模式 (Esc)' : '专注模式'}
              aria-label={focused.value ? '退出专注模式' : '专注模式'}
              onClick={toggleFocus}
            >
              <deskUI.Dynamic data-ui-8d3d6c34={''} as={focused.value ? Minimize : Maximize} size={14} />
              {focused.value ? (
                <span data-ui-8d3d6c34={''} className={'optional'}>
                  {'退出专注'}
                </span>
              ) : null}
            </button>
            <ServiceStatus data-ui-8d3d6c34={''} />
            <button
              data-ui-8d3d6c34={''}
              title={'快捷键与帮助'}
              onClick={($event: any) => {
                show('help')
              }}
            >
              <Keyboard data-ui-8d3d6c34={''} size={14} />
              {' 快捷键'}
            </button>
          </footer>
        </div>
        <Practice exercises={$input.exercises} {...deskUI.attributeProps($input)} data-ui-8d3d6c34={''} ref={deskUI.attach(practice)} />
        <CommandPalette
          {...deskUI.attributeProps($input)}
          data-ui-8d3d6c34={''}
          ref={deskUI.attach(palette)}
          commands={commands.value}
          tabs={$input.openTabs}
        />
        <dialog
          {...deskUI.attributeProps($input)}
          data-ui-8d3d6c34={''}
          ref={deskUI.attach(dialog)}
          aria-labelledby={'workspace-dialog-title'}
          className={'desk-dialog'}
          onClick={($event: any) => {
            if ($event.target === $event.currentTarget) {
              dialog.value.close()
            }
          }}
        >
          <div data-ui-8d3d6c34={''} className={'dialog-inner'}>
            <div data-ui-8d3d6c34={''} className={'dialog-title'}>
              <span data-ui-8d3d6c34={''} id={'workspace-dialog-title'}>
                {deskUI.text(section.value === 'help' ? '快捷键与帮助' : '界面设置')}
              </span>
              <button
                data-ui-8d3d6c34={''}
                aria-label={'关闭'}
                className={'icon-btn'}
                onClick={($event: any) => {
                  dialog.value.close()
                }}
              >
                <X data-ui-8d3d6c34={''} size={17} />
              </button>
            </div>
            {section.value !== 'help' ? (
              <div data-ui-8d3d6c34={''} role={'group'} aria-label={'设置类别'} className={'pref-pages'}>
                <button
                  data-ui-8d3d6c34={''}
                  aria-pressed={section.value === 'prefs'}
                  onClick={($event: any) => {
                    section.value = 'prefs'
                  }}
                >
                  {'外观'}
                </button>
                <button
                  data-ui-8d3d6c34={''}
                  aria-pressed={section.value === 'launch'}
                  onClick={($event: any) => {
                    section.value = 'launch'
                  }}
                >
                  {'启动与迁移'}
                </button>
              </div>
            ) : null}
            {!savedHere.value ? (
              <p data-ui-8d3d6c34={''} role={'alert'} className={'storage-error'}>
                {'无法保存本机偏好，本次修改仅在此页生效。'}
              </p>
            ) : null}
            {section.value === 'launch' ? (
              <StartPrefs views={views}
                data-ui-8d3d6c34={''}
                app={appName}
                accents={accents}
                ui={ui.value}
                current={currentView.value}
                onApply={applySettings}
              />
            ) : section.value === 'prefs' ? (
              <React.Fragment>
                <div data-ui-8d3d6c34={''} role={'group'} aria-label={'外观模式'} className={'appearance'}>
                  {deskUI.entries(appearance).map(([option], $index2) => (
                    <button
                      data-ui-8d3d6c34={''}
                      key={option.value}
                      aria-pressed={mode.value === option.value}
                      onClick={($event: any) => {
                        mode.value = option.value
                      }}
                    >
                      <deskUI.Dynamic data-ui-8d3d6c34={''} as={option.icon} size={17} />
                      {deskUI.text(option.label)}
                    </button>
                  ))}
                </div>
                <div data-ui-8d3d6c34={''} className={'pref'}>
                  {'强调色'}
                  <div data-ui-8d3d6c34={''} className={'options'}>
                    {deskUI.entries(accents).map(([color, i], $index3) => (
                      <button
                        data-ui-8d3d6c34={''}
                        key={color}
                        aria-pressed={accent.value === color}
                        aria-label={['默认', '蓝色', '紫色', '绿色', '橙色'][i]}
                        className={'swatch'}
                        style={deskUI.styles({
                          background: color,
                        })}
                        onClick={($event: any) => {
                          accent.value = color
                        }}
                      >
                        {accent.value === color ? <Check data-ui-8d3d6c34={''} size={15} /> : null}
                      </button>
                    ))}
                  </div>
                </div>
                <div data-ui-8d3d6c34={''} className={'pref'}>
                  {'基础字号'}
                  <div data-ui-8d3d6c34={''} className={'options'}>
                    {deskUI.entries([13, 14, 15]).map(([size], $index4) => (
                      <button
                        data-ui-8d3d6c34={''}
                        key={size}
                        aria-pressed={font.value === size}
                        className={deskUI.classes('btn sm', {
                          chosen: font.value === size,
                        })}
                        onClick={($event: any) => {
                          font.value = size
                        }}
                      >
                        {deskUI.text(size)}
                        {' px'}
                      </button>
                    ))}
                  </div>
                </div>
                <div data-ui-8d3d6c34={''} className={'pref'}>
                  {'侧栏间距'}
                  <div data-ui-8d3d6c34={''} className={'options'}>
                    <button
                      data-ui-8d3d6c34={''}
                      aria-pressed={!tight.value}
                      className={deskUI.classes('btn sm', {
                        chosen: !tight.value,
                      })}
                      onClick={($event: any) => {
                        tight.value = false
                      }}
                    >
                      {'标准'}
                    </button>
                    <button
                      data-ui-8d3d6c34={''}
                      aria-pressed={tight.value}
                      className={deskUI.classes('btn sm', {
                        chosen: tight.value,
                      })}
                      onClick={($event: any) => {
                        tight.value = true
                      }}
                    >
                      {'紧凑'}
                    </button>
                  </div>
                </div>
              </React.Fragment>
            ) : (
              <React.Fragment>
                {deskUI.entries(keymap).map(([[name, key]], $index5) => (
                  <div data-ui-8d3d6c34={''} key={key} className={'shortcut'}>
                    {deskUI.text(name)}
                    <kbd data-ui-8d3d6c34={''}>{deskUI.text(key)}</kbd>
                  </div>
                ))}
                <div data-ui-8d3d6c34={''} className={'tips'}>
                  {$input.help}
                </div>
              </React.Fragment>
            )}
            <div data-ui-8d3d6c34={''} className={'dialog-credit'}>
              墨圆 · {appName} v{deskUI.text(version)}{' '}
              {section.value !== 'help' ? (
                <button data-ui-8d3d6c34={''} onClick={resetPrefs} className={'btn sm ghost'}>
                  <RotateCcw data-ui-8d3d6c34={''} size={13} />
                  {'恢复默认'}
                </button>
              ) : null}
            </div>
          </div>
        </dialog>
        {toast.value ? (
          <div
            {...deskUI.attributeProps($input)}
            data-ui-8d3d6c34={''}
            role={'status'}
            className={deskUI.classes('desk-toast', toast.value.type)}
          >
            <deskUI.Dynamic
              data-ui-8d3d6c34={''}
              as={
                toast.value.type === 'error' ? CircleAlert : toast.value.type === 'info' ? Info : CircleCheck
              }
              size={17}
            />
            <span data-ui-8d3d6c34={''}>{deskUI.text(toast.value.message)}</span>
            <button
              data-ui-8d3d6c34={''}
              aria-label={'关闭提示'}
              onClick={($event: any) => {
                toast.value = null
              }}
            >
              <X data-ui-8d3d6c34={''} size={15} />
            </button>
          </div>
        ) : null}
      </>
    )
  },
  () => ({ actions: (() => [])(), openTabs: (() => [])() }),
)
