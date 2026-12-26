//go:build !unix

package git

import "os/exec"

// Use CommandContext's process cancellation on non-Unix systems.
func cancelTransferGroup(_ *exec.Cmd) {}
