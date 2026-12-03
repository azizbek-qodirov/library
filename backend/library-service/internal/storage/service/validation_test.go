package service

import (
	"library/internal/pkg/funcs"
	"testing"
	"time"
)

func TestLoanDateValidation(t *testing.T) {
	today := funcs.LibraryToday()
	past := today.AddDate(0, 0, -10).Format(time.DateOnly)
	due := today.AddDate(0, 0, 10).Format(time.DateOnly)
	now := today.Format(time.DateOnly)
	future := today.AddDate(0, 0, 1).Format(time.DateOnly)
	for _, x := range []struct {
		name, from, due, extension, returned string
		valid                                bool
	}{
		{"today checkout", now, due, "", "", true}, {"backfill", past, now, "", now, true}, {"future due allowed", now, due, "", "", true},
		{"future checkout", future, due, "", "", false}, {"future return", past, due, "", future, false}, {"return before checkout", now, due, "", past, false}, {"extension before due", now, due, now, "", false}, {"invalid calendar day", "2026-02-30", due, "", "", false},
	} {
		t.Run(x.name, func(t *testing.T) {
			err := validateLoanDates(x.from, x.due, x.extension, x.returned)
			if (err == nil) != x.valid {
				t.Fatalf("valid=%v err=%v", x.valid, err)
			}
		})
	}
}
func TestBirthDateValidation(t *testing.T) {
	for _, x := range []struct {
		value string
		valid bool
	}{{"", true}, {"1980-01-01", true}, {funcs.LibraryToday().Format(time.DateOnly), true}, {funcs.LibraryToday().AddDate(0, 0, 1).Format(time.DateOnly), false}, {"1980-02-30", false}, {"invalid", false}} {
		if err := validateBirthDate(x.value); (err == nil) != x.valid {
			t.Fatalf("%s: %v", x.value, err)
		}
	}
}
func TestBookCopyLimit(t *testing.T) {
	for _, copies := range []int32{0, 1, 10000} {
		if err := validateBook("Book", "", 100, copies, 2026); err != nil {
			t.Fatal(err)
		}
	}
	for _, copies := range []int32{-1, 10001, 2147483647} {
		if err := validateBook("Book", "", 100, copies, 2026); err == nil {
			t.Fatalf("invalid copy count accepted: %d", copies)
		}
	}
}
