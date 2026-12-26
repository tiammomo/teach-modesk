import { statSync } from 'node:fs'
import { seedDemo } from './db-demo.mjs'
import { readSchema } from './db-schema.mjs'

const MAX_ROWS = 500
const MAX_FIELDS = 128
const MAX_BYTES = 2 * 1024 * 1024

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

// The parent reserves each demo process for one authenticated connection.
let store
async function sqlite(config, sql) {
  const { DatabaseSync } = await import('node:sqlite')
  const demo = config.engine === 'demo'
  if (!demo && !statSync(config.path).isFile()) throw new Error('请选择一个 SQLite 数据库文件。')
  const db = store ?? new DatabaseSync(demo ? ':memory:' : config.path, {readOnly:!demo, allowExtension:false})
  try {
    if (!store) {
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA hard_heap_limit=100663296;')
      if (demo) seedDemo(db)
      db.exec('PRAGMA query_only=ON')
      if (demo) store = db
    }
    if (!sql) {
      // A private immutable demo needs no transaction spanning catalog reads.
      if (!demo) db.exec('BEGIN')
      return await readSchema(config.engine, text => {
        const stmt=db.prepare(text)
        stmt.setReturnArrays(true)
        return stmt.all()
      })
    }
    const stmt = db.prepare(sql)
    stmt.setReturnArrays(true)
    stmt.setReadBigInts(true)
    return result(stmt.columns(),stmt.iterate())
  } finally {
    if (!store) db.close()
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
    if (!sql) return await readSchema(config.engine, async text =>
      (await client.query({rowMode:'array',text})).rows)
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
    if (!sql) return await readSchema(config.engine, async text => (await client.query(text))[0])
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

process.on('disconnect', () => process.exit())
process.on('message', async ({config,sql,plan}) => {
  try {
    if (store && config.engine !== 'demo') throw new Error('示例库连接无效。')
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
