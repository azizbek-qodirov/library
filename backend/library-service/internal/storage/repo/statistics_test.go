package repo

import (
	"context"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "library/internal/pkg/genproto"
	"math"
	"testing"
	"time"
)

func TestStatisticsAggregates(t *testing.T) {
	db := testDatabase(t, nil)
	ctx := context.Background()
	r := NewStatisticsRepo(db)
	today := time.Date(2026, 12, 9, 0, 0, 0, 0, time.UTC)
	user := func(name, role, group, created string) string {
		return insertID(t, db, "INSERT INTO users(full_name,role,group_name,created_at) VALUES($1,$2,$3,$4::timestamp) RETURNING id", name, role, group, created)
	}
	s1 := user("First", "student", "CS", "2026-12-08")
	s2 := user("Second", "student", "CS", "2026-12-01 20:30:00")
	teacher := user("Teacher", "teacher", "Faculty", "2026-10-01")
	user("Inactive", "student", "CS", "2026-11-01")
	book := func(title string, total, available int, reference bool, created string) string {
		return insertID(t, db, "INSERT INTO books(title,total_copies,available_copies,is_reference_only,created_at) VALUES($1,$2,$3,$4,$5::timestamp) RETURNING id", title, total, available, reference, created)
	}
	a := book("Popular", 5, 3, false, "2026-11-01")
	b := book("Second", 3, 2, false, "2026-11-01")
	book("Quiet", 2, 2, false, "2026-11-01")
	book("New", 1, 1, false, "2026-12-08")
	book("Reference", 2, 2, true, "2026-11-01")
	science := insertID(t, db, "INSERT INTO categories(name) VALUES('Science') RETURNING id")
	literature := insertID(t, db, "INSERT INTO categories(name) VALUES('Literature') RETURNING id")
	for _, pair := range [][2]string{{a, science}, {a, literature}, {b, science}} {
		if _, err := db.Exec("INSERT INTO book_categories(book_id,category_id) VALUES($1,$2)", pair[0], pair[1]); err != nil {
			t.Fatal(err)
		}
	}
	loan := func(book, user, from, due, extension, state, returned string) {
		t.Helper()
		if _, err := db.Exec(`INSERT INTO borrowings(book_id,user_id,from_date,due_date,extension_date,status,returned_at) VALUES($1,$2,$3::date,$4::date,NULLIF($5,'')::date,$6,NULLIF($7,'')::date)`, book, user, from, due, extension, state, returned); err != nil {
			t.Fatal(err)
		}
	}
	loan(a, s1, "2026-11-28", "2026-12-01", "", "returned", "2026-12-01")
	loan(a, s1, "2026-12-02", "2026-12-03", "", "returned", "2026-12-04")
	loan(a, s1, "2026-12-05", "2026-12-06", "2026-12-09", "returned", "2026-12-08")
	loan(a, s2, "2026-12-03", "2026-12-04", "", "borrowed", "")
	loan(b, teacher, "2026-12-04", "2026-12-07", "2026-12-12", "borrowed", "")
	loan(a, teacher, "2026-12-06", "2026-12-07", "", "lost", "")
	loan(b, s1, "2026-11-23", "2026-11-24", "", "returned", "2026-11-24")
	loan(a, s1, "2026-11-20", "2026-11-21", "", "returned", "")
	req := &pb.StatisticsReq{FromDate: "2026-12-01", ToDate: "2026-12-07", Interval: "day"}
	got, err := r.Get(ctx, req, today)
	if err != nil {
		t.Fatal(err)
	}
	s := got.Summary
	if s.Checkouts != 5 || s.Returns != 2 || s.ActiveBorrowers != 3 || s.UniqueTitles != 2 || s.RepeatBorrowers != 2 {
		t.Fatalf("period totals: %+v", s)
	}
	if s.PreviousCheckouts != 1 || s.PreviousReturns != 1 || s.PreviousActiveBorrowers != 1 || got.PreviousFromDate != "2026-11-24" || got.PreviousToDate != "2026-11-30" {
		t.Fatalf("previous period: %+v", got)
	}
	if s.EligibleBorrowers != 4 || s.NewBorrowers != 1 || got.Series[1].NewBorrowers != 1 {
		t.Fatalf("university-day registration counts: %+v", got)
	}
	if s.OnTimeReturns != 1 || s.LateReturns != 1 || math.Abs(s.AverageLoanDays-2.5) > .0001 || s.MedianLoanDays != 2.5 || s.AverageLateDays != 1 {
		t.Fatalf("return metrics: %+v", s)
	}
	if s.BorrowedNow != 2 || s.LostNow != 1 || s.OverdueNow != 1 || s.DueSoon != 1 || s.LongestOverdueDays != 5 || s.UndatedReturns != 1 {
		t.Fatalf("live and quality totals: %+v", s)
	}
	for index, band := range []string{"1-7", "8-30", "31-90", "91+"} {
		if got.OverdueAge[index].Band != band {
			t.Fatalf("unordered overdue bands: %+v", got.OverdueAge)
		}
	}
	if got.Inventory.Titles != 5 || got.Inventory.Copies != 13 || got.Inventory.Available != 10 || got.Inventory.Borrowed != 2 || got.Inventory.Lost != 1 || got.Inventory.ReferenceCopies != 2 || s.QuietTitles != 1 {
		t.Fatalf("inventory: %+v, quiet=%d", got.Inventory, s.QuietTitles)
	}
	if len(got.Series) != 7 || got.Series[0].Checkouts != 0 || got.Series[0].Returns != 1 || got.Series[6].Checkouts != 0 {
		t.Fatalf("zero filling and independent returns: %+v", got.Series)
	}
	var loansTotal, returnsTotal, weekdayTotal, roleTotal int64
	for _, point := range got.Series {
		loansTotal += point.Checkouts
		returnsTotal += point.Returns
	}
	for _, day := range got.Weekdays {
		weekdayTotal += day.Checkouts
	}
	for _, role := range got.Roles {
		roleTotal += role.Checkouts
	}
	if loansTotal != 5 || returnsTotal != 2 || weekdayTotal != 5 || roleTotal != 5 {
		t.Fatal("aggregate panels disagree")
	}
	if len(got.PopularBooks) != 2 || got.PopularBooks[0].Id != a || got.PopularBooks[0].Checkouts != 4 || got.Categories[0].Checkouts != 5 {
		t.Fatalf("category joins multiplied totals: %+v", got)
	}
	if len(got.QuietBooks) != 1 || got.QuietBooks[0].Title != "Quiet" {
		t.Fatalf("quiet title selection: %+v", got.QuietBooks)
	}
	for _, interval := range []string{"week", "month", "quarter", "year"} {
		req.Interval = interval
		report, e := r.Get(ctx, req, today)
		if e != nil {
			t.Fatal(e)
		}
		var count int64
		for _, p := range report.Series {
			count += p.Checkouts
		}
		if count != 5 {
			t.Fatalf("%s buckets: %+v", interval, report.Series)
		}
	}
	req.Interval = "day"
	req.Role = "teacher"
	req.BookId = a
	report, err := r.Get(ctx, req, today)
	if err != nil {
		t.Fatal(err)
	}
	if report.Summary.Checkouts != 1 || report.Summary.LostNow != 1 || report.Summary.Returns != 0 || report.Book.Checkouts != 1 || report.Book.Borrowers != 1 || report.Inventory.Copies != 5 || report.Inventory.Borrowed != 1 || len(report.Roles) != 1 {
		t.Fatalf("book/role filtering and unfiltered inventory: %+v", report)
	}
	req.Role = ""
	report, err = r.Get(ctx, req, today)
	if err != nil {
		t.Fatal(err)
	}
	if report.Book.Checkouts != 6 || report.Book.Borrowers != 3 || report.Book.FirstCheckout != "2026-11-20" || report.Book.LastCheckout != "2026-12-06" {
		t.Fatalf("book lifetime: %+v", report.Book)
	}
	req.BookId = ""
	req.FromDate = "2026-12-09"
	req.ToDate = "2026-12-09"
	report, err = r.Get(ctx, req, today)
	if err != nil || report.Summary.Checkouts != 0 || report.Summary.Returns != 0 || len(report.Series) != 1 || report.Summary.OverdueNow != 1 {
		t.Fatalf("empty period: %+v %v", report, err)
	}
	req.BookId = "00000000-0000-4000-8000-000000000000"
	if _, err = r.Get(ctx, req, today); status.Code(err) != codes.NotFound {
		t.Fatalf("unknown book: %v", err)
	}
	// Legacy TIMESTAMP columns store the database's local clock. Native installs
	// may use Tashkent while Docker uses UTC; neither should get an extra shift.
	db.SetMaxOpenConns(1)
	if _, err = db.Exec("SET TIME ZONE 'Asia/Tashkent'"); err != nil {
		t.Fatal(err)
	}
	req.BookId = ""
	req.FromDate = "2026-12-01"
	req.ToDate = "2026-12-07"
	report, err = r.Get(ctx, req, today)
	if err != nil || report.Series[0].NewBorrowers != 1 || report.Series[1].NewBorrowers != 0 {
		t.Fatalf("native-database registration date: %+v %v", report, err)
	}
}
