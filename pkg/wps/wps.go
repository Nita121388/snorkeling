// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// wave pubsub system
package wps

import (
	"fmt"
	"log"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/pslog"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// this broker interface is mostly generic
// strong typing and event types can be defined elsewhere

const MaxPersist = 4096

type Client interface {
	SendEvent(routeId string, event WaveEvent)
}

type BrokerSubscription struct {
	AllSubs   []string            // routeids subscribed to "all" events
	ScopeSubs map[string][]string // routeids subscribed to specific scopes
	StarSubs  map[string][]string // routeids subscribed to star scope (scopes with "*" or "**" in them)
}

type persistKey struct {
	Event string
	Scope string
}

type persistEventWrap struct {
	Events []*WaveEvent
}

// SubChangeListener is notified after a subscribe/unsubscribe call changed the
// broker's subscription bookkeeping for one event. hasSubs is the event-level
// subscriber state *after* the change.
//
// It is invoked outside the broker lock (HasSubscribers / Publish are safe to
// call from inside it) and on every call, not only on empty<->non-empty
// transitions: a producer that follows the state from another process (the
// remote connserver sysinfo loop, W3-1b) needs a snapshot whenever a new
// observer attaches, even when the event already had subscribers.
//
// UnsubscribeAll (route teardown, see wshutil.WshRouter.unregisterLink) reports
// every event the route was actually subscribed to; routeId is "" there because
// the change touches several routes at once.
type SubChangeListener func(event string, hasSubs bool, routeId string)

type BrokerType struct {
	Lock        *sync.Mutex
	Client      Client
	SubMap      map[string]*BrokerSubscription
	PersistMap  map[persistKey]*persistEventWrap
	SubChangeFn SubChangeListener
}

var Broker = &BrokerType{
	Lock:       &sync.Mutex{},
	SubMap:     make(map[string]*BrokerSubscription),
	PersistMap: make(map[persistKey]*persistEventWrap),
}

func scopeHasStarMatch(scope string) bool {
	parts := strings.Split(scope, ":")
	for _, part := range parts {
		if part == "*" || part == "**" {
			return true
		}
	}
	return false
}

func (b *BrokerType) SetClient(client Client) {
	b.Lock.Lock()
	defer b.Lock.Unlock()
	b.Client = client
}

func (b *BrokerType) GetClient() Client {
	b.Lock.Lock()
	defer b.Lock.Unlock()
	return b.Client
}

// SetSubChangeListener installs (or clears, with nil) the subscription-change
// notification hook. See SubChangeListener.
func (b *BrokerType) SetSubChangeListener(fn SubChangeListener) {
	b.Lock.Lock()
	defer b.Lock.Unlock()
	b.SubChangeFn = fn
}

// notifySubChange invokes the installed hook with the post-change state of one
// event. Called with the broker lock released so the hook may call back in.
func (b *BrokerType) notifySubChange(event string, routeId string) {
	b.Lock.Lock()
	fn := b.SubChangeFn
	bs := b.SubMap[event]
	hasSubs := bs != nil && !bs.IsEmpty()
	b.Lock.Unlock()
	if fn != nil {
		fn(event, hasSubs, routeId)
	}
}

// if already subscribed, this will *resubscribe* with the new subscription (remove the old one, and replace with this one)
// HasSubscribers reports whether any route currently subscribes to event.
// Background producers use it to skip work when nobody is listening.
func (b *BrokerType) HasSubscribers(event string) bool {
	b.Lock.Lock()
	defer b.Lock.Unlock()
	bs := b.SubMap[event]
	return bs != nil && !bs.IsEmpty()
}

func (b *BrokerType) Subscribe(subRouteId string, sub SubscriptionRequest) {
	// log.Printf("[wps] sub %s %s\n", subRouteId, sub.Event)
	if sub.Event == "" {
		return
	}
	b.Lock.Lock()
	b.unsubscribe_nolock(subRouteId, sub.Event)
	bs := b.SubMap[sub.Event]
	if bs == nil {
		bs = &BrokerSubscription{
			AllSubs:   []string{},
			ScopeSubs: make(map[string][]string),
			StarSubs:  make(map[string][]string),
		}
		b.SubMap[sub.Event] = bs
	}
	if sub.AllScopes {
		bs.AllSubs = utilfn.AddElemToSliceUniq(bs.AllSubs, subRouteId)
	} else {
		for _, scope := range sub.Scopes {
			starMatch := scopeHasStarMatch(scope)
			if starMatch {
				addStrToScopeMap(bs.StarSubs, scope, subRouteId)
			} else {
				addStrToScopeMap(bs.ScopeSubs, scope, subRouteId)
			}
		}
	}
	b.Lock.Unlock()
	b.notifySubChange(sub.Event, subRouteId)
}

func (bs *BrokerSubscription) IsEmpty() bool {
	return len(bs.AllSubs) == 0 && len(bs.ScopeSubs) == 0 && len(bs.StarSubs) == 0
}

// HasRoute reports whether routeId is subscribed through any scope shape.
func (bs *BrokerSubscription) HasRoute(routeId string) bool {
	if utilfn.ContainsStr(bs.AllSubs, routeId) {
		return true
	}
	for _, subs := range bs.ScopeSubs {
		if utilfn.ContainsStr(subs, routeId) {
			return true
		}
	}
	for _, subs := range bs.StarSubs {
		if utilfn.ContainsStr(subs, routeId) {
			return true
		}
	}
	return false
}

func removeStrFromScopeMap(scopeMap map[string][]string, scope string, routeId string) {
	scopeSubs := scopeMap[scope]
	scopeSubs = utilfn.RemoveElemFromSlice(scopeSubs, routeId)
	if len(scopeSubs) == 0 {
		delete(scopeMap, scope)
	} else {
		scopeMap[scope] = scopeSubs
	}
}

func removeStrFromScopeMapAll(scopeMap map[string][]string, routeId string) {
	for scope, scopeSubs := range scopeMap {
		scopeSubs = utilfn.RemoveElemFromSlice(scopeSubs, routeId)
		if len(scopeSubs) == 0 {
			delete(scopeMap, scope)
		} else {
			scopeMap[scope] = scopeSubs
		}
	}
}

func addStrToScopeMap(scopeMap map[string][]string, scope string, routeId string) {
	scopeSubs := scopeMap[scope]
	scopeSubs = utilfn.AddElemToSliceUniq(scopeSubs, routeId)
	scopeMap[scope] = scopeSubs
}

func (b *BrokerType) Unsubscribe(subRouteId string, eventName string) {
	// log.Printf("[wps] unsub %s %s\n", subRouteId, eventName)
	b.Lock.Lock()
	b.unsubscribe_nolock(subRouteId, eventName)
	b.Lock.Unlock()
	b.notifySubChange(eventName, subRouteId)
}

func (b *BrokerType) unsubscribe_nolock(subRouteId string, eventName string) {
	bs := b.SubMap[eventName]
	if bs == nil {
		return
	}
	bs.AllSubs = utilfn.RemoveElemFromSlice(bs.AllSubs, subRouteId)
	for scope := range bs.ScopeSubs {
		removeStrFromScopeMap(bs.ScopeSubs, scope, subRouteId)
	}
	for scope := range bs.StarSubs {
		removeStrFromScopeMap(bs.StarSubs, scope, subRouteId)
	}
	if bs.IsEmpty() {
		delete(b.SubMap, eventName)
	}
}

func (b *BrokerType) UnsubscribeAll(subRouteId string) {
	b.Lock.Lock()
	changed := make([]string, 0, len(b.SubMap))
	for eventType, bs := range b.SubMap {
		if !bs.HasRoute(subRouteId) {
			continue
		}
		changed = append(changed, eventType)
		bs.AllSubs = utilfn.RemoveElemFromSlice(bs.AllSubs, subRouteId)
		removeStrFromScopeMapAll(bs.StarSubs, subRouteId)
		removeStrFromScopeMapAll(bs.ScopeSubs, subRouteId)
		if bs.IsEmpty() {
			delete(b.SubMap, eventType)
		}
	}
	b.Lock.Unlock()
	for _, eventType := range changed {
		b.notifySubChange(eventType, "")
	}
}

// does not take wildcards, use "" for all
func (b *BrokerType) ReadEventHistory(eventType string, scope string, maxItems int) []*WaveEvent {
	if maxItems <= 0 {
		return nil
	}
	b.Lock.Lock()
	defer b.Lock.Unlock()
	key := persistKey{Event: eventType, Scope: scope}
	pe := b.PersistMap[key]
	if pe == nil || len(pe.Events) == 0 {
		return nil
	}
	if maxItems > len(pe.Events) {
		maxItems = len(pe.Events)
	}
	// return new arr
	rtn := make([]*WaveEvent, maxItems)
	copy(rtn, pe.Events[len(pe.Events)-maxItems:])
	return rtn
}

func (b *BrokerType) persistEvent(event WaveEvent) {
	if event.Persist <= 0 {
		return
	}
	numPersist := event.Persist
	if numPersist > MaxPersist {
		numPersist = MaxPersist
	}
	scopeMap := make(map[string]bool)
	for _, scope := range event.Scopes {
		scopeMap[scope] = true
	}
	scopeMap[""] = true
	b.Lock.Lock()
	defer b.Lock.Unlock()
	for scope := range scopeMap {
		key := persistKey{Event: event.Event, Scope: scope}
		pe := b.PersistMap[key]
		if pe == nil {
			pe = &persistEventWrap{
				Events: make([]*WaveEvent, 0, numPersist),
			}
			b.PersistMap[key] = pe
		}
		pe.Events = append(pe.Events, &event)
		if len(pe.Events) > numPersist {
			pe.Events = pe.Events[len(pe.Events)-numPersist:]
		}
	}
}

func (b *BrokerType) Publish(event WaveEvent) {
	// log.Printf("BrokerType.Publish: %v\n", event)
	if event.Persist > 0 {
		b.persistEvent(event)
	}
	client := b.GetClient()
	var agentTraceId string
	var agentBlockId string
	var agentSessionRef string
	// [ps-publish] trace whether broker publishes reach any subscribed route
	if event.Event == Event_WaveObjUpdate {
		if data, ok := event.Data.(waveobj.WaveObjUpdate); ok {
			var verStr string
			if data.Obj != nil {
				verStr = fmt.Sprintf(" ver=%d", waveobj.GetVersion(data.Obj))
			}
			log.Printf("[ps-publish] event=waveobj:update otype=%s oid=%s%s client=%v scopes=%v",
				data.OType, data.OID, verStr, client != nil, event.Scopes)
			if data.OType == waveobj.OType_Block && data.Obj != nil {
				sessionId := waveobj.GetMeta(data.Obj).GetString("agent:sessionid", "")
				if sessionId != "" {
					agentBlockId = data.OID
					agentSessionRef = pslog.MakeSessionRef(sessionId)
					agentTraceId = pslog.MakeAgentTraceId(data.OID, sessionId)
					pslog.AppendEvent(pslog.Event{Name: "agent.pubsub", Stage: "publish", TraceId: agentTraceId, BlockId: agentBlockId, SessionRef: agentSessionRef, Outcome: "ok"})
				}
			}
		}
	}
	if client == nil {
		log.Printf("[ps-publish] DROP client=nil event=%v", event.Event)
		if agentTraceId != "" {
			pslog.AppendEvent(pslog.Event{Name: "agent.pubsub", Stage: "route", TraceId: agentTraceId, BlockId: agentBlockId, SessionRef: agentSessionRef, Outcome: "error", Reason: "client-missing"})
		}
		return
	}
	routeIds := b.getMatchingRouteIds(event)
	if event.Event == Event_WaveObjUpdate {
		log.Printf("[ps-route] event=waveobj:update routes=%d", len(routeIds))
		if agentTraceId != "" {
			outcome := "ok"
			reason := ""
			if len(routeIds) == 0 {
				outcome = "error"
				reason = "no-routes"
			}
			pslog.AppendEvent(pslog.Event{Name: "agent.pubsub", Stage: "route", TraceId: agentTraceId, BlockId: agentBlockId, SessionRef: agentSessionRef, Outcome: outcome, Reason: reason})
		}
	}
	for _, routeId := range routeIds {
		client.SendEvent(routeId, event)
	}
}

func (b *BrokerType) SendUpdateEvents(updates waveobj.UpdatesRtnType) {
	for _, update := range updates {
		b.Publish(WaveEvent{
			Event:  Event_WaveObjUpdate,
			Scopes: []string{waveobj.MakeORef(update.OType, update.OID).String()},
			Data:   update,
		})
	}
}

func (b *BrokerType) getMatchingRouteIds(event WaveEvent) []string {
	b.Lock.Lock()
	defer b.Lock.Unlock()
	bs := b.SubMap[event.Event]
	if bs == nil {
		return nil
	}
	routeIds := make(map[string]bool)
	for _, routeId := range bs.AllSubs {
		routeIds[routeId] = true
	}
	for _, scope := range event.Scopes {
		for _, routeId := range bs.ScopeSubs[scope] {
			routeIds[routeId] = true
		}
		for starScope := range bs.StarSubs {
			if utilfn.StarMatchString(starScope, scope, ":") {
				for _, routeId := range bs.StarSubs[starScope] {
					routeIds[routeId] = true
				}
			}
		}
	}
	var rtn []string
	for routeId := range routeIds {
		rtn = append(rtn, routeId)
	}
	// log.Printf("getMatchingRouteIds %v %v\n", event, rtn)
	return rtn
}
