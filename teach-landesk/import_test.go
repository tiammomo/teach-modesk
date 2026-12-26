package main

import (
	"fmt"
	"reflect"
	"strings"
	"testing"
)

func TestNormalizeImportMAC(t *testing.T) {
	for _, m := range []string{"02:aa:BB:cc:00:01", "02-AA-bb-cc-00-01", " 02aabbcc0001 ", "02aa.bbcc.0001"} {
		if got := normalizeMAC(m); got != "02:AA:BB:CC:00:01" {
			t.Errorf("%q normalized to %q", m, got)
		}
	}
	for _, m := range []string{"", "0", "00-00-00-00-00-00", "FFFFFFFFFFFF", "01:aa:bb:cc:dd:ee", "02:aa-bb:cc:dd:ee", "02:aa:bb:cc:dd:ee:ff", "2a:bc:de:fg:00:00"} {
		if got := normalizeMAC(m); got != "" {
			t.Errorf("accepted invalid %q as %q", m, got)
		}
	}
}

func TestImportContents(t *testing.T) {
	const a = "02:AA:BB:CC:DD:01"
	const b = "02:AA:BB:CC:DD:02"
	const ip = "192.168.31.20"
	office := ImportRow{Name: "办公室", MAC: a, IP: ip}
	bare := ImportRow{MAC: b}
	tests := []struct {
		name string
		in   string
		want []ImportRow
	}{
		{"中文 CSV", "\uFEFF名称,MAC,IP,归属人,分组,备注\r\n办公室,02-AA-BB-CC-DD-01,192.168.31.20,小明,办公,\"一楼,东侧\"", []ImportRow{{Name: "办公室", MAC: a, IP: ip, Owner: "小明", Group: "办公", Note: "一楼,东侧"}}},
		{"English TSV", "IP Address\tDevice Name\tMAC Address\tUpload Speed\tDownload Speed\n192.168.31.20\t办公室\t02aabbccdd01\t1KB/s\t2KB/s", []ImportRow{office}},
		{"无表头", "办公室,02aa.bbcc.dd01,192.168.31.20,王五,电脑,前台", []ImportRow{{Name: "办公室", MAC: a, IP: ip, Owner: "王五", Group: "电脑", Note: "前台"}}},
		{"限速表", "办公室\t02aa.bbcc.dd01\t192.168.31.20\t0.0 KB/s\t1.2MB/s", []ImportRow{office}},
		{"无设备名", "\t" + b + "\t", []ImportRow{bare}},
		{"分行", "设备列表\n设备名：办公室\nMAC地址：" + a + "\nIP地址：" + ip + "\n上传 123 KB/s\n耳机\n" + b + "\n离线", []ImportRow{office, {Name: "耳机", MAC: b}}},
		{"分行缺失", "办公室\n" + a + "\n耳机\n" + b + "\n" + ip, []ImportRow{{Name: "办公室", MAC: a}, {Name: "耳机", MAC: b, IP: ip}}},
		{"连续 MAC", a + "\n" + b, []ImportRow{{MAC: a}, bare}},
		{"分行标题", "名称\tMAC\tIP\n办公室\n" + a + "\n" + ip + "\n" + b, []ImportRow{office, bare}},
		{"标签独占一行", "MAC地址\n" + a + "\n" + ip, []ImportRow{{MAC: a, IP: ip}}},
		{"MAC 优先", a + "," + ip + ",办公室", []ImportRow{office}},
		{"单行", "办公室 MAC地址：" + a + "  IP：" + ip, []ImportRow{office}},
		{"合并", "MAC,IP,名称\n" + a + ",,办公室\n" + a + "," + ip + ",\n" + b + ",离线,", []ImportRow{office, bare}},
		{"乱序中文表", "IP地址,MAC地址,设备名称,上传速度,下载速度\n" + ip + "," + a + ",办公室,1234,999", []ImportRow{office}},
		{"行内多个地址", a + " " + ip + " " + b + " 192.168.31.21", []ImportRow{{MAC: a}, bare}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := parseImport(tc.in)
			if err != nil || !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("got %#v, err %v, want %#v", got, err, tc.want)
			}
		})
	}
}

func TestImportRejects(t *testing.T) {
	const a = "02:AA:BB:CC:DD:01"
	large := strings.Builder{}
	for i := 0; i < 513; i++ {
		fmt.Fprintf(&large, "02:00:00:00:%02X:%02X\n", i/256, i%256)
	}
	inputs := []string{
		"", "设备名称,MAC地址,IP地址", "没找到设备", "FF:FF:FF:FF:FF:FF", "01:00:5E:00:00:01", "00-00-00-00-00-00",
		"PC," + a + ",192.168.1.1", "PC," + a + ",192.168.31.0", "PC," + a + ",192.168.31.1", "PC," + a + ",192.168.31.255",
		"PC," + a + ",192.168.31.500", "PC," + a + ",192.168.31.100/24", "PC," + a + ",x",
		"PC\n" + a + "\n192.168.4.1", "MAC,IP\n" + a + ",192.168.31.2\nxyz,192.168.31.3", "名称,MAC\nA," + a + "\nB," + a,
		"=1+1," + a, "x," + a + ",, @SUM(B3)", "x," + a + ",,小李,影音,＋4", "x\x00," + a, "x\u202e," + a,
		"x," + a + ",,小李,影音,\"未完成", strings.Repeat("A", 81) + "," + a, strings.Repeat("a", 256*1024+1), strings.Repeat("x\n", 2048) + a,
		large.String(), "02:aa:bb:cc:dd:ee:ff",
	}
	for _, in := range inputs {
		if got, err := parseImport(in); err == nil || got != nil {
			t.Errorf("accepted %.65q (%d results)", in, len(got))
		}
	}
}
