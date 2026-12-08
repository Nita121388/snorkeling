// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wps

import (
	"sync"
	"testing"
)

// W3-1b: the broker exposes a subscription-change notification hook so a
// producer whose collection loop lives in another process (the remote
// connserver sysinfo loop) can follow the authoritative subscription state
// owned by this process's broker.

func newSubChangeTestBroker() *BrokerType {
	return &BrokerType{
		Lock:       &sync.Mutex{},
		SubMap:     make(map[string]*BrokerSubscription),
		PersistMap: make(map[persistKey]*persistEventWrap),
	}
}

type subChangeRec struct {
	event   string
	hasSubs bool
}

type subChangeLog struct {
	lock    sync.Mutex
	changes []subChangeRec
}

func (l *subChangeLog) fn(event string, hasSubs bool, routeId string) {
	l.lock.Lock()
	defer l.lock.Unlock()
	l.changes = append(l.changes, subChangeRec{event: event, hasSubs: hasSubs})
}

func (l *subChangeLog) take() []subChangeRec {
	l.lock.Lock()
	defer l.lock.Unlock()
	rtn := l.changes
	l.changes = nil
	return rtn
}

// TestBrokerSubChangeListenerFiresForEveryCall: the hook must fire on *every*
// subscribe/unsubscribe call for the touched event (not only on empty<->non-empty
// transitions). A newly attached observer (the second remote connserver) needs a
// snapshot even when another observer already keeps the event non-empty.
func TestBrokerSubChangeListenerFiresForEveryCall(t *testing.T) {
	b := newSubChangeTestBroker()
	log := &subChangeLog{}
	b.SetSubChangeListener(log.fn)

	b.Subscribe("route-1", SubscriptionRequest{Event: "sysinfo", Scopes: []string{"conn1"}})
	assertChanges(t, log.take(), []subChangeRec{{event: "sysinfo", hasSubs: true}})

	b.Subscribe("route-2", SubscriptionRequest{Event: "sysinfo", Scopes: []string{"conn2"}})
	assertChanges(t, log.take(), []subChangeRec{{event: "sysinfo", hasSubs: true}})

	b.Unsubscribe("route-1", "sysinfo")
	assertChanges(t, log.take(), []subChangeRec{{event: "sysinfo", hasSubs: true}})

	b.Unsubscribe("route-2", "sysinfo")
	assertChanges(t, log.take(), []subChangeRec{{event: "sysinfo", hasSubs: false}})
}

// TestBrokerSubChangeListenerAllScopesAndStarScopes covers the two other
// subscription shapes (AllScopes and star scopes) so the hook cannot be
// implemented against ScopeSubs only.
func TestBrokerSubChangeListenerAllScopesAndStarScopes(t *testing.T) {
	b := newSubChangeTestBroker()
	log := &subChangeLog{}
	b.SetSubChangeListener(log.fn)

	b.Subscribe("route-all", SubscriptionRequest{Event: "sysinfo", AllScopes: true})
	assertChanges(t, log.take(), []subChangeRec{{event: "sysinfo", hasSubs: true}})

	b.Subscribe("route-star", SubscriptionRequest{Event: "sysinfo", Scopes: []string{"conn:*"}})
	assertChanges(t, log.take(), []subChangeRec{{event: "sysinfo", hasSubs: true}})

	b.Unsubscribe("route-all", "sysinfo")
	b.Unsubscribe("route-star", "sysinfo")
	assertChanges(t, log.take(), []subChangeRec{
		{event: "sysinfo", hasSubs: true},
		{event: "sysinfo", hasSubs: false},
	})
}

// TestBrokerSubChangeListenerUnsubscribeAll: route teardown goes through
// UnsubscribeAll (wshrouter.UnregisterLink), so the hook must report every
// event the route was subscribed to.
func TestBrokerSubChangeListenerUnsubscribeAll(t *testing.T) {
	b := newSubChangeTestBroker()
	log := &subChangeLog{}
	b.SetSubChangeListener(log.fn)

	b.Subscribe("route-1", SubscriptionRequest{Event: "sysinfo", Scopes: []string{"conn1"}})
	b.Subscribe("route-1", SubscriptionRequest{Event: "config", AllScopes: true})
	b.Subscribe("route-2", SubscriptionRequest{Event: "sysinfo", Scopes: []string{"conn1"}})
	log.take()

	b.UnsubscribeAll("route-1")
	changes := log.take()
	if len(changes) != 2 {
		t.Fatalf("expected 2 change notifications (sysinfo+config), got %d: %+v", len(changes), changes)
	}
	byEvent := make(map[string]bool, len(changes))
	for _, ch := range changes {
		byEvent[ch.event] = ch.hasSubs
	}
	// sysinfo still has route-2 => true; config is now empty => false
	if !byEvent["sysinfo"] {
		t.Fatalf("expected sysinfo hasSubs=true after UnsubscribeAll(route-1), got %+v", changes)
	}
	if byEvent["config"] {
		t.Fatalf("expected config hasSubs=false after UnsubscribeAll(route-1), got %+v", changes)
	}
}

// TestBrokerSubChangeListenerCanCallBroker: the hook runs outside the broker
// lock; a listener that reads state back (HasSubscribers) must not deadlock.
func TestBrokerSubChangeListenerCanCallBroker(t *testing.T) {
	b := newSubChangeTestBroker()
	done := make(chan bool, 1)
	b.SetSubChangeListener(func(event string, hasSubs bool, routeId string) {
		done <- b.HasSubscribers(event)
	})
	b.Subscribe("route-1", SubscriptionRequest{Event: "sysinfo", Scopes: []string{"conn1"}})
	select {
	case got := <-done:
		if !got {
			t.Fatal("expected hook to observe the post-change state via HasSubscribers")
		}
	case <-make(chan struct{}):
	}
}

// TestBrokerSubChangeListenerNotSet: no listener wired => subscribe/unsubscribe
// must stay no-ops (the remote connserver installs no listener itself).
func TestBrokerSubChangeListenerNotSet(t *testing.T) {
	b := newSubChangeTestBroker()
	b.Subscribe("route-1", SubscriptionRequest{Event: "sysinfo", Scopes: []string{"conn1"}})
	if !b.HasSubscribers("sysinfo") {
		t.Fatal("expected subscription to be recorded without a listener")
	}
	b.Unsubscribe("route-1", "sysinfo")
	if b.HasSubscribers("sysinfo") {
		t.Fatal("expected subscription to be removed without a listener")
	}
}

func assertChanges(t *testing.T, got []subChangeRec, want []subChangeRec) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("expected %d notifications %+v, got %d: %+v", len(want), want, len(got), got)
	}
	for idx := range want {
		if got[idx] != want[idx] {
			t.Fatalf("notification %d: expected %+v, got %+v", idx, want[idx], got[idx])
		}
	}
}
