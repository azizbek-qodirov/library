// Package readeremail delivers setup links without logging credentials or tokens.
package readeremail

import (
	"context"
	"crypto/tls"
	"fmt"
	"library-gateway/internal/pkg/config"
	"net"
	"net/mail"
	"net/smtp"
	"net/url"
	"strings"
	"time"
)

type Sender interface {
	Ready() bool
	SendSetup(context.Context, string, string, string) error
}
type SMTP struct{ cfg *config.Config }

func New(cfg *config.Config) *SMTP { return &SMTP{cfg: cfg} }
func (s *SMTP) Ready() bool {
	if s == nil || s.cfg == nil {
		return false
	}
	c := s.cfg
	u, err := url.Parse(c.READER_PUBLIC_URL)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil {
		return false
	}
	_, err = mail.ParseAddress(c.SMTP_FROM)
	return c.SMTP_HOST != "" && c.SMTP_PORT != "" && err == nil
}
func (s *SMTP) SendSetup(ctx context.Context, email, name, token string) error {
	if !s.Ready() {
		return fmt.Errorf("email delivery is not configured")
	}
	c := s.cfg
	to, err := mail.ParseAddress(email)
	if err != nil || to.Address != email {
		return fmt.Errorf("invalid recipient")
	}
	from, err := mail.ParseAddress(c.SMTP_FROM)
	if err != nil {
		return err
	}
	endpoint, err := url.Parse(c.READER_PUBLIC_URL)
	if err != nil {
		return err
	}
	endpoint.Path = strings.TrimRight(endpoint.Path, "/") + "/account/setup"
	endpoint.RawQuery = ""
	endpoint.Fragment = "token=" + token
	name = strings.NewReplacer("\r", " ", "\n", " ").Replace(name)
	message := fmt.Sprintf("From: %s\r\nTo: %s\r\nSubject: OXUS Library - Set up your account\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\nHello %s,\r\n\r\nYour librarian has registered your library account. Open this link to set your password:\r\n%s\r\n\r\nThe link expires in 24 hours and can be used once. Your profile is managed by the librarian.\r\n\r\nKutubxona hisobingiz yaratildi. Parol o'rnatish uchun yuqoridagi havolani oching. Havola 24 soat amal qiladi va bir marta ishlatiladi.\r\n\r\nOXUS University Library\r\n", from.String(), to.Address, name, endpoint.String())
	dialer := net.Dialer{Timeout: 10 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(c.SMTP_HOST, c.SMTP_PORT))
	if err != nil {
		return err
	}
	defer conn.Close()
	deadline := time.Now().Add(15 * time.Second)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	_ = conn.SetDeadline(deadline)
	tlsConfig := &tls.Config{ServerName: c.SMTP_HOST, MinVersion: tls.VersionTLS12}
	if c.SMTP_TLS_MODE == "tls" {
		secured := tls.Client(conn, tlsConfig)
		if err = secured.HandshakeContext(ctx); err != nil {
			return err
		}
		conn = secured
	}
	client, err := smtp.NewClient(conn, c.SMTP_HOST)
	if err != nil {
		return err
	}
	defer client.Close()
	switch c.SMTP_TLS_MODE {
	case "starttls", "":
		if ok, _ := client.Extension("STARTTLS"); !ok {
			return fmt.Errorf("SMTP server does not offer required STARTTLS")
		}
		if err = client.StartTLS(tlsConfig); err != nil {
			return err
		}
	case "tls", "none":
	default:
		return fmt.Errorf("invalid SMTP_TLS_MODE")
	}
	if c.SMTP_USERNAME != "" {
		if err = client.Auth(smtp.PlainAuth("", c.SMTP_USERNAME, c.SMTP_PASSWORD, c.SMTP_HOST)); err != nil {
			return err
		}
	}
	if err = client.Mail(from.Address); err != nil {
		return err
	}
	if err = client.Rcpt(to.Address); err != nil {
		return err
	}
	writer, err := client.Data()
	if err != nil {
		return err
	}
	if _, err = writer.Write([]byte(message)); err != nil {
		_ = writer.Close()
		return err
	}
	if err = writer.Close(); err != nil {
		return err
	}
	return client.Quit()
}
