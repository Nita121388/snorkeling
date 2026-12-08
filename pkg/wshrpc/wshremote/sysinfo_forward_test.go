// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// W3-1b: main -> connserver sysinfo subscription-state forwarding.
//
// The sysinfo producer loop runs inside the remote connserver process, but the
// authoritative subscription state lives in the main server's wps.Broker (the
// connserver never wires a broker client, see sysinfoHasSubscribers). Before
// W3-1b the remote was fail-open forever: it collected CPU/Mem and published a
// frame every single second no matter whether any sysinfo block existed.
//
// The contract these tests lock down:
//  1. the main server forwards its sysinfo subscriber state (Event_SysInfoSubscribers)
//     on every subscription change *and* when a new observer subscribes (snapshot);
//  2. the remote gates its collection loop on the last forwarded state;
//  3. zero subscribers => zero collection/publish on the remote; a restored
//     subscription resumes publishing; unsubscribing stops it again;
//  4. fail-open is preserved *only* until the first forwarded state arrives.

package wshremote

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

type recordedBrokerEvent struct {
	routeId string
	event   wps.WaveEvent
}

type recordingBrokerClient struct {
	lock   sync.Mutex
	events []recordedBrokerEvent
	onSend func(routeId string, event wps.WaveEvent)
}

func (c *recordingBrokerClient) SendEvent(routeId string, event wps.WaveEvent) {
	c.lock.Lock()
	c.events = append(c.events, recordedBrokerEvent{routeId: routeId, event: event})
	onSend := c.onSend
	c.lock.Unlock()
	if onSend != nil {
		onSend(routeId, event)
	}
}

func (c *recordingBrokerClient) eventsFor(routeId string) []wps.WaveEvent {
	c.lock.Lock()
	defer c.lock.Unlock()
	var rtn []wps.WaveEvent
	for _, rec := range c.events {
		if rec.routeId == routeId {
			rtn = append(rtn, rec.event)
		}
	}
	return rtn
}

func (c *recordingBrokerClient) drainEventsFor(routeId string) []wps.WaveEvent {
	c.lock.Lock()
	defer c.lock.Unlock()
	var rtn []wps.WaveEvent
	kept := c.events[:0]
	for _, rec := range c.events {
		if rec.routeId == routeId {
			rtn = append(rtn, rec.event)
		} else {
			kept = append(kept, rec)
		}
	}
	c.events = kept
	return rtn
}

func newForwardTestRemote() *sysInfoSubForward {
	fwd := &sysInfoSubForward{
		listener:      wshutil.MakeEventListener(),
		subscribeFn:   func(wps.SubscriptionRequest) error { return nil },
		retryInterval: time.Millisecond,
	}
	fwd.startListening()
	return fwd
}

func deliverForwardedState(fwd *sysInfoSubForward, hasSubs bool) {
	fwd.listener.RecvEvent(&wps.WaveEvent{Event: wps.Event_SysInfoSubscribers, Data: hasSubs})
}

// TestSysInfoSubForwardGateFailOpenThenTracksState: unknown state must fail
// open (publish), and every forwarded state event must take over.
func TestSysInfoSubForwardGateFailOpenThenTracksState(t *testing.T) {
	fwd := newForwardTestRemote()
	if !fwd.hasSubscribers() {
		t.Fatal("expected fail-open (publish) before the main server forwards any state")
	}
	deliverForwardedState(fwd, false)
	if fwd.hasSubscribers() {
		t.Fatal("expected no-subscribers after the main server forwarded false")
	}
	deliverForwardedState(fwd, true)
	if !fwd.hasSubscribers() {
		t.Fatal("expected publish again after the main server forwarded true")
	}
}

// TestSysInfoSubForwardIgnoresMalformedPayload: a non-bool payload must not
// flip the gate (forward compat: older/newer main servers).
func TestSysInfoSubForwardIgnoresMalformedPayload(t *testing.T) {
	fwd := newForwardTestRemote()
	deliverForwardedState(fwd, false)
	fwd.listener.RecvEvent(&wps.WaveEvent{Event: wps.Event_SysInfoSubscribers, Data: "bogus"})
	if fwd.hasSubscribers() {
		t.Fatal("expected the last valid forwarded state (false) to be kept")
	}
}

