package handlers

import (
	"context"
	"github.com/gin-gonic/gin"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "library-gateway/internal/pkg/genproto"
	"library-gateway/internal/pkg/validation"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

const readerCookie = "oxus_reader_session"

func readerError(c *gin.Context, err error) {
	code := status.Code(err)
	httpCode := http.StatusInternalServerError
	key := "unavailable"
	message := "Account service is unavailable. Please try again."
	switch code {
	case codes.NotFound:
		httpCode = 404
		key = "not_registered"
		message = "This email is not registered. Please contact the librarian."
	case codes.Unauthenticated:
		httpCode = 401
		key = "unauthenticated"
		message = status.Convert(err).Message()
	case codes.FailedPrecondition:
		httpCode = 409
		key = "account_conflict"
		message = status.Convert(err).Message()
	case codes.InvalidArgument:
		httpCode = 400
		key = "invalid_request"
		message = status.Convert(err).Message()
	case codes.ResourceExhausted:
		httpCode = 429
		key = "rate_limited"
		message = "Please wait one minute before trying again."
	}
	c.JSON(httpCode, gin.H{"code": key, "error": message})
}
func readerJSON(c *gin.Context, body any) bool {
	if err := c.ShouldBindJSON(body); err != nil {
		c.JSON(400, gin.H{"code": "invalid_request", "error": "Invalid request."})
		return false
	}
	return true
}
func readerEmailBody(c *gin.Context) *pb.ReaderEmailReq {
	var req pb.ReaderEmailReq
	if !readerJSON(c, &req) {
		return nil
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if req.Email == "" || len(req.Email) > 254 || validation.ValidateEmail(req.Email) != nil {
		c.JSON(400, gin.H{"code": "invalid_email", "error": "Enter a valid email address."})
		return nil
	}
	return &req
}
func (h *HTTPHandler) inviteReader(ctx context.Context, email string) string {
	if h.ReaderS == nil || h.ReaderMail == nil || !h.ReaderMail.Ready() {
		return "not_configured"
	}
	invitation, err := h.ReaderS.Invite(ctx, &pb.ReaderEmailReq{Email: email})
	if err != nil {
		if status.Code(err) == codes.ResourceExhausted {
			return "rate_limited"
		}
		return "failed"
	}
	if err = h.ReaderMail.SendSetup(ctx, invitation.Email, invitation.FullName, invitation.Token); err != nil {
		return "failed"
	}
	return "sent"
}
func (h *HTTPHandler) ReaderAccess(c *gin.Context) {
	req := readerEmailBody(c)
	if req == nil {
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 25*time.Second)
	defer cancel()
	state, err := h.ReaderS.CheckEmail(ctx, req)
	if err != nil {
		readerError(c, err)
		return
	}
	if state.PasswordSet {
		c.JSON(200, gin.H{"status": "password_required"})
		return
	}
	delivery := h.inviteReader(ctx, req.Email)
	switch delivery {
	case "sent":
		c.JSON(200, gin.H{"status": "setup_sent"})
	case "rate_limited":
		c.JSON(429, gin.H{"code": "rate_limited", "error": "A setup link was recently requested. Check your email or wait one minute."})
	default:
		c.JSON(503, gin.H{"code": "email_unavailable", "error": "We could not send your setup email. Please contact the librarian."})
	}
}
func (h *HTTPHandler) ReaderCheckSetup(c *gin.Context) {
	var req pb.ReaderTokenReq
	if !readerJSON(c, &req) {
		return
	}
	response, err := h.ReaderS.CheckSetup(c.Request.Context(), &req)
	if err != nil {
		readerError(c, err)
		return
	}
	c.JSON(200, response)
}
func (h *HTTPHandler) ReaderSetPassword(c *gin.Context) {
	var req pb.ReaderPasswordReq
	if !readerJSON(c, &req) {
		return
	}
	if _, err := h.ReaderS.SetPassword(c.Request.Context(), &req); err != nil {
		readerError(c, err)
		return
	}
	c.JSON(200, gin.H{"status": "password_set"})
}
func (h *HTTPHandler) ReaderLogin(c *gin.Context) {
	var req pb.ReaderLoginReq
	if !readerJSON(c, &req) {
		return
	}
	req.Email = strings.TrimSpace(req.Email)
	response, err := h.ReaderS.Login(c.Request.Context(), &req)
	if err != nil {
		readerError(c, err)
		return
	}
	secure := h.Config.READER_COOKIE_SECURE || strings.HasPrefix(h.Config.READER_PUBLIC_URL, "https://")
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(readerCookie, response.Token, 12*60*60, "/", "", secure, true)
	c.JSON(200, gin.H{"user": response.User})
}
func readerSession(c *gin.Context) *pb.ReaderTokenReq {
	token, _ := c.Cookie(readerCookie)
	return &pb.ReaderTokenReq{Token: token}
}
func (h *HTTPHandler) ReaderMe(c *gin.Context) {
	user, err := h.ReaderS.GetSession(c.Request.Context(), readerSession(c))
	if err != nil {
		readerError(c, err)
		return
	}
	c.JSON(200, gin.H{"user": user})
}
func (h *HTTPHandler) ReaderLogout(c *gin.Context) {
	if _, err := h.ReaderS.Logout(c.Request.Context(), readerSession(c)); err != nil {
		readerError(c, err)
		return
	}
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(readerCookie, "", -1, "/", "", h.Config.READER_COOKIE_SECURE || strings.HasPrefix(h.Config.READER_PUBLIC_URL, "https://"), true)
	c.Status(204)
}
func (h *HTTPHandler) ReaderLoans(c *gin.Context) {
	limit, offset, ok := pagination(c)
	if !ok {
		return
	}
	loans, err := h.ReaderS.GetLoans(c.Request.Context(), &pb.ReaderLoansReq{Token: readerSession(c).Token, Limit: int64(limit), Offset: int64(offset)})
	if err != nil {
		readerError(c, err)
		return
	}
	c.JSON(200, loans)
}
func (h *HTTPHandler) InviteReader(c *gin.Context) {
	if validation.ValidateUUID(c.Param("id"), "User ID") != nil {
		c.JSON(400, gin.H{"error": "Invalid user ID"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 25*time.Second)
	defer cancel()
	user, err := h.US.GetUser(ctx, &pb.ByID{Id: c.Param("id")})
	if err != nil {
		readerError(c, err)
		return
	}
	if strings.TrimSpace(user.GetEmail()) == "" {
		c.JSON(400, gin.H{"error": "Add an email address to this borrower first."})
		return
	}
	if user.AccountStatus == "active" {
		c.JSON(409, gin.H{"error": "This account already has a password."})
		return
	}
	delivery := h.inviteReader(ctx, user.GetEmail())
	code := 200
	if delivery != "sent" {
		code = 503
	}
	if delivery == "rate_limited" {
		code = 429
	}
	c.JSON(code, gin.H{"invitation_status": delivery})
}

// Development-only SMTP substitute. The route remains staff-authenticated;
// public sign-in never returns a setup token, even when this option is enabled.
func (h *HTTPHandler) CreateReaderDevSetupLink(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.Header("Referrer-Policy", "no-referrer")
	if !h.Config.READER_DEV_SETUP_LINKS {
		c.JSON(http.StatusNotFound, gin.H{"error": "Development setup links are disabled."})
		return
	}
	if validation.ValidateUUID(c.Param("id"), "User ID") != nil {
		c.JSON(400, gin.H{"error": "Invalid user ID"})
		return
	}
	endpoint, err := url.Parse(h.Config.READER_PUBLIC_URL)
	if err != nil || endpoint.Host == "" || endpoint.User != nil || (endpoint.Scheme != "http" && endpoint.Scheme != "https") {
		c.JSON(503, gin.H{"error": "Configure READER_PUBLIC_URL before creating a setup link."})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	user, err := h.US.GetUser(ctx, &pb.ByID{Id: c.Param("id")})
	if err != nil {
		readerError(c, err)
		return
	}
	if strings.TrimSpace(user.GetEmail()) == "" {
		c.JSON(400, gin.H{"error": "Add an email address to this borrower first."})
		return
	}
	if user.AccountStatus == "active" {
		c.JSON(409, gin.H{"error": "This account already has a password."})
		return
	}
	invitation, err := h.ReaderS.Invite(ctx, &pb.ReaderEmailReq{Email: user.GetEmail()})
	if err != nil {
		readerError(c, err)
		return
	}
	endpoint.Path = strings.TrimRight(endpoint.Path, "/") + "/account/setup"
	endpoint.RawPath = ""
	endpoint.RawQuery = ""
	endpoint.Fragment = "token=" + invitation.Token
	c.JSON(200, gin.H{"setup_url": endpoint.String()})
}

// Apply a bounded per-IP limit and reject cross-origin state changes. Never trust
// forwarded IP headers here: they are controlled by a separately configured proxy.
func (h *HTTPHandler) ReaderGuard() gin.HandlerFunc {
	type window struct {
		start time.Time
		count int
	}
	var mu sync.Mutex
	buckets := map[string]window{}
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Header("Referrer-Policy", "no-referrer")
		if c.Request.Method != "GET" && c.Request.Method != "HEAD" {
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
			if c.ContentType() != "application/json" {
				c.AbortWithStatusJSON(415, gin.H{"error": "Use application/json."})
				return
			}
			origin := c.GetHeader("Origin")
			if origin != "" {
				allowed := false
				for _, value := range strings.Split(h.Config.CORS_ALLOWED_ORIGINS, ",") {
					if strings.TrimSpace(value) == origin {
						allowed = true
					}
				}
				if u, err := url.Parse(h.Config.READER_PUBLIC_URL); err == nil && u.Scheme+"://"+u.Host == origin {
					allowed = true
				}
				if !allowed {
					c.AbortWithStatusJSON(403, gin.H{"error": "Origin is not allowed."})
					return
				}
			}
			key := c.RemoteIP()
			now := time.Now()
			mu.Lock()
			for ip, entry := range buckets {
				if now.Sub(entry.start) > time.Minute {
					delete(buckets, ip)
				}
			}
			entry, exists := buckets[key]
			limited := !exists && len(buckets) >= 10000
			if !limited {
				if entry.start.IsZero() {
					entry.start = now
				}
				entry.count++
				buckets[key] = entry
				limited = entry.count > 120
			}
			mu.Unlock()
			if limited {
				c.Header("Retry-After", "60")
				c.AbortWithStatusJSON(429, gin.H{"code": "rate_limited", "error": "Too many attempts. Please wait one minute."})
				return
			}
		}
		c.Next()
	}
}
