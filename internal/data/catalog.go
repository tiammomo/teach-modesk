package data

// Metadata is read from the current account's visible columns. SQL is
// constant per dialect and never interpolates user-provided identifiers.
type catalog struct{ columns, foreignKeys, indexes string }

var sqliteCatalog = catalog{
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

var postgresCatalog = catalog{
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

var mysqlCatalog = catalog{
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
