package main

import (
	"encoding/csv"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

type ImportRow struct {
	IP    string `json:"ip"`
	MAC   string `json:"mac"`
	Name  string `json:"name"`
	Owner string `json:"owner"`
	Group string `json:"group"`
	Note  string `json:"note"`
}

var (
	importMAC           = regexp.MustCompile(`(?i)\b(?:[0-9a-f]{2}(?::[0-9a-f]{2}){5}|[0-9a-f]{2}(?:-[0-9a-f]{2}){5}|[0-9a-f]{4}(?:\.[0-9a-f]{4}){2}|[0-9a-f]{12})\b`)
	importMACExtraLeft  = regexp.MustCompile(`(?i)\b[0-9a-f]{1,4}[:.-]$`)
	importMACExtraRight = regexp.MustCompile(`(?i)^[:.-][0-9a-f]{1,4}\b`)
	importIP            = regexp.MustCompile(`\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b`)
	importSpeed         = regexp.MustCompile(`(?i)(?:[0-9.]\s*[kmgt]?i?[bB](?:/s|ps)|上传|下载|上行|下行|速率|速度|↑|↓)`)
	importMACLabel      = regexp.MustCompile(`(?i)\s*(?:mac(?:地址|\s*address)?|物理地址)\s*[:：]?\s*$`)
	importNameLabel     = regexp.MustCompile(`(?i)^(?:设备名(?:称)?|终端名(?:称)?|名称|device(?:\s*name)?|name)\s*[:：]\s*`)
	importIPLabel       = regexp.MustCompile(`(?i)^(?:ipv?4?(?:地址|\s*address)?|地址)\s*[:：]?\s*`)
)

func normalizeMAC(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) > 17 || importMAC.FindString(s) != s || s == "" {
		return ""
	}
	m, err := hex.DecodeString(strings.NewReplacer(":", "", "-", "", ".", "").Replace(s))
	if err != nil || len(m) != 6 || m[0]&1 != 0 || string(m) == "\x00\x00\x00\x00\x00\x00" {
		return ""
	}
	return strings.ToUpper(net.HardwareAddr(m).String())
}

func importColumn(s string) string {
	s = strings.ToLower(strings.Join(strings.Fields(s), ""))
	s = strings.NewReplacer("_", "", "-", "", "：", "", ":", "").Replace(s)
	switch s {
	case "mac", "mac地址", "macaddress", "物理地址", "硬件地址":
		return "mac"
	case "ip", "ip地址", "ipaddress", "ipv4", "ipv4地址", "ipv4address", "局域网ip":
		return "ip"
	case "名称", "设备名", "设备名称", "终端名", "终端名称", "设备", "主机名", "name", "device", "devicename", "hostname":
		return "name"
	case "归属人", "归属", "负责人", "使用者", "使用人", "所有者", "owner", "user":
		return "owner"
	case "分组", "类别", "组别", "标签", "group", "category":
		return "group"
	case "备注", "说明", "note", "notes", "comment", "remark", "remarks":
		return "note"
	}
	return ""
}

