package scheduler

import (
	"testing"
	"time"
)

// A Feb-29 cron expression is valid: the next occurrence can be up to ~4
// years away, beyond the 366-day minute-by-minute scan window. Today
// NextCronTime fails on it, and whether ParseScheduleSpec accepts `cron:0 0 29
// 2 *` depends on today's date (only accepted when the next Feb 29 happens to
// be <366 days out).
func TestNextCronTimeHandlesFeb29(t *testing.T) {
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		loc = time.UTC
	}
	// From 2026-03-01 the next Feb 29 is 2028-02-29 (about 731 days out).
	after := time.Date(2026, 3, 1, 0, 0, 0, 0, loc)
	got, err := NextCronTime("0 0 29 2 *", loc, after)
	if err != nil {
		t.Fatalf("Feb-29 cron must resolve across years: %v", err)
	}
	if got.Year() != 2028 || got.Month() != time.February || got.Day() != 29 {
		t.Fatalf("next Feb 29 = %v, want 2028-02-29", got)
	}

	// Validation must accept the expression regardless of today's date.
	if _, err := ParseScheduleSpec("cron:0 0 29 2 *"); err != nil {
		t.Fatalf("ParseScheduleSpec must accept a valid Feb-29 cron: %v", err)
	}

	// Genuinely impossible dates must still fail (31 Feb never exists).
	if _, err := NextCronTime("0 0 31 2 *", loc, after); err == nil {
		t.Fatal("impossible cron (Feb 31) must still return an error")
	}
}
