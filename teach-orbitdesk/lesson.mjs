export default {
  id:'orbit', name:'OrbitDesk', icon:'Orbit', color:'#096970', title:'星团引力模拟', tag:'N-body',
  summary:'让三维星团相遇，对照粒子数量、引力计算耗时和能量变化。', minutes:8, live:true,
  goal:'对比两种规模的全粒子引力计算',
  steps:['选择「双星团」，将粒子数设为 512，点击「运行模拟」。',
    '播放轨道或拖动时间轴，观察总能量与星团半径的变化。',
    '将粒子数改成 1,024，再次运行。在下方记录里核对相互作用数和每轮计算耗时。'],
  reason:'每个粒子要累加其余 N−1 个粒子的引力。粒子数翻倍，有向相互作用数接近 4 倍。实际耗时还受并行度和数据传输影响。',
  source:'engine.py'
}
