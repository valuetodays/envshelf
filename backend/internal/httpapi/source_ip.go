package httpapi

import (
	"net"
	"net/http"
	"net/netip"
	"strings"
)

func sourceIP(r *http.Request) netip.Addr {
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
