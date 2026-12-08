// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshremote

import (
	"log"
	"strconv"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/mem"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

const BYTES_PER_GB = 1073741824

// sysinfoPersistCount is the number of sysinfo frames kept in broker history
// for late subscribers (EventReadHistoryCommand backfill).
const sysinfoPersistCount = 1024

func getCpuData(values map[string]float64) {
	percentArr, err := cpu.Percent(0, false)
	if err != nil {
		return
	}
	if len(percentArr) > 0 {
		values[wshrpc.TimeSeries_Cpu] = percentArr[0]
	}
	percentArr, err = cpu.Percent(0, true)
	if err != nil {
		return
	}
	for idx, percent := range percentArr {
		values[wshrpc.TimeSeries_Cpu+":"+strconv.Itoa(idx)] = percent
	}
}

func getMemData(values map[string]float64) {
	memData, err := mem.VirtualMemory()
	if err != nil {
		return
	}
	values["mem:total"] = float64(memData.Total) / BYTES_PER_GB
	values["mem:available"] = float64(memData.Available) / BYTES_PER_GB
	values["mem:used"] = float64(memData.Used) / BYTES_PER_GB
	values["mem:free"] = float64(memData.Free) / BYTES_PER_GB
}

// sysInfoPublisher produces one sysinfo frame per tick for connName.
// Every dependency is injectable so the gate/collection/publish behavior can
// be asserted deterministically in tests (fake clock, collector, publish sink).
type sysInfoPublisher struct {
	connName      string
	now           func() time.Time
	collectValues func() map[string]float64
	publishEvent  func(tsMilli int64, values map[string]float64)
	hasSubs       func() bool
}

// tick publishes one frame and reports whether it did. When the subscription
// gate says nobody is listening, CPU/Mem are *not* collected and nothing is
// published; the loop itself keeps running so a late subscriber resumes within
// one second.
func (p *sysInfoPublisher) tick() bool {
	if p.hasSubs != nil && !p.hasSubs() {
		return false
	}
	values := p.collectValues()
	p.publishEvent(p.now().UnixMilli(), values)
	return true
}

// sysinfoHasSubscribers reports whether any route currently listens for
// sysinfo events.
//
// Fail-open contract (hard requirement): when subscription state is not
// observable from this process we MUST publish. That is the remote connserver
// case — RunSysInfoLoop runs on the remote host, but all EventSub/EventUnsub
// bookkeeping happens on the main server's wps.Broker, and a connserver never
// wires a broker client. Treating "no local broker client" as "no subscribers"
// would starve every remote sysinfo block, so the gate only applies when this
// process owns the authoritative broker (the main server wires
// wps.Broker.SetClient(DefaultRouter) in createMainWshClient).
//
// The broker exposes an event-level check (not per-scope), which is the safe
// direction: a subscriber for any sysinfo scope keeps every loop publishing,
// so the gate can only ever over-publish, never under-publish.
func sysinfoHasSubscribers() bool {
	if wps.Broker.GetClient() == nil {
		return true
	}
	return wps.Broker.HasSubscribers(wps.Event_SysInfo)
}

// makeSysInfoPublisher wires the production collector/publisher for one
// connection (local or remote).
func makeSysInfoPublisher(client *wshutil.WshRpc, connName string) *sysInfoPublisher {
	return &sysInfoPublisher{
		connName: connName,
		now:      time.Now,
		collectValues: func() map[string]float64 {
			values := make(map[string]float64)
			getCpuData(values)
			getMemData(values)
			return values
		},
		publishEvent: func(tsMilli int64, values map[string]float64) {
			event := wps.WaveEvent{
				Event:   wps.Event_SysInfo,
				Scopes:  []string{connName},
				Data:    wshrpc.TimeSeriesData{Ts: tsMilli, Values: values},
				Persist: sysinfoPersistCount,
			}
			wshclient.EventPublishCommand(client, event, &wshrpc.RpcOpts{NoResponse: true})
		},
		hasSubs: sysinfoHasSubscribers,
	}
}


// —— W3-1b：主服务器 → 远端 connserver 的 sysinfo 订阅状态转发 ——
//
// sysinfo 采集循环跑在远端 connserver 进程里，但权威订阅状态只存在主服务器
// 的 wps.Broker（connserver 从不接 broker client，见 sysinfoHasSubscribers）。
// 改造前远端只能 fail-open：每秒采集并推送一帧，跟有没有 sysinfo block 无关。
//
// 契约：
//  1. 主服务器在 sysinfo 订阅状态变化时发布 Event_SysInfoSubscribers（bool），
//     并在新的观察者订阅状态通道时立刻补一帧快照；
//  2. 远端把最后收到的状态当作采集门；
//  3. 0 订阅 → 远端 0 采集 / 0 推送；恢复订阅 → 立刻恢复；退订 → 再次停止；
//  4. fail-open 只在「第一帧状态到达之前」保留（兼容旧主服务器）。

type sysInfoSubForward struct {
	lock          sync.Mutex
	known         bool
	hasSubs       bool
	listener      *wshutil.EventListener
	subscribeFn   func(wps.SubscriptionRequest) error
	retryInterval time.Duration
}

func (f *sysInfoSubForward) startListening() {
	f.listener.On(wps.Event_SysInfoSubscribers, func(ev *wps.WaveEvent) {
		hasSubs, ok := ev.Data.(bool)
		if !ok {
			// 向前兼容：非 bool 载荷不改变门（保持上一帧有效状态）
			return
		}
		f.lock.Lock()
		f.known = true
		f.hasSubs = hasSubs
		f.lock.Unlock()
	})
}

// hasSubscribers fails open until the first forwarded state arrives, then
// follows the main server exactly.
func (f *sysInfoSubForward) hasSubscribers() bool {
	f.lock.Lock()
	defer f.lock.Unlock()
	if !f.known {
		return true
	}
	return f.hasSubs
}

// subscribeLoop forwards exactly one all-scopes subscription for the state
// channel, retrying until the main server route is reachable (connserver
// startup can race the main route).
func (f *sysInfoSubForward) subscribeLoop() {
	req := wps.SubscriptionRequest{Event: wps.Event_SysInfoSubscribers, AllScopes: true}
	for {
		if f.subscribeFn(req) == nil {
			return
		}
		interval := f.retryInterval
		if interval <= 0 {
			interval = time.Second
		}
		time.Sleep(interval)
	}
}

// makeSysInfoPublisherWithGate wires the production publisher with an explicit
// subscription gate (local loop: broker check; remote loop: forwarded state).
func makeSysInfoPublisherWithGate(client *wshutil.WshRpc, connName string, hasSubs func() bool) *sysInfoPublisher {
	publisher := makeSysInfoPublisher(client, connName)
	publisher.hasSubs = hasSubs
	return publisher
}

// InstallSysInfoSubForwarding installs the main-server half: forward the
// event-level sysinfo subscriber state to every observer of the state channel.
// Exported for cmd/server startup wiring; the unexported twin exists so the
// package tests can install it without an import cycle.
func InstallSysInfoSubForwarding() {
	installSysInfoSubForwarding()
}

func installSysInfoSubForwarding() {
	wps.Broker.SetSubChangeListener(func(event string, hasSubs bool, routeId string) {
		switch event {
		case wps.Event_SysInfo:
			// 订阅状态变化：向所有状态观察者发布新状态
			publishSysInfoSubscriberState()
		case wps.Event_SysInfoSubscribers:
			// 新观察者附加（甚至事件已有订阅者）也必须收到一帧快照，
			// 否则它会一直停在 fail-open。只发给这一条新路由，避免给老观察者刷重复帧。
			if routeId == "" || !hasSubs {
				return
			}
			client := wps.Broker.GetClient()
			if client == nil {
				return
			}
			client.SendEvent(routeId, wps.WaveEvent{
				Event: wps.Event_SysInfoSubscribers,
				Data:  wps.Broker.HasSubscribers(wps.Event_SysInfo),
			})
		}
	})
}

func publishSysInfoSubscriberState() {
	if !wps.Broker.HasSubscribers(wps.Event_SysInfoSubscribers) {
		return
	}
	wps.Broker.Publish(wps.WaveEvent{
		Event: wps.Event_SysInfoSubscribers,
		Data:  wps.Broker.HasSubscribers(wps.Event_SysInfo),
	})
}

func RunSysInfoLoop(client *wshutil.WshRpc, connName string) {
	defer func() {
		log.Printf("sysinfo loop ended conn:%s\n", connName)
	}()
	// 本地主服务器：broker 就在本进程，直接查权威订阅状态。
	// 远端 connserver：broker client 为空（fail-open 恒真），改由主服务器
	// 转发来的订阅状态做门（W3-1b）。
	gate := sysinfoHasSubscribers
	if wps.Broker.GetClient() == nil {
		fwd := &sysInfoSubForward{
			listener: client.EventListener,
			subscribeFn: func(req wps.SubscriptionRequest) error {
				return wshclient.EventSubCommand(client, req, &wshrpc.RpcOpts{NoResponse: true})
			},
			retryInterval: time.Second,
		}
		fwd.startListening()
		go fwd.subscribeLoop()
		gate = fwd.hasSubscribers
	}
	publisher := makeSysInfoPublisherWithGate(client, connName, gate)
	for {
		publisher.tick()
		time.Sleep(1 * time.Second)
	}
}
