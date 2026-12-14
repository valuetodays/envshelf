package webui

import (
	"embed"
	"net/http"
	"path"
	"strings"
)

//go:embed version.txt
var version string

func Version() string {
	return strings.TrimSpace(version)
}

// Separate patterns make missing bundles a compile-time error.
//
//go:embed dist/index.html dist/assets/*.js dist/assets/*.css
var files embed.FS

func Serve(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	name := "dist/index.html"
	mime := "text/html; charset=utf-8"
	switch {
	case path.Clean(p) != strings.TrimSuffix(p, "/") && p != "/":
		http.NotFound(w, r)
		return
	case p == "/assets" || strings.HasPrefix(p, "/assets/"):
		name = "dist" + p
		switch path.Ext(p) {
		case ".js":
			mime = "text/javascript; charset=utf-8"
		case ".css":
			mime = "text/css; charset=utf-8"
		default:
			http.NotFound(w, r)
			return
		}
	case p != "/index.html" && path.Ext(p) != "":
		http.NotFound(w, r)
		return
	}
	body, err := files.ReadFile(name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Write(body)
}
