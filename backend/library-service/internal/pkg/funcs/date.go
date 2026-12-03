package funcs

import "time"

// LibraryToday returns the university's calendar day as a UTC date-only value,
// so it can be compared with SQL DATE and YYYY-MM-DD values without time shifts.
func LibraryToday() time.Time {
	now := time.Now().In(time.FixedZone("Asia/Tashkent", 5*60*60))
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
}
