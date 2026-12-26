export const exercises = [
  {
    "id": "json",
    "label": "核对订单",
    "title": "两项商品的金额合计是多少？",
    "step": "在 JSON 格式化示例中展开 items，把每项单价乘以数量，再核对 amount。",
    "options": [
      "429",
      "599",
      "769"
    ],
    "correct": 1,
    "explain": "两件商品各买一件，429 加 170 等于 599。",
    "hint": "逐项核对 price 和 qty。"
  },
  {
    "id": "compare",
    "label": "对比变更",
    "title": "修改后配置里的重试次数是多少？",
    "step": "查看文本对比工具的默认示例，在差异结果里搜索 retry，区分新增行和移除行。",
    "options": [
      "3",
      "1",
      "60"
    ],
    "correct": 0,
    "explain": "加号行将 retry 从 1 改为 3，60 对应缓存时长。",
    "hint": "检查带加号的 retry 行。"
  },
  {
    "id": "sheet",
    "label": "导出范围",
    "title": "将 52 行订单按金额排序后直接导出，能得到多少行数据？",
    "step": "打开表格转换的订单示例，查看下一页，再核对导出按钮上的行数。不要输入筛选词。",
    "options": [
      "30 行",
      "22 行",
      "52 行"
    ],
    "correct": 2,
    "explain": "分页只影响预览，导出会包括所有匹配行。",
    "hint": "清空筛选词，比较底栏总行数和导出按钮。"
  }
]
