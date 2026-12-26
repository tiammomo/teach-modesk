package main

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/moyuan-teach/teach-modesk/internal/governance"
)

// A shared folder contains immutable, explicitly published tool arrangements.
// The operator chooses the folder and write policy outside of the browser.
// OS file permissions remain the authority for access between machines.
type arrangement struct {
	Name string   `json:"name"`
	List []string `json:"list"`
}
type publication struct {
	arrangement
	At int64 `json:"at"`
}
type teamResult struct {
	Enabled bool          `json:"enabled"`
	Editor  bool          `json:"editor"`
	Items   []publication `json:"items"`
}

var teamFile = regexp.MustCompile(`^modesk-[a-f0-9]{32}\.json$`)

func validSuite(a arrangement) bool {
	allowed := strings.Fields("api data shell git dock lan dev log cache queue gpu vector train llm vision video orbit")
	if strings.TrimSpace(a.Name) == "" || utf8.RuneCountInString(a.Name) > 32 || len(a.List) == 0 || len(a.List) > len(allowed) {
		return false
	}
	for _, r := range a.Name {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return false
		}
	}
	for i, key := range a.List {
		if !slices.Contains(allowed, key) || slices.Contains(a.List[:i], key) {
			return false
		}
	}
	return true
}
func readTeam(root *os.Root) ([]publication, error) {
	dir, err := root.Open(".")
	if err != nil {
		return nil, err
	}
	defer dir.Close()
	files, err := dir.ReadDir(1025)
	if err != nil && err != io.EOF {
		return nil, err
	}
	if len(files) > 1024 {
		return nil, errors.New("too many files")
	}
	items := []publication{}
	for _, f := range files {
		if !teamFile.MatchString(f.Name()) || !f.Type().IsRegular() {
			continue
		}
		info, err := f.Info()
		if err != nil || !info.Mode().IsRegular() || info.Size() > 4096 {
			continue
		}
		file, err := root.Open(f.Name())
		if err != nil {
			continue
		}
		data, err := io.ReadAll(io.LimitReader(file, 4097))
		file.Close()
		var p publication
		if err == nil && len(data) <= 4096 && json.Unmarshal(data, &p) == nil && validSuite(p.arrangement) && p.At > 0 {
			items = append(items, p)
		}
	}
	slices.SortFunc(items, func(a, b publication) int {
		if b.At > a.At {
			return 1
		}
		if a.At > b.At {
			return -1
		}
		return strings.Compare(a.Name, b.Name)
	})
	return items, nil
}
func publishTeam(root *os.Root, p publication) error {
	var id [16]byte
	rand.Read(id[:])
	name := "modesk-" + hex.EncodeToString(id[:])
	temp := name + ".tmp"
	file, err := root.OpenFile(temp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0660)
	if err != nil {
		return err
	}
	defer root.Remove(temp)
	err = json.NewEncoder(file).Encode(p)
	if err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return root.Rename(temp, name+".json")
}
func teamQuery(data []byte) (any, int, error) {
	var req struct {
		Action string       `json:"action"`
		Suite  *arrangement `json:"suite"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&req) != nil || (req.Action != "list" && req.Action != "publish") || (req.Action == "list") != (req.Suite == nil) || (req.Suite != nil && !validSuite(*req.Suite)) {
		return nil, 400, errors.New("只能共享组合名称和工具顺序。")
	}
	dir := os.Getenv("MODESK_TEAM_DIR")
	result := teamResult{Enabled: filepath.IsAbs(dir), Editor: filepath.IsAbs(dir) && os.Getenv("MODESK_TEAM_ROLE") == "editor" && governance.Allowed("team.publish"), Items: []publication{}}
	if req.Suite != nil && !result.Editor {
		return nil, 403, errors.New("当前工作台没有发布权限。")
	}
	if !result.Enabled {
		return result, 200, nil
	}
	denied := errors.New("请检查共享目录、文件数量和访问权限。")
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, 503, denied
	}
	defer root.Close()
	if req.Suite != nil {
		// A shared directory may have multiple publishers on different machines.
		// Serialize the size check and publication without overwriting another file.
		const lock = ".modesk-publish.lock"
		file, err := root.OpenFile(lock, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if errors.Is(err, os.ErrExist) {
			return nil, 409, errors.New("其他成员正在发布，请稍后再试。若持续占用请管理员检查发布锁。")
		}
		if err != nil {
			return nil, 503, denied
		}
		defer root.Remove(lock)
		if file.Close() != nil {
			return nil, 503, denied
		}
	}
	items, err := readTeam(root)
	if err != nil {
		return nil, 503, denied
	}
	if req.Suite != nil {
		if len(items) >= 100 {
			return nil, 409, errors.New("共享目录已满，请管理员归档早期快照。")
		}
		p := publication{*req.Suite, time.Now().UnixMilli()}
		if err := publishTeam(root, p); err != nil {
			return nil, 503, denied
		}
		items = append([]publication{p}, items...)
	}
	result.Items = items[:min(100, len(items))]
	return result, 200, nil
}