// TestSysInfoSubForwardGateStopsRemoteCollection is the core W3-1b assertion:
// after the main forwards "no subscribers", the remote loop must not collect
// and must not publish (counting stubs), and a restored subscription must
// resume both.
func TestSysInfoSubForwardGateStopsRemoteCollection(t *testing.T) {
	fwd := newForwardTestRemote()
	deliverForwardedState(fwd, false)

	rec := &sysInfoTestRecorder{}
	// Same shape as makeSysInfoPublisher's remote wiring: the gate is the
	// forwarded-state predicate, the collector/publisher are counting stubs.
	pub := rec.makePublisher("remoteconn", fwd.hasSubscribers)

	for i := 0; i < 20; i++ {
		pub.tick()
	}
	if rec.collectCalls != 0 {
		t.Fatalf("W3-1b: remote collected %d times with 0 subscribers, want 0", rec.collectCalls)
	}
	if rec.publishCalls != 0 {
		t.Fatalf("W3-1b: remote published %d frames with 0 subscribers, want 0", rec.publishCalls)
	}

	deliverForwardedState(fwd, true)
	for i := 0; i < 3; i++ {
		pub.tick()
	}
	if rec.collectCalls != 3 || rec.publishCalls != 3 {
		t.Fatalf("expected collection/publish to resume (3 collects, 3 publishes), got %d/%d", rec.collectCalls, rec.publishCalls)
	}

	deliverForwardedState(fwd, false)
	pub.tick()
	if rec.collectCalls != 3 || rec.publishCalls != 3 {
		t.Fatalf("expected collection to stop again after unsubscribe (still 3/3), got %d/%d", rec.collectCalls, rec.publishCalls)
	}
}

// TestSysInfoSubForwardSubscribeOnce: the remote forwards exactly one
// subscription (all scopes) for the state channel.
func TestSysInfoSubForwardSubscribeOnce(t *testing.T) {
	var calls []wps.SubscriptionRequest
	fwd := newForwardTestRemote()
	fwd.subscribeFn = func(req wps.SubscriptionRequest) error {
		calls = append(calls, req)
		return nil
	}
	fwd.subscribeLoop()
	if len(calls) != 1 {
		t.Fatalf("expected exactly 1 subscription request, got %d: %+v", len(calls), calls)
	}
	if calls[0].Event != wps.Event_SysInfoSubscribers {
		t.Fatalf("expected event %q, got %q", wps.Event_SysInfoSubscribers, calls[0].Event)
	}
	if !calls[0].AllScopes {
		t.Fatalf("expected AllScopes subscription (state is event-level), got %+v", calls[0])
	}
}

// TestSysInfoSubForwardSubscribeRetries: connserver startup can race the main
// server route; the forwarder must keep retrying instead of silently losing
// the state channel.
func TestSysInfoSubForwardSubscribeRetries(t *testing.T) {
	fwd := newForwardTestRemote()
	attempts := 0
	fwd.subscribeFn = func(wps.SubscriptionRequest) error {
		attempts++
		if attempts < 3 {
			return errors.New("no route yet")
		}
		return nil
	}
	fwd.subscribeLoop()
	if attempts != 3 {
		t.Fatalf("expected 3 attempts (2 failures + 1 success), got %d", attempts)
	}
}

// TestSysInfoSubscriberStateForwardingMainSide locks the main-server half:
// every subscription change publishes the current state, and a newly attached
// observer gets an immediate snapshot even when subscriptions already exist.
func TestSysInfoSubscriberStateForwardingMainSide(t *testing.T) {
	origClient := wps.Broker.GetClient()
	t.Cleanup(func() {
		wps.Broker.Unsubscribe("w31b-remote-main", wps.Event_SysInfoSubscribers)
		wps.Broker.Unsubscribe("w31b-renderer-main", wps.Event_SysInfo)
		wps.Broker.SetClient(origClient)
	})

	brokerClient := &recordingBrokerClient{}
	wps.Broker.SetClient(brokerClient)
	installSysInfoSubForwarding()

	// A remote connserver subscribes to the state channel: immediate snapshot.
	wps.Broker.Subscribe("w31b-remote-main", wps.SubscriptionRequest{Event: wps.Event_SysInfoSubscribers, AllScopes: true})
	assertForwardEvents(t, brokerClient.drainEventsFor("w31b-remote-main"), []bool{false})

	// A renderer subscribes to sysinfo: forward true.
	wps.Broker.Subscribe("w31b-renderer-main", wps.SubscriptionRequest{Event: wps.Event_SysInfo, Scopes: []string{"remoteconn"}})
	assertForwardEvents(t, brokerClient.drainEventsFor("w31b-remote-main"), []bool{true})

	// A second observer attaches while the event is already non-empty: it must
	// still receive a snapshot (otherwise it stays fail-open forever).
	wps.Broker.Subscribe("w31b-remote-main2", wps.SubscriptionRequest{Event: wps.Event_SysInfoSubscribers, AllScopes: true})
	t.Cleanup(func() {
		wps.Broker.Unsubscribe("w31b-remote-main2", wps.Event_SysInfoSubscribers)
	})
	assertForwardEvents(t, brokerClient.drainEventsFor("w31b-remote-main2"), []bool{true})

	// Last renderer unsubscribes: forward false.
	wps.Broker.Unsubscribe("w31b-renderer-main", wps.Event_SysInfo)
	assertForwardEvents(t, brokerClient.drainEventsFor("w31b-remote-main"), []bool{false})
}

