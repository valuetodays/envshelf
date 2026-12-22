package httpapi

import (
	"encoding/json"
	"net/http"
	"runtime"
	"runtime/debug"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/webui"
)

// buildGitCommit is injected at build time for container images, where the
// source checkout is not available to Go's automatic VCS stamping.
var buildGitCommit string

var processGitCommit = detectGitCommit()

func detectGitCommit() string {
	info, _ := debug.ReadBuildInfo()
	return resolveGitCommit(buildGitCommit, info)
}

func validGitCommit(value string) bool {
	if len(value) != 40 {
		return false
	}
	for _, c := range value {
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return false
		}
	}
	return true
}

func resolveGitCommit(injected string, info *debug.BuildInfo) string {
	if validGitCommit(injected) {
		return injected
	}
	if info != nil {
		for _, setting := range info.Settings {
			if setting.Key == "vcs.revision" && validGitCommit(setting.Value) {
				return setting.Value
			}
		}
	}
	return "unknown"
}

type runtimeInfo struct {
	Version       string    `json:"version"`
	GitCommit     string    `json:"gitCommit"`
	StartedAt     time.Time `json:"startedAt"`
	UptimeSeconds float64   `json:"uptimeSeconds"`
	GoVersion     string    `json:"goVersion"`
	OS            string    `json:"os"`
	Arch          string    `json:"arch"`
}

func serveInfo(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	json.NewEncoder(w).Encode(runtimeInfo{
		Version:       webui.Version(),
		GitCommit:     processGitCommit,
		StartedAt:     metricsProcessStartedAt.UTC(),
		UptimeSeconds: time.Since(metricsProcessStartedAt).Seconds(),
		GoVersion:     runtime.Version(),
		OS:            runtime.GOOS,
		Arch:          runtime.GOARCH,
	})
}
