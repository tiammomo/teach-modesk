package main

import (
	"embed"
	"fmt"
	"github.com/moyuan-teach/teach-modesk/internal/dock"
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
	tool := dock.New()
	err = gateway.Run(gateway.App{Name: "DockDesk", Port: 4316, Assets: assets, Close: tool.Close, Handle: tool.Handle})
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
