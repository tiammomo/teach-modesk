export default {
  id:'vector', name:'VectorDesk', icon:'ScanSearch', color:'#1468ae', title:'商品相似检索', tag:'Top-1',
  summary:'搜索相近商品图，用百万级向量库比较单条和批量检索的速度。', minutes:7, live:true,
  goal:'比较单条与批量查询，找出受噪声影响的检索结果',
  steps:['在「相似图片」中点选商品作为查询图，观察相似度排名。',
    '将每批查询数设为 32，点击「运行检索」，比较两行吞吐量。',
    '把噪声标准差调到 0.30，再次运行。展开检索明细，核对首位结果与源商品。'],
  reason:'批量查询能复用库向量。匹配原商品的比例衡量本次检索效果，CPU 与 CUDA 一致率衡量计算结果是否相符，二者可以不同。',
  source:'engine.py'
}
