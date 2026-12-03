package repo

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "library/internal/pkg/genproto"
)

type ReaderRepo struct{ db *sql.DB }

func NewReaderRepo(db *sql.DB) *ReaderRepo { return &ReaderRepo{db: db} }
func readerEmail(value string) string      { return strings.ToLower(strings.TrimSpace(value)) }
func tokenHash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
func newReaderToken() (string, error) {
	var value [32]byte
	if _, err := rand.Read(value[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(value[:]), nil
}
func validReaderToken(token string) bool {
	value, err := base64.RawURLEncoding.DecodeString(token)
	return err == nil && len(value) == 32
}

func (r *ReaderRepo) readerID(ctx context.Context, email string) (string, error) {
	var id string
	var count int
	err := r.db.QueryRowContext(ctx, `SELECT coalesce(min(id::text), ''), count(*) FROM users WHERE lower(btrim(email)) = $1 AND $1 <> ''`, readerEmail(email)).Scan(&id, &count)
	if err != nil {
		return "", err
	}
	if count == 0 {
		return "", status.Error(codes.NotFound, "This email is not registered. Please contact the librarian.")
	}
	if count != 1 {
		return "", status.Error(codes.FailedPrecondition, "This email belongs to multiple borrower records. Please contact the librarian.")
	}
	return id, nil
}
func (r *ReaderRepo) CheckEmail(ctx context.Context, req *pb.ReaderEmailReq) (*pb.ReaderEmailState, error) {
	id, err := r.readerID(ctx, req.Email)
	if err != nil {
		return nil, err
	}
	var exists bool
	err = r.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM reader_accounts WHERE user_id = $1 AND password_hash IS NOT NULL)`, id).Scan(&exists)
	return &pb.ReaderEmailState{PasswordSet: exists}, err
}
func (r *ReaderRepo) Invite(ctx context.Context, req *pb.ReaderEmailReq) (*pb.ReaderInvitation, error) {
	id, err := r.readerID(ctx, req.Email)
	if err != nil {
		return nil, err
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var email, name string
	if err = tx.QueryRowContext(ctx, `SELECT lower(btrim(email)), full_name FROM users WHERE id=$1 FOR UPDATE`, id).Scan(&email, &name); err != nil {
		return nil, err
	}
	if email != readerEmail(req.Email) {
		return nil, status.Error(codes.FailedPrecondition, "The registered email changed. Please try again.")
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO reader_accounts(user_id,email) VALUES ($1,$2) ON CONFLICT(user_id) DO NOTHING`, id, email); err != nil {
		return nil, err
	}
	var password sql.NullString
	if err = tx.QueryRowContext(ctx, `SELECT password_hash FROM reader_accounts WHERE user_id=$1 FOR UPDATE`, id).Scan(&password); err != nil {
		return nil, err
	}
	if password.Valid {
		return nil, status.Error(codes.FailedPrecondition, "A password is already set. Please sign in.")
	}
	var recent bool
	if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM reader_setup_tokens WHERE user_id=$1 AND created_at > now()-interval '1 minute')`, id).Scan(&recent); err != nil {
		return nil, err
	}
	if recent {
		return nil, status.Error(codes.ResourceExhausted, "Please wait one minute before requesting another email.")
	}
	token, err := newReaderToken()
	if err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM reader_setup_tokens WHERE user_id=$1 AND expires_at <= now()`, id); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO reader_setup_tokens(token_hash,user_id) VALUES ($1,$2)`, tokenHash(token), id); err != nil {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return &pb.ReaderInvitation{Email: email, FullName: name, Token: token}, nil
}
func (r *ReaderRepo) CheckSetup(ctx context.Context, req *pb.ReaderTokenReq) (*pb.ReaderEmailReq, error) {
	if !validReaderToken(req.Token) {
		return nil, status.Error(codes.Unauthenticated, "This setup link is invalid or expired.")
	}
	var email string
	err := r.db.QueryRowContext(ctx, `SELECT a.email FROM reader_setup_tokens t JOIN reader_accounts a ON a.user_id=t.user_id WHERE t.token_hash=$1 AND t.expires_at>now() AND a.password_hash IS NULL`, tokenHash(req.Token)).Scan(&email)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, status.Error(codes.Unauthenticated, "This setup link is invalid or expired.")
	}
	return &pb.ReaderEmailReq{Email: email}, err
}
func (r *ReaderRepo) SetPassword(ctx context.Context, req *pb.ReaderPasswordReq) (*pb.Void, error) {
	if utf8.RuneCountInString(req.Password) < 12 || len(req.Password) > 72 {
		return nil, status.Error(codes.InvalidArgument, "Use at least 12 characters and no more than 72 bytes for your password.")
	}
	if !validReaderToken(req.Token) {
		return nil, status.Error(codes.Unauthenticated, "This setup link is invalid or expired.")
	}
	// Hash before taking the row lock; the transaction below makes token use atomic.
	hashed, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var id string
	err = tx.QueryRowContext(ctx, `SELECT a.user_id FROM reader_setup_tokens t JOIN reader_accounts a ON a.user_id=t.user_id WHERE t.token_hash=$1 AND t.expires_at>now() AND a.password_hash IS NULL FOR UPDATE OF a`, tokenHash(req.Token)).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, status.Error(codes.Unauthenticated, "This setup link is invalid or expired.")
	}
	if err != nil {
		return nil, err
	}
	// Recheck after locking: another setup request might have committed while we waited.
	result, err := tx.ExecContext(ctx, `UPDATE reader_accounts SET password_hash=$1,password_set_at=now() WHERE user_id=$2 AND password_hash IS NULL`, string(hashed), id)
	if err != nil {
		return nil, err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return nil, err
	}
	if n != 1 {
		return nil, status.Error(codes.Unauthenticated, "This setup link has already been used.")
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM reader_setup_tokens WHERE user_id=$1`, id); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM reader_sessions WHERE user_id=$1`, id); err != nil {
		return nil, err
	}
	return &pb.Void{}, tx.Commit()
}
func (r *ReaderRepo) Login(ctx context.Context, req *pb.ReaderLoginReq) (*pb.ReaderSession, error) {
	if len(req.Password) > 72 {
		return nil, status.Error(codes.Unauthenticated, "Incorrect email or password.")
	}
	id, err := r.readerID(ctx, req.Email)
	if err != nil {
		return nil, err
	}
	var password sql.NullString
	var locked sql.NullTime
	err = r.db.QueryRowContext(ctx, `SELECT password_hash,locked_until FROM reader_accounts WHERE user_id=$1`, id).Scan(&password, &locked)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !password.Valid) {
		return nil, status.Error(codes.FailedPrecondition, "Set your password using the link sent to your email first.")
	}
	if err != nil {
		return nil, err
	}
	if locked.Valid && locked.Time.After(time.Now()) {
		return nil, status.Error(codes.ResourceExhausted, "Please wait one minute before trying again.")
	}
	if bcrypt.CompareHashAndPassword([]byte(password.String), []byte(req.Password)) != nil {
		_, updateErr := r.db.ExecContext(ctx, `UPDATE reader_accounts SET
   failed_attempts=CASE WHEN locked_until<=now() THEN 1 ELSE failed_attempts+1 END,
   locked_until=CASE WHEN locked_until<=now() THEN NULL WHEN failed_attempts+1>=5 THEN now()+interval '1 minute' ELSE locked_until END
   WHERE user_id=$1 AND password_hash=$2`, id, password.String)
		if updateErr != nil {
			return nil, updateErr
		}
		return nil, status.Error(codes.Unauthenticated, "Incorrect email or password.")
	}

	token, err := newReaderToken()
	if err != nil {
		return nil, err
	}
	// Do not issue a session if the librarian changed the email during password verification.
	result, err := r.db.ExecContext(ctx, `INSERT INTO reader_sessions(token_hash,user_id) SELECT $1,user_id FROM reader_accounts WHERE user_id=$2 AND email=$3 AND password_hash=$4`, tokenHash(token), id, readerEmail(req.Email), password.String)
	if err != nil {
		return nil, err
	}
	if err = requireAffected(result, nil); err != nil {
		return nil, status.Error(codes.Unauthenticated, "Your account changed. Please sign in again.")
	}
	_, _ = r.db.ExecContext(ctx, `UPDATE reader_accounts SET failed_attempts=0,locked_until=NULL WHERE user_id=$1 AND password_hash=$2`, id, password.String)
	user, err := r.GetSession(ctx, &pb.ReaderTokenReq{Token: token})
	if err != nil {
		return nil, err
	}
	// Bound storage used by expired sessions without deleting other active devices.
	_, _ = r.db.ExecContext(ctx, `DELETE FROM reader_sessions WHERE user_id=$1 AND expires_at<=now()`, id)
	return &pb.ReaderSession{Token: token, User: user}, nil
}
func (r *ReaderRepo) GetSession(ctx context.Context, req *pb.ReaderTokenReq) (*pb.UserGetRes, error) {
	if !validReaderToken(req.Token) {
		return nil, status.Error(codes.Unauthenticated, "Please sign in to your account.")
	}
	user, err := readJSON[pb.UserGetRes](r.db.QueryRowContext(ctx, `SELECT to_jsonb(u) FROM reader_sessions s JOIN reader_accounts a ON a.user_id=s.user_id JOIN users u ON u.id=a.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.password_hash IS NOT NULL`, tokenHash(req.Token)))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, status.Error(codes.Unauthenticated, "Your session expired. Please sign in again.")
	}
	return user, err
}
func (r *ReaderRepo) Logout(ctx context.Context, req *pb.ReaderTokenReq) (*pb.Void, error) {
	_, err := r.db.ExecContext(ctx, `DELETE FROM reader_sessions WHERE token_hash=$1`, tokenHash(req.Token))
	return &pb.Void{}, err
}
func (r *ReaderRepo) GetLoans(ctx context.Context, req *pb.ReaderLoansReq) (*pb.BorrowingsGetAllRes, error) {
	user, err := r.GetSession(ctx, &pb.ReaderTokenReq{Token: req.Token})
	if err != nil {
		return nil, err
	}
	if req.Limit <= 0 {
		req.Limit = 20
	}
	if req.Limit > 100 || req.Offset < 0 {
		return nil, status.Error(codes.InvalidArgument, "Invalid pagination.")
	}
	// The borrower ID always comes from the session, never from a client parameter.
	rows, err := r.db.QueryContext(ctx, `SELECT `+borrowingJSON+` FROM borrowings l JOIN books b ON b.id=l.book_id JOIN users u ON u.id=l.user_id WHERE l.user_id=$1 ORDER BY l.created_at DESC,l.id LIMIT $2 OFFSET $3`, user.Id, req.Limit, req.Offset)
	if err != nil {
		return nil, err
	}
	loans, err := readJSONList[pb.BorrowingGetRes](rows)
	if err != nil {
		return nil, err
	}
	for _, loan := range loans {
		loan.Notes = ""
	} // Internal librarian notes are not reader-facing.
	var count int64
	err = r.db.QueryRowContext(ctx, `SELECT count(*) FROM borrowings WHERE user_id=$1`, user.Id).Scan(&count)
	return &pb.BorrowingsGetAllRes{Borrowings: loans, TotalCount: count}, err
}
