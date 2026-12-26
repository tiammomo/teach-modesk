-- Deterministic teaching data. The scratch database never contains user data.
BEGIN;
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
INSERT INTO customers VALUES
  (1,'林知夏','杭州','银卡'),(2,'沈星河','上海','金卡'),(3,'顾清和','北京','新会员'),
  (4,'苏语桐','深圳','银卡'),(5,'陈嘉禾','南京','金卡'),(6,'许安然','成都','新会员'),
  (7,'周慕白','广州','银卡'),(8,'宋云舒','武汉','金卡'),(9,'王子墨','厦门','新会员'),
  (10,'杨一帆','重庆','银卡'),(11,'何青','大连','金卡'),(12,'温言','青岛','新会员');
INSERT INTO products VALUES
  (1,'晨雾机械键盘','数码',599),(2,'山谷手冲壶','咖啡',268.5),(3,'原木桌面支架','家居',129),
  (4,'木棉帆布包','配饰',89.9),(5,'云朵阅读灯','家居',329),(6,'旅行保温杯','出行',168),
  (7,'海岸蓝牙耳机','数码',798),(8,'轻旅双肩包','出行',419),(9,'方格笔记本','文具',36.5);
INSERT INTO inventory SELECT id, CASE id%2 WHEN 1 THEN '华东仓' ELSE '华南仓' END, 231-(id-1)*17 FROM products;
WITH RECURSIVE series(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM series WHERE i<107),
sample AS (
 SELECT i,108-i AS oid,
 datetime('2026-12-08 16:42:18',printf('-%d seconds',i*2065+i/12*55000)) AS stamp,
 (i+i/9)%9+1 AS pid,
 CASE i%7 WHEN 1 THEN 2 WHEN 3 THEN 3 WHEN 6 THEN 2 ELSE 1 END AS qty
 FROM series
)
INSERT INTO orders
 SELECT oid, 'MO'||strftime('%Y%m%d',stamp)||printf('%03d',oid), i%12+1, pid, qty,
 round(price*qty,2),
 CASE i%9 WHEN 1 THEN '运输中' WHEN 5 THEN '运输中' WHEN 2 THEN '待发货'
   WHEN 7 THEN '待发货' WHEN 4 THEN '已退款' ELSE '已完成' END,
 CASE i%4 WHEN 0 THEN '微信小程序' WHEN 1 THEN '品牌官网' WHEN 2 THEN '线下门店' ELSE '移动应用' END,stamp
 FROM sample JOIN products ON pid=products.id;
INSERT INTO payments SELECT id,id,
 CASE (108-id)%3 WHEN 0 THEN '微信支付' WHEN 1 THEN '支付宝' ELSE '银联' END, created_at FROM orders;
INSERT INTO shipments SELECT o.id,o.id,CASE o.id%2 WHEN 0 THEN '顺丰' ELSE '京东物流' END,c.city
 FROM orders o JOIN customers c ON c.id=o.customer_id WHERE status IN ('运输中','已完成');
COMMIT;
