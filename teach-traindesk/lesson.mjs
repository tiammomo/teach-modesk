export default {
  id:'train', name:'TrainDesk', title:'图像分类训练', tag:'LoRA',
  icon:'Brain', color:'#7141b1', minutes:12, live:true,
  summary:'训练图形分类器，观察损失与测试准确率，比较全量训练和低秩微调。',
  goal:'用更少的参数完成一次微调',
  steps:[
    '保留默认样本与网络，选择「全量训练」并开始训练。',
    '选择「LoRA 微调」，保持其他参数不变，再训练一次。',
    '在版本对照中比较两次训练的可训练参数量与测试准确率。'
  ],
  reason:'LoRA 只更新低秩矩阵。这里的两种方法从同一份预训练权重出发，使用相同的训练集和测试集。',
  source:'engine.py'
}
