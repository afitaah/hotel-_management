package auth

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/smtp"
	"os"
	"strings"
	"time"
)

func smtpConfigured() bool {
	return strings.TrimSpace(os.Getenv("HMS_SMTP_HOST")) != "" &&
		strings.TrimSpace(os.Getenv("HMS_SMTP_FROM")) != ""
}

func deliverSMTP(ctx context.Context, to, subject, body string) error {
	host := strings.TrimSpace(os.Getenv("HMS_SMTP_HOST"))
	port := strings.TrimSpace(os.Getenv("HMS_SMTP_PORT"))
	if port == "" {
		port = "587"
	}
	from := strings.TrimSpace(os.Getenv("HMS_SMTP_FROM"))
	if host == "" || from == "" {
		return fmt.Errorf("SMTP delivery is not configured (set HMS_SMTP_HOST and HMS_SMTP_FROM)")
	}
	dialer := net.Dialer{Timeout: 5 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(host, port))
	if err != nil {
		return err
	}
	defer conn.Close()
	if err := conn.SetDeadline(time.Now().Add(12 * time.Second)); err != nil {
		return err
	}
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()

	config := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}
	client, err := secureSMTPClient(conn, config, port == "465", localSMTPRelay(host, conn.RemoteAddr()))
	if err != nil {
		return err
	}
	defer client.Close()

	user := strings.TrimSpace(os.Getenv("HMS_SMTP_USER"))
	if user != "" {
		if _, secure := client.TLSConnectionState(); !secure {
			return errors.New("SMTP authentication requires TLS")
		}
		if err := client.Auth(smtp.PlainAuth("", user, os.Getenv("HMS_SMTP_PASSWORD"), host)); err != nil {
			return err
		}
	}
	if err := client.Mail(from); err != nil {
		return err
	}
	if err := client.Rcpt(to); err != nil {
		return err
	}
	writer, err := client.Data()
	if err != nil {
		return err
	}
	msg := []byte(strings.Join([]string{
		"From: " + from,
		"To: " + to,
		"Subject: " + subject,
		"MIME-Version: 1.0",
		"Content-Type: text/plain; charset=UTF-8",
		"",
		body,
	}, "\r\n"))

	if _, err := writer.Write(msg); err != nil {
		return err
	}
	// The relay accepts the message when it acknowledges the end of DATA.
	return writer.Close()
}

func localSMTPRelay(host string, addr net.Addr) bool {
	peer, ok := addr.(*net.TCPAddr)
	return ok && peer.IP.IsLoopback() &&
		(strings.EqualFold(host, "localhost") || net.ParseIP(host).IsLoopback())
}

func secureSMTPClient(conn net.Conn, config *tls.Config, implicitTLS, allowLoopbackPlaintext bool) (*smtp.Client, error) {
	if implicitTLS {
		encrypted := tls.Client(conn, config)
		if err := encrypted.Handshake(); err != nil {
			return nil, err
		}
		conn = encrypted
	}
	client, err := smtp.NewClient(conn, config.ServerName)
	if err != nil {
		return nil, err
	}
	if implicitTLS {
		return client, nil
	}
	if available, _ := client.Extension("STARTTLS"); available {
		if err := client.StartTLS(config); err != nil {
			_ = client.Close()
			return nil, err
		}
		return client, nil
	}
	if allowLoopbackPlaintext {
		return client, nil
	}
	_ = client.Close()
	return nil, errors.New("SMTP relay must support STARTTLS or implicit TLS")
}
