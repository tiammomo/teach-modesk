import {
  Braces, FileJson2, FileCog, Table2, FileDiff, Binary, Link2, CalendarClock,
  Fingerprint, QrCode, ImageDown, AlignLeft, Database, Regex, CodeXml, CalendarDays, FileText, Palette, FileSpreadsheet, Dices, ListTree, FileType2, Route, ChartColumn
} from 'lucide-react'

const order = `{
  "order_no":"MO20261208108","status":"completed",
  "customer":{"name":"林知夏","city":"杭州"},
  "items":[
    {"sku":"KB-01","name":"机械键盘","price":429,"qty":1},
    {"sku":"MS-04","name":"无线鼠标","price":170,"qty":1}
  ],
  "amount":599,"paid":true,"refund":null,
  "channel":"微信小程序",
  "created_at":"2026-12-08T15:30:00+08:00"
}`

const codec = {encode:'编码',decode:'解码'}
const orderQuery = '订单号=MO20261208108&城市=杭州'
const v1 = `[orders]
region = "east"
retry = 1
timeout = 30
cache = false`
const v2 = `[orders]
region = "east"
retry = 3
timeout = 30
cache = true
ttl = 60`
export const tools = [
  { id:'json', icon:Braces, group:'数据与配置', label:'JSON 格式化', alias:'json 压缩 校验 排序', modes:{pretty:'格式化',min:'压缩',sort:'键名排序'}, sample:order },
  { id:'tree', icon:ListTree, group:'数据与配置', label:'JSON 树浏览', alias:'json tree pointer 查询 路径 节点 查找' },
  { id:'types', icon:FileType2, group:'数据与配置', label:'JSON 转 TypeScript', alias:'ts 类型 生成 数组 接口 推断' },
  { id:'jsonl', icon:FileJson2, group:'数据与配置', label:'JSONL 转换', alias:'ndjson json lines 日志 按行 数组 数据集', modes:{json:'JSONL → 数组',jsonl:'数组 → JSONL'},
    sample:'{"order_no":"MO20261208108","status":"completed","amount":599}\n{"order_no":"MO20261208109","status":"shipping","amount":1299}' },
  { id:'config', icon:FileCog, group:'数据与配置', label:'配置转换', alias:'yaml yml toml json 校验', sample:v2 },
  { id:'xml', icon:CodeXml, group:'数据与配置', label:'XML 格式化', alias:'xml 校验 缩进', modes:{pretty:'格式化',min:'压缩'}, sample:'<orders><order id="MO20261208108"><city>杭州</city><amount currency="CNY">599</amount><status>completed</status></order></orders>' },
  { id:'sheet', icon:FileSpreadsheet, group:'数据与配置', label:'表格转换', alias:'xlsx Excel CSV JSON' },
  { id:'csv', icon:Table2, group:'数据与配置', label:'CSV 转换', alias:'表格 comma json', modes:{json:'CSV → JSON',csv:'JSON → CSV'},
    sample:'order_no,city,amount,status\nMO20261208108,杭州,599,completed\nMO20261208109,上海,1299,shipping' },
  { id:'sql', icon:Database, group:'数据与配置', label:'SQL 格式化', alias:'查询 mysql sqlite postgresql', modes:{sql:'SQL',mysql:'MySQL',postgresql:'PostgreSQL',sqlite:'SQLite'},
    sample:"select o.order_no, c.name, o.amount, o.status from orders o join customers c on o.customer_id = c.id where o.status='completed' and o.amount > 500 order by o.amount desc limit 50;" },
  { id:'base64', icon:Binary, group:'编码与生成', label:'Base64 编解码', alias:'utf8', modes:codec, sample:'墨圆商店 · 订单 MO20261208108' },
  { id:'url', icon:Link2, group:'编码与生成', label:'URL 编解码', alias:'encodeURIComponent 百分号 参数', modes:codec, sample:orderQuery },
  { id:'link', icon:Route, group:'编码与生成', label:'URL 解析', alias:'网址 参数 query 编辑 hash 编解码 片段' },
  { id:'time', icon:CalendarClock, group:'编码与生成', label:'时间戳转换', alias:'unix timestamp iso date 日期 时区', modes:{sec:'秒',ms:'毫秒',iso:'日期时间'}, sample:'1796715000' },
  { id:'cron', icon:CalendarDays, group:'编码与生成', label:'Cron 解析', alias:'计划任务 定时 表达式 时区' },
  { id:'mock', icon:Dices, group:'编码与生成', label:'模拟数据', alias:'订单 随机 测试数据' },
  { id:'uuid', icon:Fingerprint, group:'编码与生成', label:'UUID 生成', alias:'v4 guid 批量 随机' },
  { id:'regex', icon:Regex, group:'文本与图像', label:'正则测试', alias:'regex 正则表达式 查找 匹配 替换', sample:'订单 MO20261208108 · 已完成 599 元\n订单 MO20261208109 · 已发货 1299 元', modes:{matches:'匹配详情', replace:'替换预览'} },
  { id:'markdown', icon:FileText, group:'文本与图像', label:'Markdown 预览', alias:'md 编辑 html 导出', modes:{preview:'实时预览', html:'HTML 源码'},
    sample:'# 订单核对记录\n\n订单号 **MO20261208108** · 杭州\n\n| 商品 | 数量 | 金额 |\n| :--- | ---: | ---: |\n| 机械键盘 | 1 | 429 |\n| 无线鼠标 | 1 | 170 |\n\n> 已核对金额合计 599 元。\n\n## 下一步\n\n- 对比接口返回状态\n- 检查物流变更时间' },
  { id:'diff', icon:FileDiff, group:'文本与图像', label:'文本对比', alias:'diff 差异 比较', sample:v1, target:v2 },
  { id:'stats', icon:ChartColumn, group:'文本与图像', label:'文本统计', alias:'字数 中文 词频 行数 字节 单词 长度' },
  { id:'lines', icon:AlignLeft, group:'文本与图像', label:'行处理', alias:'去重 排序 空白', modes:{unique:'逐行去重',sort:'升序排列',trim:'去空行与首尾空白'}, sample:'MO20261208108\nMO20261208110\nMO20261208108\nMO20261208109' },
  { id:'color', icon:Palette, group:'文本与图像', label:'颜色转换', alias:'hex rgb hsl 取色 对比度 色值' },
  { id:'qr', icon:QrCode, group:'文本与图像', label:'二维码', alias:'qrcode 生成 识别 扫描' },
  { id:'image', icon:ImageDown, group:'文本与图像', label:'图片压缩', alias:'png webp jpeg jpg 转换 格式' }
]
