// Each connection/refresh reads three bounded sets on the same read-only
// connection. No catalog query interpolates a user-supplied identifier.
const sqlite = {
  columns: `
    SELECT '',m.name,m.type,p.name,p.type,p.pk
    FROM sqlite_schema m JOIN pragma_table_info(m.name) AS p
    WHERE m.type IN ('table','view') AND m.name NOT LIKE 'sqlite_%'
    ORDER BY m.type,m.name,p.cid LIMIT 5001`,
  foreignKeys: `
    SELECT '',m.name,f.id,f.seq+1,f."from",'',f."table",f."to"
    FROM sqlite_schema m JOIN pragma_foreign_key_list(m.name) AS f
    WHERE m.type='table' AND m.name NOT LIKE 'sqlite_%'
    ORDER BY m.name,f.id,f.seq LIMIT 5001`,
  indexes: `
    SELECT '',m.name,i.name,c.seqno+1,c.name,i."unique",i.origin='pk',i.partial
    FROM sqlite_schema m JOIN pragma_index_list(m.name) AS i JOIN pragma_index_info(i.name) AS c
    WHERE m.type='table' AND m.name NOT LIKE 'sqlite_%'
    ORDER BY m.name,i.name,c.seqno LIMIT 5001`,
}

const postgres = {
  columns: `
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
    ORDER BY c.table_schema,c.table_name,c.ordinal_position LIMIT 5001`,
  // information_schema.table_constraints can be empty for SELECT-only roles.
  // Resolve column pairs by the same subscript on both sides of the FK.
  foreignKeys: `
    SELECT n.nspname,t.relname,f.conname,k.pos,src.attname,tn.nspname,ref.relname,dst.attname
    FROM pg_catalog.pg_constraint f
    JOIN pg_catalog.pg_class t ON t.oid=f.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace
    JOIN pg_catalog.pg_class ref ON ref.oid=f.confrelid
    JOIN pg_catalog.pg_namespace tn ON tn.oid=ref.relnamespace
    CROSS JOIN LATERAL pg_catalog.generate_subscripts(f.conkey,1) AS k(pos)
    JOIN pg_catalog.pg_attribute src ON src.attrelid=t.oid AND src.attnum=f.conkey[k.pos]
    JOIN pg_catalog.pg_attribute dst ON dst.attrelid=ref.oid AND dst.attnum=f.confkey[k.pos]
    WHERE f.contype='f' AND n.nspname NOT IN ('pg_catalog','information_schema')
    ORDER BY n.nspname,t.relname,f.conname,k.pos LIMIT 5001`,
  indexes: `
    SELECT n.nspname,t.relname,idx.relname,k.pos,a.attname,i.indisunique,i.indisprimary,i.indpred IS NOT NULL
    FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class t ON t.oid=i.indrelid
    JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace
    JOIN pg_catalog.pg_class idx ON idx.oid=i.indexrelid
    CROSS JOIN LATERAL pg_catalog.unnest(i.indkey) WITH ORDINALITY AS k(num,pos)
    LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attnum=k.num
    WHERE i.indisvalid AND k.pos<=i.indnkeyatts AND n.nspname NOT IN ('pg_catalog','information_schema')
    ORDER BY n.nspname,t.relname,idx.relname,k.pos LIMIT 5001`,
}

const mysql = {
  columns: `
    SELECT '',c.table_name,IF(t.table_type='VIEW','view','table'),c.column_name,
      c.column_type,c.column_key='PRI'
    FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema,table_name)
    WHERE c.table_schema=DATABASE()
    ORDER BY c.table_name,c.ordinal_position LIMIT 5001`,
  foreignKeys: `
    SELECT '',table_name,constraint_name,ordinal_position,column_name,'',referenced_table_name,referenced_column_name
    FROM information_schema.key_column_usage
    WHERE table_schema=DATABASE() AND referenced_table_schema=DATABASE()
      AND referenced_table_name IS NOT NULL
    ORDER BY table_name,constraint_name,ordinal_position LIMIT 5001`,
  indexes: `
    SELECT '',table_name,index_name,seq_in_index,column_name,non_unique=0,index_name='PRIMARY',0
    FROM information_schema.statistics
    WHERE table_schema=DATABASE()
    ORDER BY table_name,index_name,seq_in_index LIMIT 5001`,
}

