package service

import (
	pb "library/internal/pkg/genproto"
	"testing"
	"time"
)

func TestStatisticsValidation(t *testing.T) {
	today := time.Date(2026, 12, 9, 0, 0, 0, 0, time.UTC)
	valid, err := validateStatistics(&pb.StatisticsReq{}, today)
	if err != nil || valid.FromDate != "2026-11-10" || valid.ToDate != "2026-12-09" || valid.Interval != "day" {
		t.Fatalf("defaults: %+v %v", valid, err)
	}
	for _, req := range []*pb.StatisticsReq{
		{FromDate: "2026-12-10"}, {ToDate: "2026-02-30"}, {ToDate: "2026-12-10"}, {FromDate: "1899-01-01"},
		{Interval: "day; DROP TABLE users"}, {Role: "admin"}, {BookId: "invalid"}, {FromDate: "2020-01-01", Interval: "year"}, {FromDate: "2025-01-01", Interval: "day"},
	} {
		if _, err := validateStatistics(req, today); err == nil {
			t.Fatalf("invalid request accepted: %+v", req)
		}
	}
	for _, interval := range []string{"day", "week", "month", "quarter", "year"} {
		if _, err := validateStatistics(&pb.StatisticsReq{Interval: interval, Role: "teacher", BookId: "00000000-0000-4000-8000-000000000001"}, today); err != nil {
			t.Fatal(err)
		}
	}
}
