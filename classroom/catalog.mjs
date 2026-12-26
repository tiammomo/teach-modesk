import gpu from '../teach-gpudesk/lesson.mjs'
import vector from '../teach-vectordesk/lesson.mjs'
import train from '../teach-traindesk/lesson.mjs'
import llm from '../teach-llmdesk/lesson.mjs'
import vision from '../teach-visiondesk/lesson.mjs'
import video from '../teach-videodesk/lesson.mjs'
import orbit from '../teach-orbitdesk/lesson.mjs'

export const tracks = [
  {id:'order', name:'订单数据核对', icon:'ReceiptText', title:'从一笔订单开始', lead:'调试接口，查询数据库，再核对订单里的每一件商品。', list:['api','data','dev']},
  {id:'incident', name:'服务故障排查', icon:'Activity', title:'订单成功，通知却没到', lead:'从终端日志和容器状态中寻找线索，跟踪请求并恢复消息投递。', list:['shell','dock','log','queue']},
  {id:'engineering', name:'工程基础练习', icon:'Blocks', title:'从一次改动到一次验证', lead:'核对提交里的代码和测试，模拟缓存过期，再整理设备记录。', list:['git','cache','lan']},
  {id:'compute', name:'GPU 与机器学习', icon:'Gpu', title:'从显卡实测到模型推理', lead:'测量本机性能，在向量库找相似商品，训练图形分类器，再对比两种解码方式。', list:['gpu','vector','train','llm']},
  {id:'visual', name:'图像与物理模拟', icon:'ScanLine', title:'从像素到星团', lead:'给商品图去底色，标出短片中的镜头切换，再用引力计算模拟星团的运动。', list:['vision','video','orbit']}
]
export const courses = [
  {
    id:'api', name:'ApiDesk', icon:'Layers', color:'#5546d8', title:'接口调试', tag:'HTTP',
    summary:'构建请求、切换环境，校验返回的 JSON 数据。', minutes:6,
    goal:'识别一条业务状态不符合预期的响应',
    steps:['打开「查询订单列表」，在响应区选择「校验」。','将查询参数 status 改成 shipping，重新发送。','对比 HTTP 状态和字段预期，尝试修正第一条预期值。'],
    question:'为什么返回 200 仍有校验失败？',options:['响应头不支持 JSON','首条记录状态和预期不一致','接口没有返回正文'], answer:1,
    reason:'HTTP 200 表示这次请求成功。字段规则仍要求 completed，实际值已经是 shipping。', source:'src/response-checks.mjs'
  },
  {
    id:'data',name:'DataDesk',icon:'Database',color:'#087b73',title:'数据库查询',tag:'SQL',
    summary:'浏览表结构，运行只读 SQL，筛选和导出结果。',minutes:8,
    goal:'把订单详情与数据库记录对上',
    steps:['打开「订单明细」查询，找到结果区的搜索框。','输入 MO20261208108，点击行号查看详情。','对照订单号，核对客户、城市和订单金额。'],
    question:'这笔订单的城市和金额是什么？',options:['上海 · 1299','杭州 · 429','杭州 · 599'],answer:2,
    reason:'MO20261208108 对应杭州的林知夏，订单总额为 599。筛选只作用于已读取的结果。',source:'server/db-demo.mjs'
  },
  {
    id:'shell',name:'ShellDesk',icon:'SquareTerminal',color:'#3859ba',title:'终端与会话',tag:'SSH',
    summary:'用分屏终端查目录、读访问日志，练习定位错误。',minutes:7,
    goal:'从访问日志中找出一条失败的请求',
    steps:['打开 web-01 的本地演示终端。','逐行输入 cd logs、pwd 和 cat access.log，每行按回车。','核对正常订单与 unknown 的路径，找出失败记录。'],
    question:'哪个请求返回了 404？',options:['/demo/v1/orders/unknown','/demo/v1/health','/demo/v1/orders/MO20261208108'],answer:0,
    reason:'日志里 unknown 对应的资源不存在。健康检查与示例订单的请求都返回了 200。',source:'src/ssh-demo.js'
  },
  {
    id:'git',name:'GitDesk',icon:'GitBranch',color:'#af421b',title:'版本管理',tag:'Git',
    summary:'追踪提交和文件差异，动手合并冲突代码。',minutes:8,
    goal:'找出修复退款统计的提交和回归测试',
    steps:['在 order-service 的提交图中选择退款修复 b842a90。','对照 src/orders/summary.ts 修改前后的判断。','查看 tests/summary.test.ts，找出新增测试覆盖的情形。'],
    question:'统计实收金额时，应保留哪类订单？',options:['只要有支付时间即可','已支付且未退款','已退款或未支付'],answer:1,
    reason:'需要同时满足支付条件、排除退款。修复业务逻辑后还应验证退款场景的测试。',source:'src/App.tsx'
  },
  {
    id:'dock',name:'DockDesk',icon:'Container',color:'#156bba',title:'容器管理',tag:'Docker',
    summary:'查看容器、镜像、Compose 项目和运行日志。',minutes:7,
    goal:'定位通知积压，并确认演示容器已恢复',
    steps:['打开 orders-api 的日志，搜索 notify。','在 moyuan-store 中查看已停止的 notify-worker。','假设邮件依赖已恢复，启动该演示容器，查看新增日志。'],
    question:'哪个信号能直接说明队列已经排空？',options:['接口返回 HTTP 200','镜像存在','日志出现 pending=0'],answer:2,
    reason:'容器启动不代表积压已经清空。新的 pending=0 日志才是队列排空的直接证据。',source:'src/demo.mjs'
  },
  {
    id:'dev',name:'DevDesk',icon:'Braces',color:'#8848be',title:'开发工具箱',tag:'JSON',
    summary:'格式化数据、比较配置、转换时间戳和处理图片。',minutes:5,
    goal:'用 JSON 核对订单总额',
    steps:['进入「JSON 格式化」，载入订单示例。','找到 items 中的键盘与鼠标，读取 price 和 qty。','逐项相乘后相加，与 amount 比较。'],
    question:'哪一项是商品合计的正确计算方式？',options:['429 × 1 + 170 × 1','429 × 170','只读取第一件商品的价格'],answer:0,
    reason:'两件商品各买一件，总计 599。换成自己的数据时还要核对优惠、税费和配送费。',source:'src/catalog.js'
  },
  {
    id:'lan',name:'LanDesk',icon:'Network',color:'#0d7985',title:'网络设备台账',tag:'LAN',
    summary:'在虚拟局域网里核对设备归属、状态和事件。',minutes:6,
    goal:'为新加入的投影仪确认归属',
    steps:['记录初始设备数与待确认数量。','使用「模拟新设备」，在待确认中打开新增的设备。','名称填写会议室投影，归属填行政，确认并保存，再查看事件。'],
    question:'只确认这台新设备后，待确认数量是多少？',options:['3 台','2 台','0 台'],answer:1,
    reason:'初始有 2 台待确认，新增 1 台后为 3 台，完成确认后回到 2 台。台账归属和在线状态互相独立。',source:'web/demo.js'
  },
  {
    id:'log',name:'LogDesk',icon:'Logs',color:'#2865ce',title:'日志与链路',tag:'Trace',
    summary:'用时间分布、服务筛选和请求链路追踪异常。',minutes:7,live:true,
    goal:'追踪通知依赖的失败与重试',
    steps:['在示例日志中查找订单 MO20261208108 或 tr-order-108。','找到通知依赖返回 503 的错误，打开请求链路。','沿着同一个追踪标识查看后续重试成功的记录。'],
    reason:'同一条请求链路串起失败与后续成功。跨工具的示例彼此独立，本次练习只使用 LogDesk 的日志。',source:'App.tsx'
  },
  {
    id:'cache',name:'CacheDesk',icon:'Layers3',color:'#b7383c',title:'缓存与过期',tag:'Redis',
    summary:'编辑多种类型的缓存键，拨动虚拟时钟验证过期。',minutes:6,live:true,
    goal:'为订单缓存设置生存时间',
    steps:['选择 order:MO20261208108，查看哈希字段。','点击「设置过期时间」，选择 10 秒并应用。','将虚拟时钟推进 10 秒，检查这个键是否已经过期。'],
    reason:'过期时间由虚拟时钟驱动，推进时间后，达到过期时刻的键会被移除。',source:'App.tsx'
  },
  {
    id:'queue',name:'QueueDesk',icon:'Workflow',color:'#7845d0',title:'消息队列',tag:'MQ',
    summary:'发布并消费消息，处理重试、死信和手动确认。',minutes:8,live:true,
    goal:'恢复投递失败的订单通知',
    steps:['在通知队列中找出死信 QD-0108，核对 503 原因。','恢复模拟邮件服务，将死信重新入队。','模拟消费这条消息，确认处理成功后发送 ACK。'],
    reason:'消息重新入队后仍需消费和确认。重试前应排除依赖故障，并考虑重复投递的影响。',source:'App.tsx'
  },
  gpu, vector, train, llm, vision, video, orbit
]
export const byId=Object.fromEntries(courses.map(item=>[item.id,item]))
export const routeFor=id=>tracks.find(t=>t.list.includes(id))
export const trackMinutes=track=>track.list.reduce((total,key)=>total+byId[key].minutes,0)
