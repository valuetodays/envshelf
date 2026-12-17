package httpapi

import (
	"context"
	"net"
	"net/http"
	"net/netip"
	"strings"
)

type effectiveIPKey struct{}

func effectiveIP(ctx context.Context) netip.Addr {
	ip, _ := ctx.Value(effectiveIPKey{}).(netip.Addr)
	return ip
}

func sourceIP(r *http.Request) netip.Addr {
	if ip := effectiveIP(r.Context()); ip.IsValid() {
		return ip
	}
	// Direct unit tests for individual handlers may not use the outer mux.
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = strings.TrimPrefix(strings.TrimSuffix(r.RemoteAddr, "]"), "[")
	}
	address, err := netip.ParseAddr(host)
	if err != nil {
		return netip.Addr{}
	}
	return address.WithZone("").Unmap()
}
