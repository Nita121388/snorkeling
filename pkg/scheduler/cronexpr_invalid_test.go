package scheduler

import (
	"testing"
)

// Out-of-range and non-numeric cron field tokens must be rejected, not
// silently coerced: expandField today drops out-of-range literals and falls
// back to the full range when nothing survives, and parseOrMin maps garbage to
// the field minimum. `cron:60 9 * * *` (typo for 0/6 o'clock) is accepted and
// expands to every minute of hour 9 — a silent firehose.
func TestParseScheduleSpecRejectsInvalidCronFields(t *testing.T) {
	bad := []string{
		"cron:60 9 * * *",     // minute out of range -> currently every minute of hour 9
		"cron:0 25 * * *",    // hour out of range -> currently all hours
		"cron:0 9 32 * *",    // day out of range -> currently every day
		"cron:0 9 * 13 *",    // month out of range -> currently every month
		"cron:0 9 * * 7",     // weekday out of range -> currently every weekday
		"cron:x y z * *",     // garbage tokens -> currently 00:00 on day 1
		"cron:0 9 * * mond",  // unknown weekday name -> currently Sunday(0)... -> every weekday? garbage token
	}
	for _, spec := range bad {
		if _, err := ParseScheduleSpec(spec); err == nil {
			t.Fatalf("invalid cron spec %q must be rejected, was silently accepted", spec)
		}
	}
}
