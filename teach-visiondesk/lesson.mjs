export default {
  id:'vision', name:'VisionDesk', icon:'ScanLine', color:'#08776c', title:'图像处理', tag:'WebGL',
  summary:'保留轮廓、去除底色，拖动分隔线检查前后差异。', minutes:8, live:true,
  goal:'把示例相机从绿色背景中分离',
  steps:['保留默认的相机照片，启用「去除底色」。','点击「处理图像」，检查背景是否出现透明棋盘格。','拖动对比线，让结果区域占画面七成以上。'],
  reason:'色键按像素与目标颜色的距离设置透明度。容差过大时，与底色相近的主体也会被抹去。',
  source:'filter.mjs'
}
