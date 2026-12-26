//go:build !unix && !windows

package git

import "os"

// Platforms without a hard-link count must remain read only.
func singleLink(_ *os.File, _ os.FileInfo) bool { return false }
