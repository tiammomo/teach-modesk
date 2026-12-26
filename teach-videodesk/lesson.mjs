export default {
  id:'video', name:'VideoDesk', icon:'Film', color:'#a3426d', title:'视频分析', tag:'WebCodecs',
  summary:'测量镜头变化，叠加字幕并导出 WebM 片段。', minutes:9, live:true,
  goal:'定位短片中的一次镜头切换',
  steps:['使用相机短片，点击「分析镜头」。','观察色差条形图，寻找明显高于周围的峰值。','点击「跳转」按钮中的一个，核对该帧的构图与字幕。'],
  reason:'相邻采样画面的 RGB 平均差异可以提示切镜。闪光或快速运动也会产生峰值，需要回看片段确认。',
  source:'model.mjs'
}