function groups(rows) {
  const map=new Map()
  for (const row of rows) {
    const id=JSON.stringify(row.slice(0,3))
    if (!map.has(id)) map.set(id,[])
    map.get(id).push(row)
  }
  return map.values()
}

export async function readSchema(engine,query) {
  const dialect=engine==='postgres' ? postgres : engine==='mysql' ? mysql : sqlite
  const columns=await query(dialect.columns)
  if (columns.length>5000) throw new Error('此数据库的字段超过 5,000 个，请缩小只读账户的访问范围。')
  // SQLite references can use a different ASCII case than their declarations.
  const canonical=dialect===sqlite ? s => s.replace(/[A-Z]/g,c => c.toLowerCase()) : s => s
  const key=(namespace,name) => JSON.stringify([namespace,canonical(name)])
  const tables=new Map()
  for (const [namespace,name,kind,column,type,pk] of columns) {
    const id=key(namespace,name)
    if (!tables.has(id)) tables.set(id,{
      table:{namespace,name,kind,columns:[],foreignKeys:[],indexes:[]},
      fields:new Map(),primary:[],
    })
    const item=tables.get(id)
    item.table.columns.push({name:column,type,pk:!!pk})
    item.fields.set(canonical(column),column)
    if (dialect===sqlite && pk) item.primary[pk-1]=column
  }
  const schema=[...tables.values()].map(item => item.table)
  async function metadata(sql) {
    // Optional metadata must not prevent normal browsing. Discard an entire
    // oversized set so a truncated multi-column key can never become a JOIN.
    try {
      const rows=await query(sql)
      if (rows.length<=5000) return groups(rows)
    } catch { /* unsupported catalog or insufficient privileges */ }
    for (const table of schema) table.metadataIncomplete=true
    return []
  }
  for (const group of await metadata(dialect.foreignKeys)) {
    const [namespace,name,constraint,,,refNamespace,refName]=group[0]
    const source=tables.get(key(namespace,name))
    if (!source) continue
    const target=tables.get(key(refNamespace,refName))
    const local=[], remote=[]
    for (const [,,,position,field,,,ref] of group) {
      const from=source.fields.get(canonical(field))
      const to=ref==null ? target?.primary[position-1] : target?.fields.get(canonical(ref))
      if (from==null || to==null || +position!==local.length+1 ||
          (ref==null && target.primary.length!==group.length)) break
      local.push(from)
      remote.push(to)
    }
    // Intersect both endpoints with the account-visible columns. Never
    // publish metadata from a hidden relation or guess a partial mapping.
    if (local.length!==group.length) {
      source.table.metadataIncomplete=true
      continue
    }
    source.table.foreignKeys.push({
      name:dialect===sqlite ? null : constraint,columns:local,
      target:{namespace:target.table.namespace,name:target.table.name},targetColumns:remote,
    })
  }
  for (const group of await metadata(dialect.indexes)) {
    const [namespace,name,index,,,unique,primary,partial]=group[0]
    const source=tables.get(key(namespace,name))
    if (!source) continue
    const fields=group.map(row => row[4]==null ? null : source.fields.get(canonical(row[4])))
    if (fields.includes(undefined) || group.some((row,i) => +row[3]!==i+1)) {
      source.table.metadataIncomplete=true
      continue
    }
    source.table.indexes.push({name:index,columns:fields,unique:!!+unique,primary:!!+primary,partial:!!+partial})
  }
  return schema
}
