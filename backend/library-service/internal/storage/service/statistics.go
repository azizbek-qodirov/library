package service

import (
	"context"
	"database/sql"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"library/internal/pkg/funcs"
	pb "library/internal/pkg/genproto"
	"library/internal/storage/repo"
	"regexp"
	"time"
)

type StatisticsService struct {
	repo *repo.StatisticsRepo
	pb.UnimplementedStatisticsServiceServer
}

func NewStatisticsService(db *sql.DB) *StatisticsService {
	return &StatisticsService{repo: repo.NewStatisticsRepo(db)}
}
func (s *StatisticsService) GetStatistics(ctx context.Context, req *pb.StatisticsReq) (*pb.StatisticsRes, error) {
	resolved, err := validateStatistics(req, funcs.LibraryToday())
	if err != nil {
		return nil, err
	}
	return s.repo.Get(ctx, resolved, funcs.LibraryToday())
}
func validateStatistics(req *pb.StatisticsReq, today time.Time) (*pb.StatisticsReq, error) {
	r := &pb.StatisticsReq{FromDate: req.FromDate, ToDate: req.ToDate, Interval: req.Interval, Role: req.Role, BookId: req.BookId}
	if r.ToDate == "" {
		r.ToDate = today.Format(time.DateOnly)
	}
	end, e := time.Parse(time.DateOnly, r.ToDate)
	if e != nil || end.After(today) {
		return nil, status.Error(codes.InvalidArgument, "statistics end date must be a valid date on or before today")
	}
	if r.FromDate == "" {
		r.FromDate = end.AddDate(0, 0, -29).Format(time.DateOnly)
	}
	start, e := time.Parse(time.DateOnly, r.FromDate)
	if e != nil || start.After(end) || start.Year() < 1900 || end.After(start.AddDate(5, 0, 0)) {
		return nil, status.Error(codes.InvalidArgument, "statistics date range must be ordered and no longer than five years")
	}
	if r.Interval == "" {
		r.Interval = "day"
	}
	switch r.Interval {
	case "day", "week", "month", "quarter", "year":
	default:
		return nil, status.Error(codes.InvalidArgument, "invalid statistics interval")
	}
	if r.Interval == "day" && end.Sub(start) >= 366*24*time.Hour {
		return nil, status.Error(codes.InvalidArgument, "daily statistics support at most 366 days; choose a larger interval")
	}
	if r.Role != "" && r.Role != "student" && r.Role != "teacher" {
		return nil, status.Error(codes.InvalidArgument, "invalid borrower role")
	}
	if r.BookId != "" && !regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`).MatchString(r.BookId) {
		return nil, status.Error(codes.InvalidArgument, "invalid book ID")
	}
	return r, nil
}
