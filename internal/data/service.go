// Package data implements DataDesk's read-only connection and query API.
// A handle is only a browser-scoped profile. Database resources exist for one
// operation and are released even when the HTTP client goes away.
package data

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"sync"
	"time"
)

const (
	idleLimit   = 15 * time.Minute
	jobTimeout  = 12 * time.Second
	maxProfiles = 64
	maxJobs     = 4
)

type profile struct {
	owner    string
	seen     time.Time
	cfg      config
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
	ID       string `json:"id"`
	SQL      string `json:"sql"`
	Engine   string `json:"engine"`
	Path     string `json:"path"`
	Host     string `json:"host"`
	Port     int    `json:"port"`
	User     string `json:"user"`
	Database string `json:"database"`
	Password string `json:"password"`
	TLS      *bool  `json:"tls"`
	CA       string `json:"ca"`
}

var (
	canceled     = errors.New("已取消。")
	profileLimit = errors.New("连接过多，请先断开暂时不用的连接。")
)

func (s *Service) Handle(ctx context.Context, path, session string, body json.RawMessage) (any, int, error) {
	connect := path == "/api/connect"
	plan := path == "/api/plan"
	if !connect && !plan && path != "/api/schema" && path != "/api/query" && path != "/api/disconnect" {
		return nil, 0, nil
	}
	var req request
	if session == "" || json.Unmarshal(body, &req) != nil || string(body) == "null" {
		return nil, 400, errors.New("无效的请求。")
	}
	s.mu.Lock()
	if s.lifetime.Err() != nil || ctx.Err() != nil {
		s.mu.Unlock()
		return nil, 499, canceled
	}
	now := time.Now()
	s.expire(now)
	lifetime := s.lifetime
	var cfg config
	if connect {
		if len(s.profiles) >= maxProfiles {
			s.mu.Unlock()
			return nil, 429, profileLimit
		}
	} else {
		p := s.profiles[req.ID]
		if p == nil || p.owner != session {
			s.mu.Unlock()
			return nil, 410, errors.New("连接不存在或已超过 15 分钟未使用，请重新连接。")
		}
		if path == "/api/disconnect" {
			delete(s.profiles, req.ID)
			p.cancel()
			s.mu.Unlock()
			return map[string]bool{"disconnected": true}, 200, nil
		}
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
	s.mu.Unlock()
	defer s.workers.Done()
	defer func() { <-s.slots }()

	var sql string
	var err error
	if connect {
		cfg, err = configFor(req)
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
		var id [16]byte
		rand.Read(id[:])
		token := hex.EncodeToString(id[:])
		s.mu.Lock()
		defer s.mu.Unlock()
		if job.Err() != nil || s.lifetime.Err() != nil {
			return nil, 499, canceled
		}
		if len(s.profiles) >= maxProfiles {
			return nil, 429, profileLimit
		}
		life, end := context.WithCancel(s.lifetime)
		s.profiles[token] = &profile{owner: session, seen: time.Now(), cfg: cfg, lifetime: life, cancel: end}
		response["id"] = token
	}
	return response, 200, nil
}
