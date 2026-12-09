package api

import (
	"context"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"library-gateway/internal/http/handlers"
	"library-gateway/internal/pkg/config"
	pb "library-gateway/internal/pkg/genproto"
	"net/http/httptest"
	"testing"
)

type statisticsStub struct {
	pb.StatisticsServiceClient
	request *pb.StatisticsReq
}

func (s *statisticsStub) GetStatistics(_ context.Context, r *pb.StatisticsReq, _ ...grpc.CallOption) (*pb.StatisticsRes, error) {
	s.request = r
	if r.Interval == "invalid" {
		return nil, status.Error(codes.InvalidArgument, "invalid statistics interval")
	}
	return &pb.StatisticsRes{FromDate: r.FromDate, Summary: &pb.StatisticsSummary{Checkouts: 5}}, nil
}
func TestStatisticsStaffAPI(t *testing.T) {
	stub := &statisticsStub{}
	cfg := &config.Config{STAFF_USERNAME: "staff", STAFF_PASSWORD: "test-only"}
	router := NewRouter(&handlers.HTTPHandler{StatisticsS: stub}, nil, cfg)
	request := func(path string, staff bool) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", path, nil)
		if staff {
			r.SetBasicAuth(cfg.STAFF_USERNAME, cfg.STAFF_PASSWORD)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		return w
	}
	if r := request("/statistics", false); r.Code != 401 || stub.request != nil {
		t.Fatal("public statistics allowed")
	}
	r := request("/statistics?from_date=2026-12-01&to_date=2026-12-07&interval=week&role=teacher&book_id=00000000-0000-4000-8000-000000000001", true)
	if r.Code != 200 || r.Header().Get("Cache-Control") != "no-store" || stub.request.Role != "teacher" || stub.request.Interval != "week" || stub.request.FromDate != "2026-12-01" || stub.request.BookId == "" {
		t.Fatalf("invalid staff report: %d %+v", r.Code, stub.request)
	}
	if r := request("/statistics?interval=invalid", true); r.Code != 400 {
		t.Fatalf("invalid statistics request: %d", r.Code)
	}
}
