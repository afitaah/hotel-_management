//go:build hotelweb

package main

import (
	"embed"
	"io/fs"
)

//go:embed web
var assets embed.FS

func init() {
	web = mustWeb()
}

func mustWeb() fs.FS {
	root, err := fs.Sub(assets, "web")
	if err != nil {
		panic(err)
	}
	return root
}
