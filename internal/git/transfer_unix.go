//go:build unix

package git

import (
	"errors"
	"os"
	"os/exec"
	"syscall"
)

// A Git transport can start remote-https, index-pack and other helpers.
// On cancellation terminate the whole private group, including helpers
// that would otherwise retain sockets after the parent has exited.
func cancelTransferGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		if errors.Is(err, syscall.ESRCH) {
			return os.ErrProcessDone
		}
		return err
	}
}
