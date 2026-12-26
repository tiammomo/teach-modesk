import { Cron } from 'croner'

const labels = ['秒','分钟','小时','日','月','星期']
const limits = ['0–59','0–59','0–23','1–31','1–12','0–7']
const names = {minute:'分钟', hour:'小时', second:'秒', month:'月', day:'日', dayOfWeek:'星期'}

export function cronPreview(expression, timezone, reference, count=5) {
  const fields = expression.trim().split(/\s+/)
  if (![5,6].includes(fields.length)) throw new Error('请输入 5 段表达式，或在最前面加秒，组成 6 段。')
  if (expression.length>160 || !fields.every(v=>/^[0-9a-z*,\/-]+$/i.test(v))) {
    throw new Error('使用数字、月份或星期缩写和 * , - / 组合。')
  }
  if (fields.length===5) fields.unshift('0')
  if (!Number.isInteger(count) || count<1 || count>30) throw new Error('预览数量应在 1 到 30 之间。')
  const start = new Date(reference)
  if (!Number.isFinite(start.getTime())) throw new Error('请填写有效的参考时间。')
  const clock = new Intl.DateTimeFormat('sv-SE', {
    timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
  })
  const weekday = new Intl.DateTimeFormat('zh-CN',{timeZone:timezone,weekday:'short'})
  let schedule
  try {
    schedule = new Cron(fields.join(' '),{timezone,paused:true,domAndDow:false})
  } catch (error) {
    const match = /Invalid value for (\w+): (.+)/.exec(error.message)
    if (match) throw new Error((names[match[1]] || '字段') + '超出范围，请检查 ' + match[2] + '。')
    throw new Error('Cron 表达式无效，请检查数值、范围和步长。')
  }
  const runs = schedule.nextRuns(count,start).map(date=>({
    local:clock.format(date), weekday:weekday.format(date), utc:date.toISOString().slice(0,19).replace('T',' ')
  }))
  if (!runs.length) throw new Error('未找到后续执行时间，请确认日期和月份组合。')
  return {
    runs,
    parts:fields.map((value,i)=>({label:labels[i], range:limits[i], value})),
    either:fields[3]!=='*' && fields[5]!=='*'
  }
}
