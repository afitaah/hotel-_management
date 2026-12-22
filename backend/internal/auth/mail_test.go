package auth

import (
	"bufio"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"math/big"
	"net"
	"strings"
	"testing"
	"time"
)

func TestSMTPRequiresEncryption(t *testing.T) {
	for _, test := range []struct {
		name, host string
		peer       net.IP
		wantOkay   bool
	}{
		{"remote relay", "relay.example", net.ParseIP("192.0.2.10"), false},
		{"remote name at loopback", "relay.example", net.IPv4(127, 0, 0, 1), false},
		{"loopback name with remote peer", "localhost", net.ParseIP("192.0.2.10"), false},
		{"local test relay", "127.0.0.1", net.IPv4(127, 0, 0, 1), true},
	} {
		t.Run(test.name, func(t *testing.T) {
			clientConn, serverConn := smtpTestPipe(t)
			go smtpTestGreeting(serverConn, "250 relay ready\r\n")
			localRelay := localSMTPRelay(test.host, &net.TCPAddr{IP: test.peer})
			client, err := secureSMTPClient(clientConn, &tls.Config{ServerName: test.host}, false, localRelay)
			if client != nil {
				defer client.Close()
			}
			if (err == nil) != test.wantOkay {
				t.Fatalf("SMTP connection accepted=%v, want %v", err == nil, test.wantOkay)
			}
		})
	}
}

func TestSMTPVerifiesSTARTTLSCertificate(t *testing.T) {
	cert, roots := smtpTestCertificate(t)
	for _, test := range []struct {
		name  string
		roots *x509.CertPool
	}{
		{"trusted certificate", roots},
		{"untrusted certificate", x509.NewCertPool()},
	} {
		t.Run(test.name, func(t *testing.T) {
			clientConn, serverConn := smtpTestPipe(t)
			go func() {
				reader := smtpTestGreeting(serverConn, "250-relay ready\r\n250 STARTTLS\r\n")
				if reader == nil {
					return
				}
				line, err := reader.ReadString('\n')
				if err != nil || strings.TrimSpace(line) != "STARTTLS" {
					return
				}
				if _, err := fmt.Fprint(serverConn, "220 begin TLS\r\n"); err != nil {
					return
				}
				c := tls.Server(serverConn, &tls.Config{Certificates: []tls.Certificate{cert}})
				if err := c.Handshake(); err != nil {
					return
				}
				replyToSMTPTestHello(bufio.NewReader(c), c, "250 encrypted relay\r\n")
			}()
			client, err := secureSMTPClient(clientConn, &tls.Config{
				ServerName: "relay.example", RootCAs: test.roots, MinVersion: tls.VersionTLS12,
			}, false, false)
			if test.roots != roots {
				if err == nil {
					_ = client.Close()
					t.Fatal("SMTP accepted an untrusted certificate")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			state, encrypted := client.TLSConnectionState()
			if !encrypted || !state.HandshakeComplete || len(state.VerifiedChains) == 0 {
				t.Fatal("SMTP did not establish verified TLS")
			}
		})
	}
}

func smtpTestPipe(t *testing.T) (net.Conn, net.Conn) {
	t.Helper()
	client, server := net.Pipe()
	t.Cleanup(func() { _ = server.Close(); _ = client.Close() })
	for _, c := range []net.Conn{client, server} {
		if err := c.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
			t.Fatal(err)
		}
	}
	return client, server
}

func smtpTestGreeting(c net.Conn, capabilities string) *bufio.Reader {
	if _, err := fmt.Fprint(c, "220 fixture relay\r\n"); err != nil {
		return nil
	}
	reader := bufio.NewReader(c)
	if !replyToSMTPTestHello(reader, c, capabilities) {
		return nil
	}
	return reader
}

func replyToSMTPTestHello(reader *bufio.Reader, c net.Conn, reply string) bool {
	line, err := reader.ReadString('\n')
	if err != nil || !strings.HasPrefix(line, "EHLO ") {
		return false
	}
	_, err = fmt.Fprint(c, reply)
	return err == nil
}

func smtpTestCertificate(t *testing.T) (tls.Certificate, *x509.CertPool) {
	t.Helper()
	publicKey, privateKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	template := x509.Certificate{
		SerialNumber: big.NewInt(1),
		DNSNames:     []string{"relay.example"},
		NotBefore:    time.Now().Add(-time.Minute),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, &template, &template, publicKey, privateKey)
	if err != nil {
		t.Fatal(err)
	}
	leaf, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	roots.AddCert(leaf)
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: privateKey, Leaf: leaf}, roots
}
