// Package data implements DataDesk's read-only query API and opt-in SQLite mutations.
// A handle is only a browser-scoped profile. Database resources exist for one
// operation and are released even when the HTTP client goes away.
package data

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"regexp"
	"sync"
	"time"

	"github.com/moyuan-teach/teach-modesk/internal/governance"
)

const (
	idleLimit   = 15 * time.Minute
	jobTimeout  = 12 * time.Second
	maxProfiles = 64
	maxJobs     = 4
)

type profile struct {
	owner    string
	ticket   string
	pending  bool
	seen     time.Time
	cfg      config
	importDB *sqliteWriteGrant
	editDB   *editAccess
	lifetime context.Context
	cancel   context.CancelFunc
}

type Service struct {
	mu       sync.Mutex
	profiles map[string]*profile
	slots    chan struct{}
	lifetime context.Context
	cancel   context.CancelFunc
	workers  sync.WaitGroup
}

func New() *Service {
	life, cancel := context.WithCancel(context.Background())
	s := &Service{profiles: make(map[string]*profile), slots: make(chan struct{}, maxJobs), lifetime: life, cancel: cancel}
	s.workers.Go(func() {
		sweep := time.NewTicker(30 * time.Second)
		defer sweep.Stop()
		for {
			select {
			case <-life.Done():
				return
			case now := <-sweep.C:
				s.mu.Lock()
				s.expire(now)
				s.mu.Unlock()
			}
		}
	})
	return s
}

func (s *Service) Close() {
	s.mu.Lock()
	s.cancel()
	clear(s.profiles)
	s.mu.Unlock()
	s.workers.Wait()
}

// expire is called under mu, both periodically and before every admission.
func (s *Service) expire(now time.Time) {
	for id, p := range s.profiles {
		if now.Sub(p.seen) >= idleLimit {
			p.cancel()
			delete(s.profiles, id)
		}
	}
}

type request struct {
	ID          string `json:"id"`
	Ticket      string `json:"ticket,omitempty"`
	AllowEdit   bool   `json:"allowEdit,omitempty"`
	AllowImport bool   `json:"allowImport,omitempty"`
	SQL         string `json:"sql"`
	Engine      string `json:"engine"`
	Path        string `json:"path"`
	Host        string `json:"host"`
	Port        int    `json:"port"`
	User        string `json:"user"`
	Database    string `json:"database"`
	Password    string `json:"password"`
	TLS         *bool  `json:"tls"`
	CA          string `json:"ca"`
}

var (
	ticketPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
	canceled      = errors.New("已取消。")
	profileLimit  = errors.New("连接过多，请先断开暂时不用的连接。")
)

