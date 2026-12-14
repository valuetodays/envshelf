package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"errors"
)

const version byte = 1

var errInvalid = errors.New("invalid encrypted envelope")

type Cipher struct {
	aead cipher.AEAD
}

func New(key [32]byte) (*Cipher, error) {
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, err
	}
	// The standard library generates and prepends a fresh 96-bit random nonce.
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	return &Cipher{aead: aead}, nil
}

func (c *Cipher) Encrypt(plaintext, aad []byte) []byte {
	return c.aead.Seal([]byte{version}, nil, plaintext, append([]byte{version}, aad...))
}

func (c *Cipher) Decrypt(envelope, aad []byte) ([]byte, error) {
	if len(envelope) < 1+c.aead.Overhead() || envelope[0] != version {
		return nil, errInvalid
	}
	data, err := c.aead.Open(nil, nil, envelope[1:], append([]byte{version}, aad...))
	if err != nil {
		return nil, errInvalid
	}
	return data, nil
}
