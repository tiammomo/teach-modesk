import { statSync } from 'node:fs'
import { seedDemo } from './db-demo.mjs'

const MAX_ROWS = 500
const MAX_FIELDS = 128
const MAX_BYTES = 2 * 1024 * 1024

function schema(rows) {
  if (rows.length > 5000) throw new Error('此数据库的字段超过 5,000 个，请缩小只读账户的访问范围。')
  const tables = new Map()
  for (const [namespace,name,kind,column,type,pk] of rows) {
    const key = JSON.stringify([namespace,name])
    if (!tables.has(key)) tables.set(key, { namespace,name,kind,columns:[] })
    tables.get(key).columns.push({ name:column, type, pk:!!pk })
  }
  return [...tables.values()]
}

function cell(value) {
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint' && Number.isSafeInteger(Number(value))) return Number(value)
  if (value instanceof Uint8Array) return `[二进制 · ${value.length} 字节]`
  if (value instanceof Date && !isNaN(value)) return value.toISOString()
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

function collect(fields) {
  if (fields.length > MAX_FIELDS) throw new Error(`结果列数超过 ${MAX_FIELDS}，请指定需要的字段。`)
  const columns = fields.map(f => f.name)
  const rows = []
  let bytes = Buffer.byteLength(JSON.stringify(columns))
  return {
    data: { columns,rows,truncated:false },
    push(row) {
      if (rows.length >= MAX_ROWS) return false
      const record = row.map(cell)
      bytes += Buffer.byteLength(JSON.stringify(record))
      if (bytes > MAX_BYTES) {
        if (!rows.length) throw new Error('单行结果超过 2 MiB，请减少查询字段。')
        return false
      }
      rows.push(record)
      return true
    },
  }
}

function result(fields, iterable) {
  const output = collect(fields)
  for (const row of iterable) {
    if (!output.push(row)) {
      output.data.truncated = true
      break
    }
  }
  return output.data
}

async function sqlite(config, sql) {
  const { DatabaseSync } = await import('node:sqlite')
  const demo = config.engine === 'demo'
  if (!demo && !statSync(config.path).isFile()) throw new Error('请选择一个 SQLite 数据库文件。')
  const db = new DatabaseSync(demo ? ':memory:' : config.path, {readOnly:!demo, allowExtension:false})
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA hard_heap_limit=100663296;')
    if (demo) seedDemo(db)
    db.exec('PRAGMA query_only=ON')
    if (!sql) {
      const stmt = db.prepare(`
        SELECT '',m.name,m.type,p.name,p.type,p.pk
        FROM sqlite_schema m JOIN pragma_table_info(m.name) AS p
        WHERE m.type IN ('table','view') AND m.name NOT LIKE 'sqlite_%'
        ORDER BY m.type,m.name,p.cid LIMIT 5001`)
      stmt.setReturnArrays(true)
      return schema(stmt.all())
    }
    const stmt = db.prepare(sql)
    stmt.setReturnArrays(true)
    stmt.setReadBigInts(true)
    return result(stmt.columns(),stmt.iterate())
  } finally {
    db.close()
  }
}

function networkOptions({host,port,database,user,password,tls,ca}) {
  const ssl = tls ? { rejectUnauthorized:true, verifyIdentity:true } : false
  if (ssl && ca) ssl.ca=ca
  return {host,port,database,user,password,ssl}
}