// Explicit columns take precedence. Headerless router copies often end in
// upload/download counters, which are not the owner's name and group.
func importTable(raw string, sep rune) ([]ImportRow, error) {
	reader := csv.NewReader(strings.NewReader(raw))
	reader.Comma = sep
	reader.FieldsPerRecord = -1
	reader.TrimLeadingSpace = sep == ','
	records, err := reader.ReadAll()
	if err != nil || len(records) == 0 || len(records[0]) > 64 {
		return nil, errors.New("表格格式错误，请检查引号和分隔符")
	}
	cols := map[string]int{}
	for i, c := range records[0] {
		if key := importColumn(c); key != "" {
			cols[key] = i
		}
	}
	_, header := cols["mac"]
	var rows []ImportRow
	for i, rec := range records {
		if (header && i == 0) || strings.TrimSpace(strings.Join(rec, "")) == "" {
			continue
		}
		if len(rec) > 64 {
			return nil, fmt.Errorf("表格第 %d 行超过 64 列", i+1)
		}
		get := func(n int) string {
			if n >= len(rec) {
				return ""
			}
			return strings.TrimSpace(rec[n])
		}
		var r ImportRow
		if header {
			value := func(key string) string {
				if n, ok := cols[key]; ok {
					return get(n)
				}
				return ""
			}
			r = ImportRow{IP: value("ip"), MAC: value("mac"), Name: value("name"), Owner: value("owner"), Group: value("group"), Note: value("note")}
		} else if normalizeMAC(get(0)) != "" {
			r.MAC, r.IP = get(0), get(1)
			if !importSpeed.MatchString(get(2)) {
				r.Name = get(2)
			}
		} else {
			r.Name, r.MAC, r.IP = get(0), get(1), get(2)
			if importIP.MatchString(r.MAC) && normalizeMAC(r.IP) != "" {
				r.IP, r.MAC = r.MAC, r.IP
			}
			if len(rec) <= 6 && !importSpeed.MatchString(get(3)+" "+get(4)) {
				r.Owner, r.Group, r.Note = get(3), get(4), get(5)
			}
		}
		if normalizeMAC(r.MAC) == "" {
			return nil, fmt.Errorf("表格第 %d 行缺少有效的单播 MAC 地址", i+1)
		}
		rows = append(rows, r)
	}
	return rows, nil
}

func visibleName(s string) string {
	s = strings.TrimSpace(importNameLabel.ReplaceAllString(strings.TrimSpace(s), ""))
	if importColumn(s) != "" || importSpeed.MatchString(s) || importIP.MatchString(s) || importMAC.MatchString(s) || strings.Contains(s, "\t") {
		return ""
	}
	switch s {
	case "在线", "离线", "接入设备", "设备列表", "在线设备", "设置", "操作", "详情", "已连接", "有线", "无线", "禁止联网", "限速", "开启", "关闭", "Wi-Fi", "2.4G", "5G", "-", "--":
		return ""
	}
	return s
}

// Bind a device only to information on its own line or immediately
// adjacent to it. Never pair two independently collected lists by index.
func importVisible(lines []string) ([]ImportRow, error) {
	var rows []ImportRow
	for i, line := range lines {
		line = strings.TrimSpace(line)
		matches := importMAC.FindAllStringIndex(line, -1)
		for _, pos := range matches {
			r := ImportRow{MAC: line[pos[0]:pos[1]]}
			// Do not truncate an EUI-64 or a malformed longer address.
			if normalizeMAC(r.MAC) == "" || importMACExtraRight.MatchString(line[pos[1]:]) ||
				importMACExtraLeft.MatchString(line[max(0, pos[0]-6):pos[0]]) {
				return nil, fmt.Errorf("第 %d 行包含无效的单播 MAC 地址", i+1)
			}
			if len(matches) == 1 {
				before := strings.TrimSpace(importMACLabel.ReplaceAllString(line[:pos[0]], ""))
				if before != "" {
					r.Name = visibleName(before)
				} else if i > 0 {
					r.Name = visibleName(lines[i-1])
				}
				ips := importIP.FindAllString(line, 2)
				if len(ips) == 1 {
					r.IP = ips[0]
				} else if len(ips) == 0 && i+1 < len(lines) {
					next := importIPLabel.ReplaceAllString(strings.TrimSpace(lines[i+1]), "")
					if next != "" && importIP.FindString(next) == next {
						r.IP = next
					}
				}
			}
			rows = append(rows, r)
		}
	}
	return rows, nil
}

