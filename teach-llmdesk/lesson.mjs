export default {
  id:'llm', name:'LLMDesk', title:'语言模型推理', tag:'KV Cache',
  icon:'MessagesSquare', color:'#176399', minutes:10, live:true,
  summary:'逐词查看注意力与生成结果，比较量化、缓存与批处理。',
  goal:'验证 KV 缓存减少了重复计算',
  steps:[
    '保留内置微型模型，关闭 KV 缓存并运行推理。',
    '保持输入和其余参数不变，开启 KV 缓存后再次运行。',
    '对照生成内容、投影词元数和缓存大小。'
  ],
  reason:'开启缓存后，历史词元的键和值可直接复用。少算了投影也需要额外内存，小模型的总耗时仍会受传输与调度影响。',
  source:'engine.py'
}
