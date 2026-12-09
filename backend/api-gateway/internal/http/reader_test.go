package api

import (
	"context"
	"errors"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"library-gateway/internal/http/handlers"
	"library-gateway/internal/pkg/config"
	pb "library-gateway/internal/pkg/genproto"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type readerStub struct {
	pb.ReaderServiceClient
	active    bool
	invites   int
	inviteErr error
}

func (s *readerStub) CheckEmail(_ context.Context, r *pb.ReaderEmailReq, _ ...grpc.CallOption) (*pb.ReaderEmailState, error) {
	if r.Email == "missing@example.test" {
		return nil, status.Error(codes.NotFound, "missing")
	}
	return &pb.ReaderEmailState{PasswordSet: s.active}, nil
}
func (s *readerStub) Invite(_ context.Context, r *pb.ReaderEmailReq, _ ...grpc.CallOption) (*pb.ReaderInvitation, error) {
	s.invites++
	if s.inviteErr != nil {
		return nil, s.inviteErr
	}
	return &pb.ReaderInvitation{Email: r.Email, FullName: "Test reader", Token: "test-only-setup-token"}, nil
}
func (s *readerStub) Login(_ context.Context, r *pb.ReaderLoginReq, _ ...grpc.CallOption) (*pb.ReaderSession, error) {
	if r.Password != "test-only-password" {
		return nil, status.Error(codes.Unauthenticated, "Incorrect email or password.")
	}
	return &pb.ReaderSession{Token: "test-only-session", User: &pb.UserGetRes{Id: "test-reader", FullName: "Test reader"}}, nil
}
func (s *readerStub) GetSession(_ context.Context, r *pb.ReaderTokenReq, _ ...grpc.CallOption) (*pb.UserGetRes, error) {
	if r.Token != "test-only-session" {
		return nil, status.Error(codes.Unauthenticated, "Please sign in.")
	}
	return &pb.UserGetRes{Id: "test-reader"}, nil
}

type mailStub struct {
	ready bool
	fail  bool
	calls int
}

func (s *mailStub) Ready() bool { return s.ready }
func (s *mailStub) SendSetup(_ context.Context, _, _, _ string) error {
	s.calls++
	if s.fail {
		return errors.New("test delivery failed")
	}
	return nil
}

type userStub struct {
	pb.UserServiceClient
	created bool
	profile *pb.UserGetRes
}

func (s *userStub) CreateUser(_ context.Context, _ *pb.UserCreateReq, _ ...grpc.CallOption) (*pb.Void, error) {
	s.created = true
	return &pb.Void{}, nil
}
func (s *userStub) GetUser(_ context.Context, _ *pb.ByID, _ ...grpc.CallOption) (*pb.UserGetRes, error) {
	if s.profile != nil {
		return s.profile, nil
	}
	email := "reader@example.test"
	return &pb.UserGetRes{Email: &email, AccountStatus: "pending"}, nil
}
func TestReaderRoutesAndInvitations(t *testing.T) {
	reader := &readerStub{}
	mail := &mailStub{ready: true}
	users := &userStub{}
	cfg := &config.Config{STAFF_USERNAME: "staff", STAFF_PASSWORD: "test-staff-password", READER_PUBLIC_URL: "https://library.example.test", READER_COOKIE_SECURE: true}
	router := NewRouter(&handlers.HTTPHandler{ReaderS: reader, ReaderMail: mail, US: users}, nil, cfg)
	request := func(method, path, body, origin string, staff bool, cookie *http.Cookie) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if method == "POST" {
			req.Header.Set("Content-Type", "application/json")
		}
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		if staff {
			req.SetBasicAuth(cfg.STAFF_USERNAME, cfg.STAFF_PASSWORD)
		}
		if cookie != nil {
			req.AddCookie(cookie)
		}
		result := httptest.NewRecorder()
		router.ServeHTTP(result, req)
		return result
	}
	if r := request("POST", "/reader/access", `{"email":"missing@example.test"}`, "", false, nil); r.Code != 404 {
		t.Fatalf("missing email: %d %s", r.Code, r.Body)
	}
	if r := request("POST", "/reader/access", `{"email":"reader@example.test"}`, "https://evil.example", false, nil); r.Code != 403 {
		t.Fatalf("cross-origin: %d", r.Code)
	}
	if mail.calls != 0 {
		t.Fatal("cross-origin request sent mail")
	}
	if r := request("POST", "/reader/access", `{"email":"reader@example.test"}`, "https://library.example.test", false, nil); r.Code != 200 || !strings.Contains(r.Body.String(), "setup_sent") || strings.Contains(r.Body.String(), "test-only-setup-token") {
		t.Fatalf("pending account: %d %s", r.Code, r.Body)
	}
	if mail.calls != 1 {
		t.Fatal("setup email was not delivered")
	}
	reader.active = true
	if r := request("POST", "/reader/access", `{"email":"reader@example.test"}`, "", false, nil); r.Code != 200 || !strings.Contains(r.Body.String(), "password_required") {
		t.Fatalf("active account: %d %s", r.Code, r.Body)
	}
	if mail.calls != 1 {
		t.Fatal("active account was sent another setup link")
	}
	if r := request("POST", "/reader/login", `{"email":"reader@example.test","password":"wrong"}`, "", false, nil); r.Code != 401 || len(r.Result().Cookies()) != 0 {
		t.Fatalf("wrong password: %d", r.Code)
	}
	result := request("POST", "/reader/login", `{"email":"reader@example.test","password":"test-only-password"}`, "", false, nil)
	cookies := result.Result().Cookies()
	if result.Code != 200 || len(cookies) != 1 {
		t.Fatalf("login: %d %s", result.Code, result.Body)
	}
	cookie := cookies[0]
	if !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteLaxMode || cookie.MaxAge != 43200 {
		t.Fatalf("cookie: %+v", cookie)
	}
	if strings.Contains(result.Body.String(), "test-only-session") {
		t.Fatal("session token exposed in JSON")
	}
	if r := request("GET", "/reader/me", "", "", false, cookie); r.Code != 200 || r.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("profile: %d", r.Code)
	}
	if r := request("GET", "/users", "", "", false, cookie); r.Code != 401 {
		t.Fatalf("reader reached staff route: %d", r.Code)
	}
	if r := request("PUT", "/user/123", `{"full_name":"Hacked"}`, "", false, cookie); r.Code != 401 {
		t.Fatalf("reader edited profile: %d", r.Code)
	}
	if r := request("POST", "/user", `{"full_name":"Test reader","email":"reader@example.test","role":"student"}`, "", false, nil); r.Code != 401 {
		t.Fatalf("public registration: %d", r.Code)
	}
	mail.fail = true
	if r := request("POST", "/user", `{"full_name":"Test reader","email":"reader@example.test","role":"student"}`, "", true, nil); r.Code != 201 || !strings.Contains(r.Body.String(), `"invitation_status":"failed"`) || !users.created {
		t.Fatalf("failed mail lost registration: %d %s", r.Code, r.Body)
	}
	mail.fail = false
	if r := request("POST", "/user", `{"full_name":"Test reader","email":"reader@example.test","role":"student"}`, "", true, nil); r.Code != 201 || !strings.Contains(r.Body.String(), `"invitation_status":"sent"`) {
		t.Fatalf("automatic invitation: %d %s", r.Code, r.Body)
	}
	mail.ready = false
	if r := request("POST", "/user", `{"full_name":"Test reader","email":"reader@example.test","role":"student"}`, "", true, nil); r.Code != 201 || !strings.Contains(r.Body.String(), `"invitation_status":"not_configured"`) {
		t.Fatalf("unconfigured mail: %d %s", r.Code, r.Body)
	}
}
func TestReaderRateAndContentLimits(t *testing.T) {
	router := NewRouter(&handlers.HTTPHandler{ReaderS: &readerStub{active: true}}, nil, &config.Config{})
	plain := httptest.NewRecorder()
	router.ServeHTTP(plain, httptest.NewRequest("POST", "/reader/access", strings.NewReader(`{"email":"x@example.test"}`)))
	if plain.Code != 415 {
		t.Fatalf("non-JSON: %d", plain.Code)
	}
	for i := 0; i < 121; i++ {
		req := httptest.NewRequest("POST", "/reader/access", strings.NewReader(`{"email":"x@example.test"}`))
		req.Header.Set("Content-Type", "application/json")
		result := httptest.NewRecorder()
		router.ServeHTTP(result, req)
		if i == 120 && result.Code != 429 {
			t.Fatalf("missing throttle: %d", result.Code)
		}
	}
}
