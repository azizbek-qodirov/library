package repo

import (
	"context"
	"database/sql"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "library/internal/pkg/genproto"
	"testing"
	"time"
)

func TestReaderUpgradePreservesLegacyBorrowersAndLending(t *testing.T) {
	ctx := context.Background()
	var student, teacher, duplicate, book, studentLoan, teacherLoan, barcode, before string
	const snapshot = `SELECT jsonb_build_object(
 'users',(SELECT jsonb_agg(to_jsonb(u) ORDER BY u.id) FROM users u),
 'loans',(SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) FROM borrowings l),
 'copies',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM book_copies c),
 'books',(SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) FROM books b))::text`
	db := testDatabaseBefore(t, "000010_reader_accounts.up.sql", func(db *sql.DB) {
		student = insertID(t, db, `INSERT INTO users(full_name,role) VALUES ('Legacy student','student') RETURNING id`)
		teacher = insertID(t, db, `INSERT INTO users(full_name,role,email) VALUES ('Legacy teacher','teacher','legacy@example.test') RETURNING id`)
		duplicate = insertID(t, db, `INSERT INTO users(full_name,role,email) VALUES ('Legacy duplicate','student','LEGACY@example.test') RETURNING id`)
		books := NewBookRepo(db)
		if _, err := books.CreateBook(ctx, &pb.BookCreateReq{Title: "Legacy lending book", TotalCopies: 2, PageCount: 100}); err != nil {
			t.Fatal(err)
		}
		list, err := books.GetAllBooks(ctx, &pb.BooksGetAllReq{Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		book = list.Books[0].Id
		loans := NewBorrowingRepo(db)
		for _, id := range []string{student, teacher} {
			if _, err = loans.Create(ctx, &pb.BorrowingCreateReq{BookId: book, UserId: id, FromDate: "2026-12-01", DueDate: "2026-12-10"}); err != nil {
				t.Fatal(err)
			}
		}
		if err = db.QueryRow(`SELECT l.id,c.barcode FROM borrowings l JOIN book_copies c ON c.id=l.copy_id WHERE l.user_id=$1`, student).Scan(&studentLoan, &barcode); err != nil {
			t.Fatal(err)
		}
		if err = db.QueryRow(`SELECT id FROM borrowings WHERE user_id=$1`, teacher).Scan(&teacherLoan); err != nil {
			t.Fatal(err)
		}
		if err = db.QueryRow(snapshot).Scan(&before); err != nil {
			t.Fatal(err)
		}
	})
	var after string
	if err := db.QueryRow(snapshot).Scan(&after); err != nil {
		t.Fatal(err)
	}
	if after != before {
		t.Fatal("account migration modified existing borrowers, loans, stock or barcodes")
	}
	users := NewUserRepo(db)
	for _, entry := range []struct{ id, role, account string }{{student, "student", "no_email"}, {teacher, "teacher", "pending"}, {duplicate, "student", "pending"}} {
		user, err := users.GetUser(ctx, &pb.ByID{Id: entry.id})
		if err != nil || user.Role != entry.role || user.AccountStatus != entry.account {
			t.Fatalf("legacy borrower changed: %v %v", user, err)
		}
	}
	// Preserve ambiguous historical emails; do not activate the wrong person's account.
	if _, err := NewReaderRepo(db).CheckEmail(ctx, &pb.ReaderEmailReq{Email: "legacy@example.test"}); status.Code(err) != codes.FailedPrecondition {
		t.Fatalf("ambiguous legacy email: %v", err)
	}
	// Librarians can still edit incomplete historical records and duplicate-email records.
	if _, err := users.UpdateUser(ctx, &pb.UserUpdateReq{Id: student, Body: &pb.UserUpdateBody{FullName: "Updated legacy student", Role: "student"}}); err != nil {
		t.Fatalf("incomplete legacy record cannot be edited: %v", err)
	}
	if _, err := users.UpdateUser(ctx, &pb.UserUpdateReq{Id: teacher, Body: &pb.UserUpdateBody{FullName: "Updated legacy teacher", Role: "teacher", Email: "legacy@example.test"}}); err != nil {
		t.Fatalf("unchanged legacy email blocked edit: %v", err)
	}
	books := NewBookRepo(db)
	loans := NewBorrowingRepo(db)
	copy, err := books.GetCopyByBarcode(ctx, barcode)
	if err != nil || copy.Copy.Status != "borrowed" {
		t.Fatalf("old barcode lookup: %v %v", copy, err)
	}
	if _, err = loans.Renew(ctx, studentLoan, time.Date(2026, 12, 22, 0, 0, 0, 0, time.UTC)); err != nil {
		t.Fatalf("old loan renewal: %v", err)
	}
	if _, err = loans.SetStatus(ctx, studentLoan, "returned"); err != nil {
		t.Fatal(err)
	}
	if _, err = loans.SetStatus(ctx, teacherLoan, "lost"); err != nil {
		t.Fatal(err)
	}
	stock, err := books.GetBook(ctx, &pb.ByID{Id: book})
	if err != nil || stock.AvailableCopies != 1 {
		t.Fatalf("return/lost inventory: %v %v", stock, err)
	}
	if _, err = loans.SetStatus(ctx, teacherLoan, "returned"); err != nil {
		t.Fatal(err)
	}
	copy, err = books.GetCopyByBarcode(ctx, barcode)
	if err != nil || copy.Copy.Status != "available" {
		t.Fatalf("returned barcode: %v %v", copy, err)
	}
	// Both borrower types can check out books without a password or account activation.
	for _, id := range []string{student, teacher} {
		if _, err = loans.Create(ctx, &pb.BorrowingCreateReq{BookId: book, UserId: id, FromDate: "2026-12-03", DueDate: "2026-12-24"}); err != nil {
			t.Fatalf("legacy %s checkout: %v", id, err)
		}
	}
	stock, err = books.GetBook(ctx, &pb.ByID{Id: book})
	if err != nil || stock.AvailableCopies != 0 {
		t.Fatalf("checkout inventory: %v %v", stock, err)
	}
	var accounts int
	if err = db.QueryRow(`SELECT count(*) FROM reader_accounts`).Scan(&accounts); err != nil || accounts != 0 {
		t.Fatalf("lending unexpectedly requires an account: %d %v", accounts, err)
	}
}
