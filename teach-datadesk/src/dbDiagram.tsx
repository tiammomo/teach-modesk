import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  Table2,
  KeyRound,
  Link2,
  ArrowUpRight,
  ArrowRight,
  Minus,
  Plus,
  Scan,
  LocateFixed,
  Hash,
  CalendarDays,
  Type,
} from 'lucide-react'
import { diagram, tableLabel } from './dbRelations'
import './dbDiagram.module-view.css'

export default deskUI.view('dbDiagram', ($input, $send) => {
  const props = $input
  const emit = $send
  const map = deskUI.derive(() => diagram(props.center, props.links, props.selected, props.field))
  const viewport = deskUI.cell()
  const bounds = deskUI.cell({
    width: 0,
    height: 0,
  })
  const manual = deskUI.cell(null)
  const scale = deskUI.derive(() => {
    const fit = Math.min(bounds.value.width / map.value.width, bounds.value.height / map.value.height, 1.08)
    return manual.value ?? Math.max(bounds.value.width < 660 ? 0.76 : 0.64, fit)
  })
  const px = (n) => n + 'px'
  const observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect
    if (width && height)
      bounds.value = {
        width,
        height,
      }
  })
  deskUI.mountEffect(() => observer.observe(viewport.value))
  deskUI.cleanupEffect(() => observer.disconnect())
  function centerView() {
    const area = viewport.value
    if (!area) return
    const main = map.value.main
    area.scrollTo(
      (main.x + main.width / 2) * scale.value - area.clientWidth / 2,
      (main.y + main.height / 2) * scale.value - area.clientHeight / 2,
    )
  }
  deskUI.track(
    () => props.center,
    () => {
      manual.value = null
    },
  )
  deskUI.track([bounds, scale, () => props.center], () => deskUI.afterPaint(centerView), {
    immediate: true,
  })
  function changeZoom(amount) {
    manual.value = Math.min(1.6, Math.max(0.3, Math.round((scale.value + amount) * 100) / 100))
  }
  function fitAll() {
    manual.value = Math.min(
      1.08,
      bounds.value.width / map.value.width,
      bounds.value.height / map.value.height,
    )
    deskUI.afterPaint(centerView)
  }
  function reset() {
    manual.value = null
    deskUI.afterPaint(centerView)
  }
  function keydown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === '-' || event.key === '_') changeZoom(-0.1)
    else if (event.key === '+' || event.key === '=') changeZoom(0.1)
    else if (event.key === '0') reset()
    else return
    event.preventDefault()
  }
  let drag
  function start(event) {
    if (event.button !== 0 || event.pointerType !== 'mouse' || event.target.closest('button,.wire')) return
    const area = viewport.value
    drag = {
      x: area.scrollLeft + event.clientX,
      y: area.scrollTop + event.clientY,
    }
    area.setPointerCapture(event.pointerId)
  }
  function move(event) {
    const area = viewport.value
    if (area.hasPointerCapture(event.pointerId) && drag)
      area.scrollTo(drag.x - event.clientX, drag.y - event.clientY)
  }
  function icon(box, column) {
    if (column.pk) return KeyRound
    if (box.keys.has(column.name)) return Link2
    if (/int|real|float|decimal|num|double/i.test(column.type)) return Hash
    if (/time|date/i.test(column.type)) return CalendarDays
    return Type
  }
  function role(box, column) {
    return [column.pk ? '主键' : '', box.keys.has(column.name) ? '外键' : ''].filter(Boolean).join(' · ')
  }
  function highlight(box, column) {
    return (box.side === 'center' || box.link === props.selected) && box.required.has(column.name)
  }
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-8b4c25ec={''}
        aria-label="外键图"
        className="db-diagram"
        onKeyDown={keydown}
      >
        <div data-ui-8b4c25ec={''} className="canvas-head">
          <span data-ui-8b4c25ec={''}>
            <span data-ui-8b4c25ec={''} className="dot" />
            {'直接关联 · '}
            {deskUI.text($input.links.length)}
          </span>
          {$input.links.length >= map.value.cards.length ? (
            <span data-ui-8b4c25ec={''}>
              {'图中显示 '}
              {deskUI.text(map.value.cards.length - 1)}
              {' 条，选择其余关系可切换'}
            </span>
          ) : (
            <span data-ui-8b4c25ec={''}>
              {'外键 '}
              <ArrowRight data-ui-8b4c25ec={''} size={14} />
              {' 引用目标'}
            </span>
          )}
        </div>
        <div
          data-ui-8b4c25ec={''}
          ref={deskUI.attach(viewport)}
          tabIndex={0}
          role="region"
          aria-label={'关系画布，可用方向键滚动，加减键缩放，0 复位'}
          className="canvas-pan"
          onPointerDown={start}
          onPointerMove={move}
        >
          <div
            data-ui-8b4c25ec={''}
            className="sizer"
            style={deskUI.styles({
              width: px(map.value.width * scale.value),
              height: px(map.value.height * scale.value),
            })}
          >
            <div
              data-ui-8b4c25ec={''}
              className="canvas"
              style={deskUI.styles({
                width: px(map.value.width),
                height: px(map.value.height),
                transform: 'scale(' + scale.value + ')',
              })}
            >
              <svg
                data-ui-8b4c25ec={''}
                viewBox={'0 0 ' + map.value.width + ' ' + map.value.height}
                aria-hidden="true"
              >
                {deskUI.entries(map.value.paths).map(([path], $index0) => (
                  <g
                    data-ui-8b4c25ec={''}
                    key={path.line + '-' + path.link.id}
                    className={deskUI.classes('wire', {
                      current: path.active,
                    })}
                    onClick={() => {
                      emit('select', path.link)
                    }}
                  >
                    <path data-ui-8b4c25ec={''} d={path.line} className="hit" />
                    <path data-ui-8b4c25ec={''} d={path.line} className="edge" />
                    <circle data-ui-8b4c25ec={''} cx={path.x1} cy={path.y1} r="4" />
                    <path
                      data-ui-8b4c25ec={''}
                      d={'M ' + (path.x2 - 10) + ' ' + (path.y2 - 5) + ' l 9 5 -9 5 z'}
                    />
                  </g>
                ))}
              </svg>
              {deskUI.entries(map.value.cards).map(([box], $index1) => (
                <article
                  data-ui-8b4c25ec={''}
                  key={box.link?.id ?? 'main'}
                  data-table={tableLabel(box.table)}
                  className={deskUI.classes([
                    'entity',
                    box.side,
                    {
                      picked: box.link && box.link === $input.selected,
                    },
                  ])}
                  style={deskUI.styles({
                    left: px(box.x),
                    top: px(box.y),
                    width: px(box.width),
                    height: px(box.height),
                  })}
                >
                  <deskUI.Dynamic
                    data-ui-8b4c25ec={''}
                    as={box.link ? 'button' : 'div'}
                    title={box.link ? '聚焦 ' + tableLabel(box.table) : tableLabel(box.table)}
                    aria-label={box.link ? '聚焦 ' + tableLabel(box.table) : null}
                    className="entity-title"
                    onClick={() => {
                      box.link && emit('jump', box.table)
                    }}
                  >
                    <Table2 data-ui-8b4c25ec={''} size={16} />
                    <strong data-ui-8b4c25ec={''} className="truncate mono">
                      {deskUI.text(tableLabel(box.table))}
                    </strong>
                    {!box.link ? (
                      <span data-ui-8b4c25ec={''} className="center-badge">
                        {'中心表'}
                      </span>
                    ) : (
                      <ArrowUpRight data-ui-8b4c25ec={''} size={15} />
                    )}
                  </deskUI.Dynamic>
                  <deskUI.Dynamic
                    data-ui-8b4c25ec={''}
                    as={box.link ? 'button' : 'div'}
                    aria-label={box.link ? '查看与 ' + tableLabel(box.table) + ' 的关联' : null}
                    aria-pressed={box.link ? $input.selected === box.link : null}
                    className="entity-body"
                    onClick={() => {
                      box.link && emit('select', box.link)
                    }}
                  >
                    {deskUI.entries(box.fields).map(([c], $index2) => (
                      <deskUI.Dynamic
                        data-ui-8b4c25ec={''}
                        key={c.name}
                        as={box.link ? 'span' : 'button'}
                        title={[c.name, c.type, role(box, c)].filter(Boolean).join(' · ')}
                        className={deskUI.classes('field', {
                          highlight: highlight(box, c),
                        })}
                        onClick={() => {
                          !box.link && emit('column', c.name)
                        }}
                      >
                        <deskUI.Dynamic
                          data-ui-8b4c25ec={''}
                          as={icon(box, c)}
                          size={14}
                          className={deskUI.classes({
                            key: c.pk,
                            foreign: !c.pk && box.keys.has(c.name),
                          })}
                        />
                        <span data-ui-8b4c25ec={''} className="mono truncate">
                          {deskUI.text(c.name)}
                        </span>
                        <small data-ui-8b4c25ec={''} className="truncate mono">
                          {deskUI.text(c.type)}
                        </small>
                      </deskUI.Dynamic>
                    ))}
                    {box.extra ? (
                      <span data-ui-8b4c25ec={''} className="extra">
                        {'另有 '}
                        {deskUI.text(box.extra)}
                        {' 个字段'}
                      </span>
                    ) : null}
                  </deskUI.Dynamic>
                </article>
              ))}
            </div>
          </div>
        </div>
        <div data-ui-8b4c25ec={''} className="canvas-foot">
          <span data-ui-8b4c25ec={''} className="legend">
            <KeyRound data-ui-8b4c25ec={''} size={13} className="key" />
            {'主键'}
            <Link2 data-ui-8b4c25ec={''} size={14} className="foreign" />
            {'外键'}
          </span>
          <span data-ui-8b4c25ec={''} className="spacer" />
          <div data-ui-8b4c25ec={''} className="zoom">
            <button
              data-ui-8b4c25ec={''}
              title="缩小关系图"
              disabled={scale.value <= 0.3}
              className="icon-btn"
              onClick={() => {
                changeZoom(-0.1)
              }}
            >
              <Minus data-ui-8b4c25ec={''} size={15} />
            </button>
            <button
              data-ui-8b4c25ec={''}
              title="恢复默认缩放"
              className="percentage"
              onClick={() => {
                reset()
              }}
            >
              {deskUI.text(Math.round(scale.value * 100))}
              {'%'}
            </button>
            <button
              data-ui-8b4c25ec={''}
              title="放大关系图"
              disabled={scale.value >= 1.6}
              className="icon-btn"
              onClick={() => {
                changeZoom(0.1)
              }}
            >
              <Plus data-ui-8b4c25ec={''} size={15} />
            </button>
            <button
              data-ui-8b4c25ec={''}
              title="适应画布"
              className="icon-btn"
              onClick={() => {
                fitAll()
              }}
            >
              <Scan data-ui-8b4c25ec={''} size={15} />
            </button>
            <button
              data-ui-8b4c25ec={''}
              title="定位中心表"
              className="icon-btn"
              onClick={() => {
                centerView()
              }}
            >
              <LocateFixed data-ui-8b4c25ec={''} size={15} />
            </button>
          </div>
        </div>
      </section>
    </>
  )
})