func validateImportRow(r *ImportRow) error {
	r.MAC = normalizeMAC(r.MAC)
	if r.MAC == "" {
		return errors.New("MAC 地址无效")
	}
	r.IP = strings.TrimSpace(r.IP)
	switch r.IP {
	case "-", "--", "离线", "未知", "N/A":
		r.IP = ""
	case "":
	default:
		addr, err := netip.ParseAddr(r.IP)
		if err != nil || !addr.Is4() || !strings.HasPrefix(r.IP, "192.168.31.") || addr.As4()[3] < 2 || addr.As4()[3] == 255 {
			return errors.New("IP 须在 192.168.31.2 到 192.168.31.254 范围内，或留空")
		}
	}
	for _, f := range []struct {
		s     *string
		label string
		max   int
	}{{&r.Name, "名称", 80}, {&r.Owner, "归属人", 48}, {&r.Group, "分组", 48}, {&r.Note, "备注", 300}} {
		v := strings.TrimSpace(*f.s)
		if utf8.RuneCountInString(v) > f.max {
			return fmt.Errorf("%s不能超过 %d 个字", f.label, f.max)
		}
		if first, _ := utf8.DecodeRuneInString(v); strings.ContainsRune("=+-@＝＋－＠", first) {
			return fmt.Errorf("%s以公式字符开头，请在前面加英文单引号", f.label)
		}
		if strings.IndexFunc(v, func(c rune) bool {
			return (unicode.IsControl(c) && !(f.label == "备注" && c == '\n')) || unicode.Is(unicode.Cf, c)
		}) >= 0 {
			return fmt.Errorf("%s包含控制字符", f.label)
		}
		*f.s = v
	}
	return nil
}

func parseImport(raw string) ([]ImportRow, error) {
	if len(raw) > 256*1024 || !utf8.ValidString(raw) || strings.ContainsRune(raw, '\x00') {
		return nil, errors.New("请使用不超过 256 KiB 的 UTF-8 文本")
	}
	raw = strings.Trim(strings.TrimPrefix(raw, "\uFEFF"), " \r\n")
	raw = strings.ReplaceAll(strings.ReplaceAll(raw, "\r\n", "\n"), "\r", "\n")
	if strings.Count(raw, "\n") >= 2048 {
		return nil, errors.New("单次导入不超过 2048 行")
	}
	lines := strings.Split(raw, "\n")
	first := lines[0]
	sep := ','
	if strings.Contains(first, "\t") {
		sep = '\t'
	}
	var rows []ImportRow
	var err error
	// Some browser tables copy a tab-delimited header but put every
	// value underneath it on a separate line. Treat these as visible text.
	_, rest, _ := strings.Cut(raw, "\n")
	multiline := sep == '\t' && !strings.ContainsRune(rest, '\t') && !importMAC.MatchString(first) && importMAC.MatchString(rest)
	if strings.ContainsRune(first, sep) && !multiline {
		rows, err = importTable(raw, sep)
	} else {
		rows, err = importVisible(lines)
	}
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, errors.New("未找到设备，请复制包含 MAC 地址的设备清单")
	}
	result := make([]ImportRow, 0, len(rows))
	seen := make(map[string]int)
	for i := range rows {
		if err := validateImportRow(&rows[i]); err != nil {
			return nil, fmt.Errorf("第 %d 条设备记录无效，%w", i+1, err)
		}
		r := rows[i]
		if j, ok := seen[r.MAC]; ok {
			existing := &result[j]
			for _, pair := range [][2]*string{{&existing.Name, &r.Name}, {&existing.IP, &r.IP}, {&existing.Owner, &r.Owner}, {&existing.Group, &r.Group}, {&existing.Note, &r.Note}} {
				if *pair[0] != "" && *pair[1] != "" && *pair[0] != *pair[1] {
					return nil, fmt.Errorf("第 %d 条记录与已有 MAC 的信息冲突，请核对后再导入", i+1)
				}
				if *pair[0] == "" {
					*pair[0] = *pair[1]
				}
			}
			continue
		}
		if len(result) >= 512 {
			return nil, errors.New("单次导入不超过 512 台设备")
		}
		seen[r.MAC] = len(result)
		result = append(result, r)
	}
	return result, nil
}
