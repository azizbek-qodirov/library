package repo

import (
	"context"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "library/internal/pkg/genproto"
	"strings"
	"sync"
	"testing"
)

func TestReaderAccountLifecycle(t *testing.T) {
	for _, borrowerType := range []string{"student", "teacher"} {
		t.Run(borrowerType, func(t *testing.T) { testReaderAccountLifecycle(t, borrowerType) })
	}
}

func testReaderAccountLifecycle(t *testing.T, borrowerType string) {
	db := testDatabase(t, nil)
	ctx := context.Background()
	r := NewReaderRepo(db)
	id := insertID(t, db, `INSERT INTO users(full_name,role,email,group_name,phone) VALUES ('Borrower One',$1,'reader@example.test','CS-01','+998901234567') RETURNING id`, borrowerType)
	other := insertID(t, db, `INSERT INTO users(full_name,role,email) VALUES ('Borrower Two','student','other@example.test') RETURNING id`)
	if _, err := r.CheckEmail(ctx, &pb.ReaderEmailReq{Email: "missing@example.test"}); status.Code(err) != codes.NotFound {
		t.Fatalf("unknown email: %v", err)
	}
	state, err := r.CheckEmail(ctx, &pb.ReaderEmailReq{Email: " READER@EXAMPLE.TEST "})
	if err != nil || state.PasswordSet {
		t.Fatalf("initial state: %v %v", state, err)
	}
	invite, err := r.Invite(ctx, &pb.ReaderEmailReq{Email: "reader@example.test"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.Invite(ctx, &pb.ReaderEmailReq{Email: invite.Email}); status.Code(err) != codes.ResourceExhausted {
		t.Fatalf("invite throttle: %v", err)
	}
	var stored string
	if err = db.QueryRow(`SELECT token_hash FROM reader_setup_tokens WHERE user_id=$1`, id).Scan(&stored); err != nil || stored == invite.Token {
		t.Fatalf("token stored unhashed: %v", err)
	}
	info, err := r.CheckSetup(ctx, &pb.ReaderTokenReq{Token: invite.Token})
	if err != nil || info.Email != "reader@example.test" {
		t.Fatalf("setup email: %v %v", info, err)
	}
	if _, err = r.SetPassword(ctx, &pb.ReaderPasswordReq{Token: invite.Token, Password: "short"}); status.Code(err) != codes.InvalidArgument {
		t.Fatalf("short password: %v", err)
	}
	// Only one racing request may consume the setup token.
	var workers sync.WaitGroup
	results := make(chan error, 2)
	for range 2 {
		workers.Add(1)
		go func() {
			defer workers.Done()
			_, err := r.SetPassword(ctx, &pb.ReaderPasswordReq{Token: invite.Token, Password: "A long test password 2026"})
			results <- err
		}()
	}
	workers.Wait()
	close(results)
	success := 0
	for err := range results {
		if err == nil {
			success++
		} else if status.Code(err) != codes.Unauthenticated {
			t.Fatal(err)
		}
	}
	if success != 1 {
		t.Fatalf("concurrent setup successes: %d", success)
	}
	if _, err = r.CheckSetup(ctx, &pb.ReaderTokenReq{Token: invite.Token}); status.Code(err) != codes.Unauthenticated {
		t.Fatalf("reused token: %v", err)
	}
	if err = db.QueryRow(`SELECT password_hash FROM reader_accounts WHERE user_id=$1`, id).Scan(&stored); err != nil || !strings.HasPrefix(stored, "$2") {
		t.Fatalf("password not hashed: %v", err)
	}
	if _, err = r.Login(ctx, &pb.ReaderLoginReq{Email: invite.Email, Password: "incorrect"}); status.Code(err) != codes.Unauthenticated {
		t.Fatalf("wrong password: %v", err)
	}
	session, err := r.Login(ctx, &pb.ReaderLoginReq{Email: "READER@example.test", Password: "A long test password 2026"})
	if err != nil {
		t.Fatal(err)
	}
	user, err := r.GetSession(ctx, &pb.ReaderTokenReq{Token: session.Token})
	if err != nil || user.Id != id || user.Role != borrowerType {
		t.Fatalf("session user: %v %v", user, err)
	}
	if err = db.QueryRow(`SELECT token_hash FROM reader_sessions WHERE user_id=$1`, id).Scan(&stored); err != nil || stored == session.Token {
		t.Fatalf("session stored unhashed: %v", err)
	}
	if _, err = NewBookRepo(db).CreateBook(ctx, &pb.BookCreateReq{Title: "Own loans", TotalCopies: 2, PageCount: 100}); err != nil {
		t.Fatal(err)
	}
	books, err := NewBookRepo(db).GetAllBooks(ctx, &pb.BooksGetAllReq{Search: "Own loans", Limit: 20})
	if err != nil {
		t.Fatal(err)
	}
	for _, uid := range []string{id, other} {
		if _, err = NewBorrowingRepo(db).Create(ctx, &pb.BorrowingCreateReq{BookId: books.Books[0].Id, UserId: uid, FromDate: "2026-01-01", DueDate: "2026-02-01", Notes: "Private staff note"}); err != nil {
			t.Fatal(err)
		}
	}
	loans, err := r.GetLoans(ctx, &pb.ReaderLoansReq{Token: session.Token, Limit: 20})
	if err != nil || loans.TotalCount != 1 || len(loans.Borrowings) != 1 || loans.Borrowings[0].User.Id != id || loans.Borrowings[0].Notes != "" {
		t.Fatalf("loan isolation: %v %v", loans, err)
	}
	users, err := NewUserRepo(db).GetAllUsers(ctx, &pb.UsersGetAllReq{Search: "Borrower One", Limit: 20})
	if err != nil || users.Users[0].AccountStatus != "active" {
		t.Fatalf("staff status: %v %v", users, err)
	}
	if _, err = NewUserRepo(db).UpdateUser(ctx, &pb.UserUpdateReq{Id: id, Body: &pb.UserUpdateBody{FullName: "Updated by librarian", Role: borrowerType, Email: "new@example.test"}}); err != nil {
		t.Fatal(err)
	}
	if _, err = r.GetSession(ctx, &pb.ReaderTokenReq{Token: session.Token}); status.Code(err) != codes.Unauthenticated {
		t.Fatalf("email change left active session: %v", err)
	}
	if _, err = r.CheckEmail(ctx, &pb.ReaderEmailReq{Email: invite.Email}); status.Code(err) != codes.NotFound {
		t.Fatalf("old email: %v", err)
	}
	state, err = r.CheckEmail(ctx, &pb.ReaderEmailReq{Email: "new@example.test"})
	if err != nil || state.PasswordSet {
		t.Fatalf("new email should need verification: %v %v", state, err)
	}
	if _, err = db.Exec(`INSERT INTO users(full_name,role,email) VALUES ('Duplicate','student',' NEW@example.test ')`); err == nil {
		t.Fatal("duplicate email accepted")
	}
}
func TestReaderExpiredAndRevokedAccess(t *testing.T) {
	db := testDatabase(t, nil)
	r := NewReaderRepo(db)
	ctx := context.Background()
	id := insertID(t, db, `INSERT INTO users(full_name,role,email) VALUES ('Reader','student','expire@example.test') RETURNING id`)
	invite, err := r.Invite(ctx, &pb.ReaderEmailReq{Email: "expire@example.test"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`UPDATE reader_setup_tokens SET expires_at=now()-interval '1 second',created_at=now()-interval '2 minutes'`); err != nil {
		t.Fatal(err)
	}
	if _, err = r.SetPassword(ctx, &pb.ReaderPasswordReq{Token: invite.Token, Password: "A long test password"}); status.Code(err) != codes.Unauthenticated {
		t.Fatalf("expired setup: %v", err)
	}
	invite, err = r.Invite(ctx, &pb.ReaderEmailReq{Email: "expire@example.test"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.SetPassword(ctx, &pb.ReaderPasswordReq{Token: invite.Token, Password: "A long test password"}); err != nil {
		t.Fatal(err)
	}
	session, err := r.Login(ctx, &pb.ReaderLoginReq{Email: invite.Email, Password: "A long test password"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.Logout(ctx, &pb.ReaderTokenReq{Token: session.Token}); err != nil {
		t.Fatal(err)
	}
	if _, err = r.GetSession(ctx, &pb.ReaderTokenReq{Token: session.Token}); status.Code(err) != codes.Unauthenticated {
		t.Fatalf("logout: %v", err)
	}
	session, err = r.Login(ctx, &pb.ReaderLoginReq{Email: invite.Email, Password: "A long test password"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`UPDATE reader_sessions SET expires_at=now()-interval '1 second' WHERE user_id=$1`, id); err != nil {
		t.Fatal(err)
	}
	if _, err = r.GetSession(ctx, &pb.ReaderTokenReq{Token: session.Token}); status.Code(err) != codes.Unauthenticated {
		t.Fatalf("expired session: %v", err)
	}
}

func TestReaderLoginThrottle(t *testing.T) {
	db := testDatabase(t, nil)
	r := NewReaderRepo(db)
	ctx := context.Background()
	id := insertID(t, db, `INSERT INTO users(full_name,role,email) VALUES ('Reader','student','throttle@example.test') RETURNING id`)
	invite, err := r.Invite(ctx, &pb.ReaderEmailReq{Email: "throttle@example.test"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.SetPassword(ctx, &pb.ReaderPasswordReq{Token: invite.Token, Password: "A long test password"}); err != nil {
		t.Fatal(err)
	}
	for range 5 {
		if _, err = r.Login(ctx, &pb.ReaderLoginReq{Email: invite.Email, Password: "wrong"}); status.Code(err) != codes.Unauthenticated {
			t.Fatalf("wrong login: %v", err)
		}
	}
	if _, err = r.Login(ctx, &pb.ReaderLoginReq{Email: invite.Email, Password: "A long test password"}); status.Code(err) != codes.ResourceExhausted {
		t.Fatalf("account throttle missing: %v", err)
	}
	if _, err = db.Exec(`UPDATE reader_accounts SET locked_until=now()-interval '1 second' WHERE user_id=$1`, id); err != nil {
		t.Fatal(err)
	}
	if _, err = r.Login(ctx, &pb.ReaderLoginReq{Email: invite.Email, Password: "A long test password"}); err != nil {
		t.Fatalf("login after cooldown: %v", err)
	}
}
