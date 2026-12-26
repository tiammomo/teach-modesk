package main

import (
	"embed"
	"fmt"
	"github.com/moyuan-teach/teach-modesk/internal/gateway"
	"io/fs"
	"os"
)

//go:embed dist-full
var web embed.FS

func main() {
	assets, err := fs.Sub(web, "dist-full")
	if err != nil {
		panic(err)
	}

	err = gateway.Run(gateway.App{Name: "DevDesk", Port: 4317, Assets: assets})
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
