// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"testing"
	"time"
)

func TestCachedStateFreshHonorsTtl(t *testing.T) {
	s := &Session{
		lastState: &SessionStateInfo{
			SessionID:   "sess-1",
			MessageCount: 7,
		},
	}
	s.lastStateAt = time.Now()
	if _, ok := s.CachedStateFresh(0); ok {
		t.Fatal("ttl=0 must never hit the cache")
	}
	if info, ok := s.CachedStateFresh(2 * time.Second); !ok {
		t.Fatal("fresh snapshot expected within ttl")
	} else if info.SessionID != "sess-1" || info.MessageCount != 7 {
		t.Fatalf("wrong snapshot: %#v", info)
	}
	s.lastStateAt = time.Now().Add(-5 * time.Second)
	if _, ok := s.CachedStateFresh(2 * time.Second); ok {
		t.Fatal("stale snapshot must not be returned")
	}
}

func TestCachedStateFreshRequiresSnapshot(t *testing.T) {
	s := &Session{}
	s.lastStateAt = time.Now()
	if _, ok := s.CachedStateFresh(time.Minute); ok {
		t.Fatal("no snapshot: cache must miss")
	}
}

func TestCachedStateFreshDeepCopiesModel(t *testing.T) {
	model := ModelInfo{Provider: "pi", ID: "m"}
	s := &Session{
		lastState: &SessionStateInfo{Model: &model},
	}
	s.lastStateAt = time.Now()
	info, ok := s.CachedStateFresh(time.Minute)
	if !ok {
		t.Fatal("expected cache hit")
	}
	info.Model.ID = "mutated"
	if s.lastState.Model.ID != "m" {
		t.Fatal("CachedStateFresh leaked the cached model pointer")
	}
}