// TestSysInfoSubForwardEndToEnd wires main and remote halves together over the
// same broker (the recording client acts as the wire): subscribe -> snapshot,
// sysinfo subscribe -> resume, sysinfo unsubscribe -> stop.
func TestSysInfoSubForwardEndToEnd(t *testing.T) {
	const remoteRoute = "w31b-remote-e2e"
	const rendererRoute = "w31b-renderer-e2e"

	origClient := wps.Broker.GetClient()
	t.Cleanup(func() {
		wps.Broker.Unsubscribe(remoteRoute, wps.Event_SysInfoSubscribers)
		wps.Broker.Unsubscribe(rendererRoute, wps.Event_SysInfo)
		wps.Broker.SetClient(origClient)
	})

	fwd := newForwardTestRemote()
	brokerClient := &recordingBrokerClient{}
	brokerClient.onSend = func(routeId string, event wps.WaveEvent) {
		if routeId != remoteRoute {
			return
		}
		fwd.listener.RecvEvent(&event)
	}
	wps.Broker.SetClient(brokerClient)
	installSysInfoSubForwarding()

	// remote connects + subscribes to the state channel
	wps.Broker.Subscribe(remoteRoute, wps.SubscriptionRequest{Event: wps.Event_SysInfoSubscribers, AllScopes: true})
	if fwd.hasSubscribers() {
		t.Fatal("expected the initial snapshot (no sysinfo subscribers) to gate the remote off")
	}

	rec := &sysInfoTestRecorder{}
	pub := rec.makePublisher("conn-e2e", fwd.hasSubscribers)
	for i := 0; i < 10; i++ {
		pub.tick()
	}
	if rec.collectCalls != 0 {
		t.Fatalf("expected 0 collections while nobody subscribes, got %d", rec.collectCalls)
	}

	// a renderer opens a sysinfo block => remote resumes within one tick
	wps.Broker.Subscribe(rendererRoute, wps.SubscriptionRequest{Event: wps.Event_SysInfo, Scopes: []string{"conn-e2e"}})
	if !fwd.hasSubscribers() {
		t.Fatal("expected the forwarded subscription to re-enable the remote loop")
	}
	pub.tick()
	if rec.collectCalls != 1 {
		t.Fatalf("expected collection to resume, got %d", rec.collectCalls)
	}

	// renderer closes => remote stops again
	wps.Broker.Unsubscribe(rendererRoute, wps.Event_SysInfo)
	if fwd.hasSubscribers() {
		t.Fatal("expected the forwarded unsubscribe to gate the remote off again")
	}
	pub.tick()
	if rec.collectCalls != 1 {
		t.Fatalf("expected no collection after unsubscribe, got %d", rec.collectCalls)
	}
}

func assertForwardEvents(t *testing.T, events []wps.WaveEvent, want []bool) {
	t.Helper()
	if len(events) != len(want) {
		t.Fatalf("expected %d forwarded state events %v, got %d: %+v", len(want), want, len(events), events)
	}
	for idx, ev := range events {
		if ev.Event != wps.Event_SysInfoSubscribers {
			t.Fatalf("event %d: expected %q, got %q", idx, wps.Event_SysInfoSubscribers, ev.Event)
		}
		got, ok := ev.Data.(bool)
		if !ok {
			t.Fatalf("event %d: expected bool payload, got %T", idx, ev.Data)
		}
		if got != want[idx] {
			t.Fatalf("event %d: expected Data=%v, got %v", idx, want[idx], got)
		}
	}
}
