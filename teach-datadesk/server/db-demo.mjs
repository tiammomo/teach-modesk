// The example is regenerated with the same data for every isolated job.
export function seedDemo(db) {
  db.exec(`
    CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, city TEXT, level TEXT);
    CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, category TEXT, price REAL);
    CREATE TABLE orders (
      id INTEGER PRIMARY KEY, order_no TEXT UNIQUE, customer_id INTEGER REFERENCES customers(id),
      product_id INTEGER REFERENCES products(id), quantity INTEGER, amount REAL, status TEXT,
      channel TEXT, created_at TEXT
    );
    CREATE TABLE inventory (product_id INTEGER PRIMARY KEY REFERENCES products(id), warehouse TEXT, stock INTEGER);
    CREATE TABLE payments (id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES orders(id), method TEXT, paid_at TEXT);
    CREATE TABLE shipments (id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES orders(id), carrier TEXT, city TEXT);
    CREATE VIEW daily_sales AS SELECT date(created_at) AS day, COUNT(*) AS orders,
      round(sum(amount), 2) AS revenue FROM orders WHERE status <> '已退款' GROUP BY day;
    CREATE VIEW product_sales AS SELECT p.name AS product, sum(quantity) AS units,
      round(sum(amount), 2) AS revenue FROM orders o JOIN products p ON p.id = o.product_id
      WHERE o.status <> '已退款' GROUP BY p.id;
  `)
  const names = ['林知夏','沈星河','顾清和','苏语桐','陈嘉禾','许安然','周慕白','宋云舒','王子墨','杨一帆','何青','温言']
  const cities = ['杭州','上海','北京','深圳','南京','成都','广州','武汉','厦门','重庆','大连','青岛']
  const statuses = ['已完成','运输中','待发货','已完成','已退款','运输中','已完成','待发货','已完成']
  const channels = ['微信小程序','品牌官网','线下门店','移动应用']
  const products = [
    ['晨雾机械键盘','数码',599],['山谷手冲壶','咖啡',268.5],['原木桌面支架','家居',129],
    ['木棉帆布包','配饰',89.9],['云朵阅读灯','家居',329],['旅行保温杯','出行',168],
    ['海岸蓝牙耳机','数码',798],['轻旅双肩包','出行',419],['方格笔记本','文具',36.5],
  ]
  const customer = db.prepare('INSERT INTO customers VALUES (?, ?, ?, ?)')
  names.forEach((name,i) => customer.run(i+1, name, cities[i], ['银卡','金卡','新会员'][i%3]))
  const product = db.prepare('INSERT INTO products VALUES (?, ?, ?, ?)')
  const inventory = db.prepare('INSERT INTO inventory VALUES (?, ?, ?)')
  products.forEach((p,i) => {
    product.run(i+1, ...p)
    inventory.run(i+1, ['华东仓','华南仓'][i%2], 231-i*17)
  })
  const order = db.prepare('INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const payment = db.prepare('INSERT INTO payments VALUES (?, ?, ?, ?)')
  const shipment = db.prepare('INSERT INTO shipments VALUES (?, ?, ?, ?)')
  for (let i = 0; i < 108; i++) {
    const id = 108 - i
    const date = new Date(Date.UTC(2026,11,8,16,42,18) - i*2065000 - Math.floor(i/12)*55000000)
    const stamp = date.toISOString().slice(0,19).replace('T',' ')
    const c = i % names.length
    const p = (i + Math.floor(i/9)) % products.length
    const qty = [1,2,1,3,1,1,2][i%7]
    const status = statuses[i%statuses.length]
    order.run(id, 'MO'+stamp.slice(0,10).replaceAll('-','')+String(id).padStart(3,'0'),
      c+1, p+1, qty, Number((products[p][2]*qty).toFixed(2)), status, channels[i%4], stamp)
    payment.run(id, id, ['微信支付','支付宝','银联'][i%3], stamp)
    if (status === '运输中' || status === '已完成') shipment.run(id, id, ['顺丰','京东物流'][i%2], cities[c])
  }
}
