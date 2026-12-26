package git

import (
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/moyuan-teach/teach-modesk/internal/governance"
)

// The launcher pins one worktree and one destination. A browser can only
// select an action against the current branch, never an address or refspec.
type remoteTarget struct {
	repo, address, protocol, token string
}

var (
	remoteHTTPS = regexp.MustCompile(`^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9_~.-]+)+/?$`)
	bearer      = regexp.MustCompile(`^[A-Za-z0-9._~+/-]+={0,2}$`)
)

func localDirectory(path string) bool {
	if !filepath.IsAbs(path) || strings.HasPrefix(filepath.ToSlash(path), "//") || strings.ContainsAny(path, "\n\r\x00") {
		return false
	}
	real, err := filepath.EvalSymlinks(path)
	return err == nil && real == filepath.Clean(path)
}

func authorizedRemote() *remoteTarget {
	repo, address, token := os.Getenv("GITDESK_REMOTE_REPO"), os.Getenv("GITDESK_REMOTE_URL"), os.Getenv("GITDESK_REMOTE_TOKEN")
	if !governance.Allowed("git.remote") || !localDirectory(repo) || address == "" || len(address) > 2048 {
		return nil
	}
	target := &remoteTarget{repo: filepath.Clean(repo), address: address}
	switch {
	case remoteHTTPS.MatchString(address):
		u, err := url.Parse(address)
		if err != nil || u.Hostname() == "" || strings.Contains(address, "/../") || strings.Contains(address, "/./") ||
			strings.HasSuffix(address, "/.") || strings.HasSuffix(address, "/..") || (token != "" && (len(token) > 4096 || !bearer.MatchString(token))) {
			return nil
		}
		target.protocol, target.token = "https", token
	case token == "" && localDirectory(address):
		// Accept only a dedicated, explicitly trusted bare repository. A local
		// transport may launch a Git server under the current OS account.
		if !bareDestination(address) {
			return nil
		}
		target.protocol = "file"
	default:
		return nil
	}
	return target
}

// Local server hooks and custom server commands must not run under the
// desktop account. Refuse custom server setups instead of bypassing policy.
func bareDestination(path string) bool {
	for _, dir := range []string{"objects", "refs"} {
		info, err := os.Lstat(filepath.Join(path, dir))
		if err != nil || !info.IsDir() {
			return false
		}
	}
	for _, name := range []string{"HEAD", "config"} {
		info, err := os.Lstat(filepath.Join(path, name))
		if err != nil || !info.Mode().IsRegular() {
			return false
		}
	}
	hooks, err := os.ReadDir(filepath.Join(path, "hooks"))
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return false
	}
	for _, entry := range hooks {
		if !strings.HasSuffix(entry.Name(), ".sample") {
			return false
		}
	}
	return true
}

func (t *remoteTarget) checkBare(r *repository) error {
	refused := fail(409, "本机目标必须是已授权的普通裸仓库，且没有自定义服务配置或钩子。")
	if !localDirectory(t.address) || !bareDestination(t.address) {
		return refused
	}
	server := isolatedGit(r.ctx, t.address)
	keys, err := server.git("config", "--local", "--no-includes", "--null", "--name-only", "--list")
	if err != nil {
		return refused
	}
	for _, name := range nul(keys) {
		switch name {
		case "core.repositoryformatversion", "core.filemode", "core.bare", "core.logallrefupdates", "core.ignorecase", "core.symlinks", "core.precomposeunicode", "extensions.objectformat", "receive.denynonfastforwards", "receive.denydeletes":
		default:
			return refused
		}
	}
	bare, err := server.git("rev-parse", "--is-bare-repository")
	if err != nil || bare != "true\n" {
		return refused
	}
	return nil
}

// Transfer commands use a private temporary bare Git directory. They share
// only the object store, never the worktree's config, refs, hooks, helpers,
// URL rewrites, replacement objects, FETCH_HEAD or push options.
func (t *remoteTarget) transport(r *repository, head string, fn func(*repository) error) error {
	if t.protocol == "file" {
		if err := t.checkBare(r); err != nil {
			return err
		}
	}
	dir, err := os.MkdirTemp("", "gitdesk-sync-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	worker := isolatedGit(r.ctx, dir)
	format := "sha1"
	if len(head) == 64 {
		format = "sha256"
	}
	if _, err = worker.git("init", "--bare", "--quiet", "--template=", "--object-format="+format, "."); err != nil {
		return err
	}
	worker.env = append(worker.env, "GIT_OBJECT_DIRECTORY="+filepath.Join(r.cwd, ".git", "objects"))
	if _, err = worker.git("update-ref", "refs/heads/local", head); err != nil {
		return err
	}
	for i, kv := range worker.env {
		if strings.HasPrefix(kv, "GIT_ALLOW_PROTOCOL=") {
			worker.env[i] = "GIT_ALLOW_PROTOCOL=" + t.protocol
		}
	}
	worker.flags = append(worker.flags, "-c", "http.followRedirects=false", "-c", "http.sslVerify=true", "-c", "http.lowSpeedLimit=1", "-c", "http.lowSpeedTime=12", "-c", "credential.helper=", "-c", "fetch.fsckObjects=true", "-c", "protocol.version=0")
	if t.protocol == "https" && t.token != "" {
		// Restrict the credential to this URL. Keep it off argv, disk and all
		// repository-side commands. Never return transport stderr to a client.
		worker.env = append(worker.env, "GIT_CONFIG_COUNT=1", "GIT_CONFIG_KEY_0=http."+t.address+".extraHeader", "GIT_CONFIG_VALUE_0=Authorization: Bearer "+t.token)
	}
	worker.timeout = 30 * time.Second
	return fn(worker)
}

func (t *remoteTarget) tip(worker *repository, branch string) (string, error) {
	ref := "refs/heads/" + branch
	text, err := worker.command(false, 512, "ls-remote", "--refs", "--exit-code", "--", t.address, ref)
	hash, name, _ := strings.Cut(strings.TrimSuffix(text, "\n"), "\t")
	if err != nil || !validOID.MatchString(hash) || name != ref {
		return "", fail(409, "无法核对远端同名分支。请检查网络、证书、访问权限以及远端分支是否存在。")
	}
	return hash, nil
}

func (t *remoteTarget) fetch(worker *repository, act remoteAction) error {
	const tempRef = "refs/remotes/verified/target"
	_, err := worker.git("fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "--no-auto-maintenance", "--", t.address, "refs/heads/"+act.branch+":"+tempRef)
	if err != nil {
		return fail(409, "获取未完成，请核对网络、远程权限和本机空间。")
	}
	actual, err := worker.git("rev-parse", "--verify", tempRef+"^{commit}")
	if err != nil || strings.TrimSpace(actual) != act.remote {
		return remoteChanged()
	}
	return nil
}

func (t *remoteTarget) push(worker *repository, act remoteAction) error {
	// Both ends are pinned. Only the inspected commit and the current branch
	// are eligible. The server's normal non-fast-forward protection remains on.
	_, err := worker.git("push", "--quiet", "--no-force", "--no-follow-tags", "--no-verify", "--no-signed", "--recurse-submodules=no", "--", t.address, act.head+":refs/heads/"+act.branch)
	if err != nil {
		return fail(409, "推送未确认。请先重新获取，核对远端分支、写权限和保护规则。")
	}
	return nil
}
