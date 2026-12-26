package data

import (
	"context"
	"fmt"
	"strconv"
	"strings"
)

type tableKey struct {
	Namespace string `json:"namespace"`
	Name      string `json:"name"`
}
type column struct {
	Name string `json:"name"`
	Type string `json:"type"`
	PK   bool   `json:"pk"`
}
type foreignKey struct {
	Name          *string  `json:"name"`
	Columns       []string `json:"columns"`
	Target        tableKey `json:"target"`
	TargetColumns []string `json:"targetColumns"`
}
type index struct {
	Name    string    `json:"name"`
	Columns []*string `json:"columns"`
	Unique  bool      `json:"unique"`
	Primary bool      `json:"primary"`
	Partial bool      `json:"partial"`
}
type table struct {
	tableKey
	Kind               string       `json:"kind"`
	Columns            []column     `json:"columns"`
	ForeignKeys        []foreignKey `json:"foreignKeys"`
	Indexes            []index      `json:"indexes"`
	MetadataIncomplete bool         `json:"metadataIncomplete,omitempty"`
	fields             map[string]string
	primary            map[int]string
}

func number(v any) int {
	if flag, ok := v.(bool); ok && flag {
		return 1
	}
	n, _ := strconv.Atoi(fmt.Sprint(v))
	return n
}

// Match SQLite's ASCII-only case folding. PostgreSQL schemas and escaped
// names remain separate even if an identifier itself contains a dot.
func sqliteName(name string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' {
			return r + ('a' - 'A')
		}
		return r
	}, name)
}

func readSchema(ctx context.Context, engine string, query queryFunc) ([]*table, error) {
	dialect := sqliteCatalog
	local := engine == "sqlite" || engine == "demo"
	normalize := sqliteName
	if !local {
		normalize = func(s string) string { return s }
		if engine == "postgres" {
			dialect = postgresCatalog
		} else {
			dialect = mysqlCatalog
		}
	}
	key := func(ns, table any) tableKey { return tableKey{fmt.Sprint(ns), normalize(fmt.Sprint(table))} }
	columns := collector{metadataFields: 6}
	if err := query(dialect.columns, &columns); err != nil {
		return nil, err
	}
	visible := make(map[tableKey]*table)
	tables := make([]*table, 0)
	for _, row := range columns.Rows {
		id := key(row[0], row[1])
		t := visible[id]
		if t == nil {
			t = &table{
				tableKey: tableKey{id.Namespace, fmt.Sprint(row[1])}, Kind: fmt.Sprint(row[2]),
				ForeignKeys: []foreignKey{}, Indexes: []index{},
				fields: map[string]string{}, primary: map[int]string{},
			}
			visible[id] = t
			tables = append(tables, t)
		}
		name := fmt.Sprint(row[3])
		pk := number(row[5])
		t.Columns = append(t.Columns, column{name, fmt.Sprint(row[4]), pk != 0})
		t.fields[normalize(name)] = name
		if local && pk > 0 {
			t.primary[pk] = name
		}
	}
	// The two optional catalogs are ordered by relation, constraint and
	// ordinal. Discard a failed set and never infer a JOIN from a prefix.
	groups := func(sql string, visit func(*table, [][]any) bool) {
		out := collector{metadataFields: 8}
		if query(sql, &out) != nil {
			for _, t := range tables {
				t.MetadataIncomplete = true
			}
			return
		}
		for rows := out.Rows; len(rows) > 0; {
			id := key(rows[0][0], rows[0][1])
			n := 1
			for n < len(rows) && key(rows[n][0], rows[n][1]) == id && rows[n][2] == rows[0][2] {
				n++
			}
			if t := visible[id]; t != nil && !visit(t, rows[:n]) {
				t.MetadataIncomplete = true
			}
			rows = rows[n:]
		}
	}
	groups(dialect.foreignKeys, func(t *table, rows [][]any) bool {
		first := rows[0]
		targetKey := key(first[5], first[6])
		target := visible[targetKey]
		if target == nil {
			return false
		}
		fk := foreignKey{Target: target.tableKey}
		if !local {
			name := fmt.Sprint(first[2])
			fk.Name = &name
		}
		for i, row := range rows {
			if number(row[3]) != i+1 || key(row[5], row[6]) != targetKey {
				return false
			}
			src, ok := t.fields[normalize(fmt.Sprint(row[4]))]
			if !ok {
				return false
			}
			var dst string
			if row[7] == nil {
				if !local || len(target.primary) != len(rows) {
					return false
				}
				dst, ok = target.primary[i+1]
			} else {
				dst, ok = target.fields[normalize(fmt.Sprint(row[7]))]
			}
			if !ok {
				return false
			}
			fk.Columns = append(fk.Columns, src)
			fk.TargetColumns = append(fk.TargetColumns, dst)
		}
		t.ForeignKeys = append(t.ForeignKeys, fk)
		return true
	})
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	groups(dialect.indexes, func(t *table, rows [][]any) bool {
		first := rows[0]
		idx := index{Name: fmt.Sprint(first[2]), Unique: number(first[5]) != 0, Primary: number(first[6]) != 0, Partial: number(first[7]) != 0}
		for i, row := range rows {
			if number(row[3]) != i+1 {
				return false
			}
			var col *string
			if row[4] != nil {
				name, ok := t.fields[normalize(fmt.Sprint(row[4]))]
				if !ok {
					return false
				}
				col = &name
			}
			idx.Columns = append(idx.Columns, col)
		}
		t.Indexes = append(t.Indexes, idx)
		return true
	})
	return tables, ctx.Err()
}
