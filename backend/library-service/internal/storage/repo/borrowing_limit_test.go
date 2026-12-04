package repo

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "library/internal/pkg/genproto"
)

func TestOneOutstandingBookPerBorrower(t *testing.T) {
	for _, role := range []string{"student", "teacher"} {
		t.Run(role, func(t *testing.T) {
			db := testDatabase(t, nil)
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			user := insertID(t, db, "INSERT INTO users(full_name,role) VALUES ('Limit reader',$1) RETURNING id", role)
			other := insertID(t, db, "INSERT INTO users(full_name,role) VALUES ('Other reader',$1) RETURNING id", role)
			books, loans := NewBookRepo(db), NewBorrowingRepo(db)
			for _, title := range []string{"First title", "Second title"} {
				if _, err := books.CreateBook(ctx, &pb.BookCreateReq{Title: title, PageCount: 100, TotalCopies: 8}); err != nil {
					t.Fatal(err)
				}
			}
			catalog, err := books.GetAllBooks(ctx, &pb.BooksGetAllReq{Limit: 10})
			if err != nil {
				t.Fatal(err)
			}
			type attempt struct {
				req *pb.BorrowingCreateReq
				err error
			}
			results := make(chan attempt, 12)
			var workers sync.WaitGroup
			for i := range 12 {
				workers.Add(1)
				go func() {
					defer workers.Done()
					req := &pb.BorrowingCreateReq{BookId: catalog.Books[i%2].Id, UserId: user, FromDate: "2026-01-01", DueDate: "2026-01-15", RequestId: fmt.Sprintf("00000000-0000-4000-8000-%012d", i+1)}
					_, err := loans.Create(ctx, req)
					results <- attempt{req, err}
				}()
			}
			workers.Wait()
			close(results)
			var winner *pb.BorrowingCreateReq
			for result := range results {
				if result.err == nil {
					if winner != nil {
						t.Fatal("concurrent requests issued more than one book")
					}
					winner = result.req
				} else if status.Code(result.err) != codes.AlreadyExists {
					t.Fatal(result.err)
				}
			}
			if winner == nil {
				t.Fatal("no checkout succeeded")
			}
			// A retry of the successful operation must not look like a second loan.
			if _, err = loans.Create(ctx, winner); err != nil {
				t.Fatalf("idempotent retry: %v", err)
			}
			active, err := loans.GetAll(ctx, &pb.BorrowingsGetAllReq{Status: "borrowed", Limit: 10})
			if err != nil || active.TotalCount != 1 {
				t.Fatalf("active loans: %v %v", active, err)
			}
			var available int
			if err = db.QueryRow("SELECT sum(available_copies) FROM books").Scan(&available); err != nil || available != 15 {
				t.Fatalf("rejected requests consumed stock: %d %v", available, err)
			}
			secondBook := catalog.Books[0].Id
			if secondBook == winner.BookId {
				secondBook = catalog.Books[1].Id
			}
			request := &pb.BorrowingCreateReq{BookId: secondBook, UserId: user, FromDate: "2026-01-01", DueDate: "2026-01-15"}
			if _, err = loans.Create(ctx, request); status.Code(err) != codes.AlreadyExists {
				t.Fatalf("different title bypassed limit: %v", err)
			}
			if _, err = loans.SetStatus(ctx, active.Borrowings[0].Id, "lost"); err != nil {
				t.Fatal(err)
			}
			if _, err = loans.Create(ctx, request); status.Code(err) != codes.AlreadyExists {
				t.Fatalf("lost book bypassed limit: %v", err)
			}
			request.UserId = other
			if _, err = loans.Create(ctx, request); err != nil {
				t.Fatalf("different borrower was blocked: %v", err)
			}
			if _, err = loans.SetStatus(ctx, active.Borrowings[0].Id, "returned"); err != nil {
				t.Fatal(err)
			}
			request.UserId = user
			if _, err = loans.Create(ctx, request); err != nil {
				t.Fatalf("return did not release allowance: %v", err)
			}
		})
	}
}
