package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"strings"
	"unicode/utf8"
)

type BulkEdit struct {
	MACs  []string `json:"macs"`
	Owner *string  `json:"owner,omitempty"`
	Group *string  `json:"group,omitempty"`
	Known *bool    `json:"known,omitempty"`
}

// Omitted fields stay untouched. Reject null, repeated fields and case aliases
// so a malformed patch cannot silently apply just part of the requested edit.
func (cmd *BulkEdit) UnmarshalJSON(data []byte) error {
	var out BulkEdit
	remaining := map[string]any{
		"macs": &out.MACs, "owner": &out.Owner, "group": &out.Group, "known": &out.Known,
	}
	if !utf8.Valid(data) || readSnapshotFields(json.NewDecoder(bytes.NewReader(data)), remaining) != nil ||
		remaining["owner"] == nil && out.Owner == nil ||
		remaining["group"] == nil && out.Group == nil ||
		remaining["known"] == nil && out.Known == nil {
		return errors.New("批量修改字段格式不正确")
	}
	*cmd = out
	return nil
}

func (a *App) bulkEdit(cmd BulkEdit) (int, error) {
	if len(cmd.MACs) == 0 || len(cmd.MACs) > 512 {
		return 0, errors.New("请一次选择 1 至 512 台设备")
	}
	if cmd.Owner == nil && cmd.Group == nil && cmd.Known == nil {
		return 0, errors.New("请至少选择一项要修改的资料")
	}
	for _, v := range []*string{cmd.Owner, cmd.Group} {
		if v != nil && (!utf8.ValidString(*v) || !validText(*v, 48)) {
			return 0, errors.New("归属人和分组各限 48 个字符，请检查输入内容")
		}
	}

	a.Lock()
	defer a.Unlock()

	// Stage every selected MAC (including unchanged rows) before publishing.
	edits := make(map[string]Device, len(cmd.MACs))
	changed, owners, groups, known := 0, 0, 0, 0
	for _, raw := range cmd.MACs {
		k := normalizeMAC(raw)
		if k == "" {
			return 0, errors.New("所选设备的 MAC 地址无效")
		}
		if _, ok := edits[k]; ok {
			return 0, errors.New("所选设备重复，请重新选择")
		}
		before, ok := a.Devices[k]
		if !ok {
			return 0, errors.New("部分设备已不存在，请刷新后重新选择")
		}
		d := before
		if cmd.Owner != nil {
			d.Owner = strings.TrimSpace(*cmd.Owner)
		}
		if cmd.Group != nil {
			d.Group = strings.TrimSpace(*cmd.Group)
		}
		if cmd.Known != nil {
			d.Known = *cmd.Known || a.status[k] == "self"
		}
		edits[k] = d
		if d.Owner != before.Owner {
			owners++
		}
		if d.Group != before.Group {
			groups++
		}
		if d.Known != before.Known {
			known++
		}
		if d != before {
			changed++
		}
	}
	if changed == 0 {
		return 0, nil
	}

	var summary []string
	if owners > 0 {
		summary = append(summary, fmt.Sprintf("归属人 %d 台", owners))
	}
	if groups > 0 {
		summary = append(summary, fmt.Sprintf("分组 %d 台", groups))
	}
	if known > 0 {
		status := "改为待确认"
		if *cmd.Known {
			status = "标为已确认"
		}
		summary = append(summary, fmt.Sprintf("%s %d 台", status, known))
	}

	old := a.Ledger
	a.Devices = maps.Clone(old.Devices)
	maps.Copy(a.Devices, edits)
	a.event("edit", fmt.Sprintf("批量更新 %d 台设备（%s）", changed, strings.Join(summary, "，")))
	if a.save() != nil {
		a.Ledger = old
		return 0, errors.New("保存失败，已撤销整批修改")
	}
	return changed, nil
}
