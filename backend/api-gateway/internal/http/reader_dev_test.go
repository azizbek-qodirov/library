package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"library-gateway/internal/http/handlers"
	"library-gateway/internal/pkg/config"
	pb "library-gateway/internal/pkg/genproto"
)

func TestDevelopmentSetupLinks(t *testing.T) {
	const id = "00000000-0000-4000-8000-000000000001"
	for _, name := range []string{"disabled", "anonymous", "reader-cookie", "enabled", "active", "missing-email", "invalid-id", "invalid-url", "rate-limited"} {
		t.Run(name, func(t *testing.T) {
			cfg := &config.Config{STAFF_USERNAME: "staff", STAFF_PASSWORD: "test-only", READER_PUBLIC_URL: "http://localhost:5173/catalog?discard=1#discard", READER_DEV_SETUP_LINKS: name != "disabled"}
			reader, users := &readerStub{}, &userStub{}
			mail := &mailStub{ready: false}
			path := "/user/" + id + "/setup-link"
			want := 200
			switch name {
			case "disabled":
				want = 404
			case "anonymous", "reader-cookie":
				want = 401
			case "active":
				users.profile = &pb.UserGetRes{Email: stringPointer("reader@example.test"), AccountStatus: "active"}
				want = 409
			case "missing-email":
				users.profile = &pb.UserGetRes{AccountStatus: "no_email"}
				want = 400
			case "invalid-id":
				path = "/user/invalid/setup-link"
				want = 400
			case "invalid-url":
				cfg.READER_PUBLIC_URL = "javascript:alert(1)"
				want = 503
			case "rate-limited":
				reader.inviteErr = status.Error(codes.ResourceExhausted, "wait")
				want = 429
			}
			router := NewRouter(&handlers.HTTPHandler{ReaderS: reader, US: users, ReaderMail: mail}, nil, cfg)
			req := httptest.NewRequest(http.MethodPost, path, nil)
			if name != "anonymous" && name != "reader-cookie" {
				req.SetBasicAuth(cfg.STAFF_USERNAME, cfg.STAFF_PASSWORD)
			}
			if name == "reader-cookie" {
				req.AddCookie(&http.Cookie{Name: "oxus_reader_session", Value: "test-only-session"})
			}
			result := httptest.NewRecorder()
			router.ServeHTTP(result, req)
			if result.Code != want {
				t.Fatalf("status %d, want %d", result.Code, want)
			}
			if mail.calls != 0 {
				t.Fatal("development link attempted SMTP delivery")
			}
			if want != 200 {
				if strings.Contains(result.Body.String(), "test-only-setup-token") {
					t.Fatal("setup token leaked on a rejected request")
				}
				return
			}
			var body struct {
				SetupURL string `json:"setup_url"`
			}
			if err := json.Unmarshal(result.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			u, err := url.Parse(body.SetupURL)
			if err != nil || u.Path != "/catalog/account/setup" || u.RawQuery != "" || u.Fragment != "token=test-only-setup-token" {
				t.Fatal("invalid setup link")
			}
			if result.Header().Get("Cache-Control") != "no-store" || result.Header().Get("Referrer-Policy") != "no-referrer" {
				t.Fatal("setup response can be cached or referred")
			}
			if len(result.Result().Cookies()) != 0 {
				t.Fatal("setup link unexpectedly signed in the reader")
			}
		})
	}
}

func stringPointer(value string) *string { return &value }

func TestDevelopmentSetupCapabilityAndPublicIsolation(t *testing.T) {
	for _, enabled := range []bool{false, true} {
		cfg := &config.Config{STAFF_USERNAME: "staff", STAFF_PASSWORD: "test-only", READER_PUBLIC_URL: "http://localhost:5173", CORS_ALLOWED_ORIGINS: "http://localhost:5174", READER_DEV_SETUP_LINKS: enabled}
		reader := &readerStub{}
		router := NewRouter(&handlers.HTTPHandler{ReaderS: reader}, nil, cfg)
		req := httptest.NewRequest("GET", "/staff/session", nil)
		req.SetBasicAuth(cfg.STAFF_USERNAME, cfg.STAFF_PASSWORD)
		req.Header.Set("Origin", "http://localhost:5174")
		result := httptest.NewRecorder()
		router.ServeHTTP(result, req)
		if result.Code != 204 || (result.Header().Get("X-Reader-Dev-Setup-Links") == "true") != enabled {
			t.Fatal("incorrect staff capability")
		}
		if result.Header().Get("Access-Control-Expose-Headers") != "X-Reader-Dev-Setup-Links" {
			t.Fatal("native-development UI cannot read capability")
		}
		public := httptest.NewRequest("POST", "/reader/access", strings.NewReader(`{"email":"reader@example.test"}`))
		public.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		router.ServeHTTP(response, public)
		if response.Code != 503 || strings.Contains(response.Body.String(), "setup_url") || reader.invites != 0 {
			t.Fatal("public sign-in gained SMTP bypass")
		}
	}
}
