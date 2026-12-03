package service

import (
	"context"
	"database/sql"
	pb "library/internal/pkg/genproto"
	"library/internal/storage/repo"
)

type ReaderService struct {
	reader *repo.ReaderRepo
	pb.UnimplementedReaderServiceServer
}

func NewReaderService(db *sql.DB) *ReaderService {
	return &ReaderService{reader: repo.NewReaderRepo(db)}
}
func (s *ReaderService) CheckEmail(ctx context.Context, req *pb.ReaderEmailReq) (*pb.ReaderEmailState, error) {
	return s.reader.CheckEmail(ctx, req)
}
func (s *ReaderService) Invite(ctx context.Context, req *pb.ReaderEmailReq) (*pb.ReaderInvitation, error) {
	return s.reader.Invite(ctx, req)
}
func (s *ReaderService) CheckSetup(ctx context.Context, req *pb.ReaderTokenReq) (*pb.ReaderEmailReq, error) {
	return s.reader.CheckSetup(ctx, req)
}
func (s *ReaderService) SetPassword(ctx context.Context, req *pb.ReaderPasswordReq) (*pb.Void, error) {
	return s.reader.SetPassword(ctx, req)
}
func (s *ReaderService) Login(ctx context.Context, req *pb.ReaderLoginReq) (*pb.ReaderSession, error) {
	return s.reader.Login(ctx, req)
}
func (s *ReaderService) GetSession(ctx context.Context, req *pb.ReaderTokenReq) (*pb.UserGetRes, error) {
	return s.reader.GetSession(ctx, req)
}
func (s *ReaderService) Logout(ctx context.Context, req *pb.ReaderTokenReq) (*pb.Void, error) {
	return s.reader.Logout(ctx, req)
}
func (s *ReaderService) GetLoans(ctx context.Context, req *pb.ReaderLoansReq) (*pb.BorrowingsGetAllRes, error) {
	return s.reader.GetLoans(ctx, req)
}