async function postgres(config, sql, plan) {
  const { default:pg } = await import('pg')
  const client = new pg.Client({...networkOptions(config),connectionTimeoutMillis:6000})
  try {
    await client.connect()
    await client.query('BEGIN READ ONLY')
    await client.query("SET LOCAL statement_timeout='8s'")
    await client.query("SET LOCAL lock_timeout='2s'")
    if (!sql) {
      const columns = await client.query({ rowMode:'array', text:`
        SELECT c.table_schema,c.table_name,
          CASE WHEN t.table_type='VIEW' THEN 'view' ELSE 'table' END,
          c.column_name,c.data_type,EXISTS(
            SELECT 1 FROM pg_catalog.pg_constraint pk
            JOIN pg_catalog.pg_class r ON r.oid=pk.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid=r.relnamespace
            WHERE pk.contype='p' AND n.nspname=c.table_schema AND r.relname=c.table_name
              AND c.ordinal_position=ANY(pk.conkey))
        FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema,table_name)
        WHERE c.table_schema NOT IN ('pg_catalog','information_schema')
        ORDER BY c.table_schema,c.table_name,c.ordinal_position LIMIT 5001` })
      return schema(columns.rows)
    }
    if (plan) {
      // EXPLAIN cannot be wrapped in DECLARE. Use the extended protocol to
      // require one statement here too. Keep JSON text intact for copying.
      const response=await client.query({
        queryMode:'extended',rowMode:'array',text:sql,
        types:{ getTypeParser:() => value => value },
      })
      return result(response.fields,response.rows)
    }
    await client.query({queryMode:'extended', text:'DECLARE desk NO SCROLL CURSOR FOR '+sql})
    const page = await client.query({rowMode:'array', text:`FETCH FORWARD ${MAX_ROWS+1} FROM desk`})
    return result(page.fields,page.rows)
  } finally {
    await client.end().catch(() => {})
  }
}

async function mysql(config, sql, plan) {
  const { default:driver } = await import('mysql2')
  const connection = driver.createConnection({
    ...networkOptions(config),connectTimeout:6000,rowsAsArray:true,dateStrings:true,
    multipleStatements:false,supportBigNumbers:true,bigNumberStrings:true,flags:['-LOCAL_FILES'],
  })
  const client = connection.promise()
  try {
    await client.query('START TRANSACTION READ ONLY')
    if (!sql) {
      const [columns] = await client.query(`
        SELECT '',c.table_name,IF(t.table_type='VIEW','view','table'),c.column_name,
          c.column_type,c.column_key='PRI'
        FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema,table_name)
        WHERE c.table_schema=DATABASE()
        ORDER BY c.table_name,c.ordinal_position LIMIT 5001`)
      return schema(columns)
    }
    // Bound work on the server even if a client disconnects before the first row.
    try {
      await client.query('SET SESSION max_execution_time=8000')
    } catch (e) {
      if (e.code !== 'ER_UNKNOWN_SYSTEM_VARIABLE') throw e
      await client.query('SET SESSION max_statement_time=8')
    }
    // Keep EXPLAIN text intact even when the driver reports a JSON column.
    const query = connection.query(plan ? { sql, jsonStrings:true } : sql)
    let fields
    query.on('fields', value => { fields=value })
    let output
    for await (const row of query.stream()) {
      output ??= collect(fields)
      if (!output.push(row)) {
        output.data.truncated = true
        break
      }
    }
    if (!fields) throw new Error('没有返回结果集。')
    return (output ?? collect(fields)).data
  } catch (error) {
    if (error.code==='PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED' || /Server requested authentication using/i.test(error.message)) {
      throw new Error('MySQL 身份验证需要安全连接。请启用 TLS，并在使用私有证书时填写可信 CA。')
    }
    throw error
  } finally {
    connection.destroy()
  }
}

process.once('message', async ({config,sql,plan}) => {
  try {
    const start = performance.now()
    const execute = config.engine === 'postgres' ? postgres : config.engine === 'mysql' ? mysql : sqlite
    const data = await execute(config,sql,plan)
    if (plan && data.truncated) throw new Error('执行计划超过 500 行或 2 MiB，请简化查询。')
    if (sql) data.ms = Math.round((performance.now()-start)*10)/10
    process.send({data})
  } catch (e) {
    const message = String(e.message || '连接或查询失败')
    const safe = config.password ? message.replaceAll(config.password,'***') : message
    process.send({error:safe.slice(0,500)})
  }
})
