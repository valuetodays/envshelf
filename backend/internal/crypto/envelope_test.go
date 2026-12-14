package crypto

import (
	"bytes"
	"testing"
)

func TestRoundTrip(t *testing.T) {
	c, err := New([32]byte{3})
	if err != nil {
		t.Fatal(err)
	}
	aad := []byte("test/context")
	for _, value := range []string{"hello", "", "環境 🐚", "a\nb\r\nc\r", " \t\\'\"\x00#=$\x00 "} {
		data := []byte(value)
		a, b := c.Encrypt(data, aad), c.Encrypt(data, aad)
		if len(a) != len(value)+29 || a[0] != 1 || bytes.Equal(a[1:13], b[1:13]) || bytes.Equal(a[13:], b[13:]) {
			t.Fatal("unexpected envelope or nonce reuse")
		}
		for _, e := range [][]byte{a, b} {
			got, err := c.Decrypt(e, aad)
			if err != nil || !bytes.Equal(got, data) {
				t.Fatal("round trip failed")
			}
		}
	}
}

func TestReject(t *testing.T) {
	c, err := New([32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	other, err := New([32]byte{2})
	if err != nil {
		t.Fatal(err)
	}
	aad := []byte("context")
	e := c.Encrypt([]byte("synthetic"), aad)
	reject := func(c *Cipher, data, aad []byte) {
		t.Helper()
		if got, err := c.Decrypt(data, aad); err == nil || got != nil {
			t.Fatal("failed to reject invalid input")
		}
	}
	reject(other, e, aad)
	reject(c, e, []byte("different"))
	reject(c, nil, aad)
	for i := range e {
		reject(c, e[:i], aad)
		tampered := bytes.Clone(e)
		tampered[i] ^= 0x80
		reject(c, tampered, aad)
	}
}
