// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package scheduler

import (
	"fmt"
	"strconv"
	"strings"
	"time"
)

// NextCronTime computes the next occurrence strictly after 'after' for a 5-field cron expression.
// Fields: minute hour dayOfMonth month dayOfWeek (standard POSIX cron).
// Supported: * , - / and limited weekday 0-6 / mon-sun.
func NextCronTime(expr string, loc *time.Location, after time.Time) (time.Time, error) {
	fields := strings.Fields(expr)
	if len(fields) != 5 {
		return time.Time{}, fmt.Errorf("cron expression must have 5 fields, got %d", len(fields))
	}
	minutes, err := expandField(fields[0], 0, 59)
	if err != nil {
		return time.Time{}, fmt.Errorf("cron field %q: %w", fields[0], err)
	}
	hours, err := expandField(fields[1], 0, 23)
	if err != nil {
		return time.Time{}, fmt.Errorf("cron field %q: %w", fields[1], err)
	}
	daysOfMonth, err := expandField(fields[2], 1, 31)
	if err != nil {
		return time.Time{}, fmt.Errorf("cron field %q: %w", fields[2], err)
	}
	months, err := expandField(fields[3], 1, 12)
	if err != nil {
		return time.Time{}, fmt.Errorf("cron field %q: %w", fields[3], err)
	}
	daysOfWeek, err := expandField(fields[4], 0, 6)
	if err != nil {
		return time.Time{}, fmt.Errorf("cron field %q: %w", fields[4], err)
	}

	if len(minutes) == 0 || len(hours) == 0 || len(months) == 0 {
		return time.Time{}, fmt.Errorf("cron expression contains empty field")
	}
	// Day-level scan: the next occurrence of a valid expression can be up to
	// ~8 years out (e.g. `0 0 29 2 *` across the 2100 non-leap century edge),
	// far beyond a single 366-day window. Scanning day by day (instead of
	// minute by minute) keeps the worst case ~3k iterations while covering
	// every possible valid occurrence; genuinely impossible dates (Feb 31)
	// still exhaust the window and error out.
	start := after.In(loc).Add(time.Minute)
	start = time.Date(start.Year(), start.Month(), start.Day(), start.Hour(), start.Minute(), 0, 0, loc)
	firstDay := true
	for i := 0; i < 8*366+1; i++ {
		y, m, d := start.Date()
		// Same day-of-month/day-of-week AND semantics as the old minute scan.
		if !setContains(months, int(m)) || !setContains(daysOfMonth, d) || !setContains(daysOfWeek, int(start.Weekday())) {
			start = time.Date(y, m, d+1, 0, 0, 0, 0, loc)
			firstDay = false
			continue
		}
		// On the first day only times at or after `start` count; later days
		// may match from 00:00.
		minOfDay := 0
		if firstDay {
			minOfDay = start.Hour()*60 + start.Minute()
		}
		for _, h := range hours {
			for _, mi := range minutes {
				if h*60+mi < minOfDay {
					continue
				}
				t := time.Date(y, m, d, h, mi, 0, 0, loc)
				// DST guard: a nonexistent local wall time (spring forward)
				// resolves to a different calendar day; skip that combination.
				if ty, tm, td := t.Date(); ty != y || tm != m || td != d {
					continue
				}
				return t, nil
			}
		}
		// Advance one calendar day via time.Date (DST-safe, no 24h drift).
		start = time.Date(y, m, d+1, 0, 0, 0, 0, loc)
		firstDay = false
	}
	return time.Time{}, fmt.Errorf("failed to compute next cron time")
}

func expandField(field string, minVal, maxVal int) ([]int, error) {
	// Returns unique, sorted integers within [minVal, maxVal]. Invalid tokens
	// and out-of-range literals are errors — a typo like `60` in the minute
	// field must be rejected, not silently coerced into "every minute".
	if field == "*" {
		return rangeSlice(minVal, maxVal), nil
	}
	outMap := map[int]struct{}{}
	for _, part := range strings.Split(field, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if strings.Contains(part, "/") {
			stepParts := strings.SplitN(part, "/", 2)
			start := minVal
			if stepParts[0] != "*" {
				st, err := parseFieldToken(stepParts[0])
				if err != nil {
					return nil, err
				}
				if st < minVal || st > maxVal {
					return nil, fmt.Errorf("cron value %d out of range [%d,%d]", st, minVal, maxVal)
				}
				start = st
			}
			step, err := parseFieldToken(stepParts[1])
			if err != nil {
				return nil, err
			}
			if step <= 0 {
				return nil, fmt.Errorf("cron step %d must be positive", step)
			}
			for v := start; v <= maxVal; v += step {
				outMap[v] = struct{}{}
			}
			continue
		}
		if strings.Contains(part, "-") {
			rng := strings.SplitN(part, "-", 2)
			a, err := parseFieldToken(rng[0])
			if err != nil {
				return nil, err
			}
			b, err := parseFieldToken(rng[1])
			if err != nil {
				return nil, err
			}
			if a < minVal || a > maxVal {
				return nil, fmt.Errorf("cron value %d out of range [%d,%d]", a, minVal, maxVal)
			}
			if b < minVal || b > maxVal {
				return nil, fmt.Errorf("cron value %d out of range [%d,%d]", b, minVal, maxVal)
			}
			if a > b {
				a, b = b, a
			}
			for v := a; v <= b; v++ {
				outMap[v] = struct{}{}
			}
			continue
		}
		v, err := parseFieldToken(part)
		if err != nil {
			return nil, err
		}
		if v < minVal || v > maxVal {
			return nil, fmt.Errorf("cron value %d out of range [%d,%d]", v, minVal, maxVal)
		}
		outMap[v] = struct{}{}
	}
	if len(outMap) == 0 {
		return nil, fmt.Errorf("invalid cron field %q", field)
	}
	out := make([]int, 0, len(outMap))
	for v := range outMap {
		out = append(out, v)
	}
	sortInts(out)
	return out, nil
}

// parseFieldToken parses one cron field token: 0-6 / sun-sat names (case
// insensitive). Garbage tokens are errors — the old parseOrMin silently fell
// back to the field minimum, which turned typos into valid-looking schedules.
func parseFieldToken(s string) (int, error) {
	s = strings.TrimSpace(strings.ToLower(s))
	switch s {
	case "sun", "sunday":
		return 0, nil
	case "mon", "monday":
		return 1, nil
	case "tue", "tuesday":
		return 2, nil
	case "wed", "wednesday":
		return 3, nil
	case "thu", "thursday":
		return 4, nil
	case "fri", "friday":
		return 5, nil
	case "sat", "saturday":
		return 6, nil
	}
	n, err := strconv.Atoi(s)
	if err != nil {
		return 0, fmt.Errorf("invalid cron token %q", s)
	}
	return n, nil
}

func setContains(set []int, v int) bool {
	for _, x := range set {
		if x == v {
			return true
		}
	}
	return false
}

func rangeSlice(a, b int) []int {
	out := make([]int, 0, b-a+1)
	for i := a; i <= b; i++ {
		out = append(out, i)
	}
	return out
}

func sortInts(a []int) {
	for i := 1; i < len(a); i++ {
		for j := i; j > 0 && a[j] < a[j-1]; j-- {
			a[j], a[j-1] = a[j-1], a[j]
		}
	}
}
