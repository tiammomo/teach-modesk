export default {
  id:'gpu',name:'GPUDesk',icon:'Gpu',color:'#136c69',title:'设备与性能',tag:'CUDA',
  summary:'跟踪设备负载，比较数据搬运与计算耗时。',minutes:6,live:true,
  goal:'观察计算量如何影响同一组数据的耗时',
  steps:['选择任意可用设备，保持默认数组长度，运行一次基准测试。','切换到另一种迭代次数，保持数组长度和计算设备不变，再运行一次。','查看两次实测记录。使用 CUDA 时，可再比较含传输和显存驻留的耗时。'],
  reason:'每个元素迭代更多次，计算量会增加，输入输出的字节数仍然相同。小任务的传输和启动开销可能比计算更大。',
  source:'engine.py'
}
