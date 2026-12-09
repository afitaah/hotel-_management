package auth

import (
	"fmt"
	"net"
	"net/smtp"
	"os"
	"strings"
)

func smtpConfigured() bool {
	return strings.TrimSpace(os.Getenv("HMS_SMTP_HOST")) != "" &&
		strings.TrimSpace(os.Getenv("HMS_SMTP_FROM")) != ""
}

// deliverSMTP sends a plain-text message through the configured SMTP relay.
func deliverSMTP(to, subject, body string) error {
	host := strings.TrimSpace(os.Getenv("HMS_SMTP_HOST"))
	port := strings.TrimSpace(os.Getenv("HMS_SMTP_PORT"))
	if port == "" {
		port = "587"
	}
	from := strings.TrimSpace(os.Getenv("HMS_SMTP_FROM"))
	if host == "" || from == "" {
		return fmt.Errorf("SMTP delivery is not configured (set HMS_SMTP_HOST and HMS_SMTP_FROM)")
	}
	addr := net.JoinHostPort(host, port)
	msg := []byte(strings.Join([]string{
		"From: " + from,
		"To: " + to,
		"Subject: " + subject,
		"MIME-Version: 1.0",
		"Content-Type: text/plain; charset=UTF-8",
		"",
		body,
	}, "\r\n"))

	user := strings.TrimSpace(os.Getenv("HMS_SMTP_USER"))
	pass := os.Getenv("HMS_SMTP_PASSWORD")
	var auth smtp.Auth
	if user != "" {
		auth = smtp.PlainAuth("", user, pass, host)
	}
	if err := smtp.SendMail(addr, auth, from, []string{to}, msg); err != nil {
		return fmt.Errorf("SMTP delivery failed: %w", err)
	}
	return nil
}