func (s *Service) Handle(ctx context.Context, path, session string, body json.RawMessage) (any, int, error) {
	connect := path == "/api/connect"
	plan := path == "/api/plan"
	importing := path == "/api/import/preview" || path == "/api/import/commit"
	editing := path == "/api/edit/rows" || path == "/api/edit/preview" || path == "/api/edit/commit"
	if !editing && !importing && !connect && !plan && path != "/api/schema" && path != "/api/query" && path != "/api/disconnect" {
		return nil, 0, nil
	}
	var req request
	var upload importRequest
	var target *profile
	var edits editRequest
	if editing {
		if session == "" || !decodeEdit(body, &edits) {
			return nil, 400, errors.New("编辑请求无效，最多允许 100 项变更和 512 KiB 请求内容。")
		}
		req.ID = edits.ID
	} else if importing {
		if err := decodeImport(body, &upload); err != nil || session == "" {
			return nil, 400, errors.New("请使用完整的导入参数，CSV 最大 1 MiB。")
		}
		req.ID = upload.ID
	} else if session == "" || json.Unmarshal(body, &req) != nil || string(body) == "null" {
		return nil, 400, errors.New("无效的请求。")
	}
	if req.Ticket != "" && (!ticketPattern.MatchString(req.Ticket) || req.ID != "" || (!connect && path != "/api/disconnect")) {
		return nil, 400, errors.New("无效的连接请求标识。")
	}
	s.mu.Lock()
	if s.lifetime.Err() != nil || ctx.Err() != nil {
		s.mu.Unlock()
		return nil, 499, canceled
	}
	now := time.Now()
	s.expire(now)
	// The optional ticket is only a session-local cancellation handle. Scan
	// the existing bounded profile set so expiry and disconnect need no index.
	if req.Ticket != "" {
		for id, p := range s.profiles {
			if p.owner == session && p.ticket == req.Ticket {
				if connect {
					s.mu.Unlock()
					return nil, 409, errors.New("该连接请求已存在。")
				}
				req.ID = id
				break
			}
		}
	}
	lifetime := s.lifetime
	var cfg config
	if connect {
		if len(s.profiles) >= maxProfiles {
			s.mu.Unlock()
			return nil, 429, profileLimit
		}
	} else {
		p := s.profiles[req.ID]
		if p == nil || p.owner != session || (p.pending && req.Ticket == "") {
			s.mu.Unlock()
			return nil, 410, errors.New("连接不存在或已超过 15 分钟未使用，请重新连接。")
		}
		if path == "/api/disconnect" {
			delete(s.profiles, req.ID)
			p.cancel()
			s.mu.Unlock()
			return map[string]bool{"disconnected": true}, 200, nil
		}
		target = p
		p.seen = now
		cfg, lifetime = p.cfg, p.lifetime
	}
	select {
	case s.slots <- struct{}{}:
		s.workers.Add(1)
	default:
		s.mu.Unlock()
		return nil, 429, errors.New("已有 4 个任务运行中，请稍后再试。")
	}
	defer s.workers.Done()
	defer func() { <-s.slots }()
	var opening *profile
	if connect {
		// Reserve under the admission lock, before contacting the database.
		// A cancellation can now reach an in-flight operation even before
		// the server-generated ID has made it back to the browser.
		var id [16]byte
		rand.Read(id[:])
		req.ID = hex.EncodeToString(id[:])
		life, end := context.WithCancel(s.lifetime)
		opening = &profile{owner: session, ticket: req.Ticket, seen: now, lifetime: life, cancel: end, pending: true}
		s.profiles[req.ID] = opening
		lifetime = life
		defer func() {
			if opening.pending {
				s.mu.Lock()
				if s.profiles[req.ID] == opening {
					delete(s.profiles, req.ID)
				}
				s.mu.Unlock()
				opening.cancel()
			}
		}()
	}
	s.mu.Unlock()

	var grant *sqliteWriteGrant
	var sql string
	var err error
	if connect {
		cfg, err = configFor(req)
		if err == nil && (req.AllowImport || req.AllowEdit) {
			if !governance.Allowed("data.edit") {
				return nil, 403, errors.New("当前角色没有数据库写入权限，请取消导入和编辑授权后以只读方式连接。")
			}
			grant, err = allowSQLiteWrite(cfg)
		}
	} else if plan || path == "/api/query" {
		sql, err = readStatement(req.SQL)
		if plan && err == nil {
			sql = planStatement(cfg.engine, sql)
		}
	}
	if err != nil {
		return nil, 400, err
	}
	job, cancel := context.WithTimeout(ctx, jobTimeout)
	defer cancel()
	stop := context.AfterFunc(lifetime, cancel)
	defer stop()
	if lifetime.Err() != nil || job.Err() != nil {
		return nil, 499, canceled
	}
	if editing {
		return s.editSQLite(job, target, &edits, path)
	}
	if importing {
		return s.importCSV(job, target, &upload, path == "/api/import/commit")
	}
	start := time.Now()
	result, schema, err := execute(job, cfg, sql)
	if job.Err() == context.DeadlineExceeded {
		return nil, 504, errors.New("执行超时（12 秒），请缩小查询范围。")
	}
	if job.Err() != nil || lifetime.Err() != nil {
		return nil, 499, canceled
	}
	if err != nil {
		return nil, 400, safeError(cfg, err)
	}
	if result != nil {
		if plan && result.Truncated {
			return nil, 400, errors.New("执行计划超过 500 行或 2 MiB，请简化查询。")
		}
		result.MS = float64((time.Since(start)+50*time.Microsecond)/(100*time.Microsecond)) / 10
		return result, 200, nil
	}
	response := map[string]any{"schema": schema}
	if connect {
		s.mu.Lock()
		defer s.mu.Unlock()
		if job.Err() != nil || lifetime.Err() != nil || s.profiles[req.ID] != opening {
			return nil, 499, canceled
		}
		opening.seen, opening.cfg, opening.pending = time.Now(), cfg, false
		if req.AllowEdit && grant != nil {
			opening.editDB = &editAccess{file: grant}
			response["allowEdit"] = true
		}
		if req.AllowImport && grant != nil {
			opening.importDB = grant
			response["allowImport"] = true
		}
		response["id"] = req.ID
	}
	return response, 200, nil
}
