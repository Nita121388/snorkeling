// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentdispatch"
	"github.com/wavetermdev/waveterm/pkg/agentgate"
	"github.com/wavetermdev/waveterm/pkg/agentstatus"
	"github.com/wavetermdev/waveterm/pkg/filestore"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// ---- 测试基建：临时 wstore + filestore，controller/input 走 seam ----

var gateStoreOnce sync.Once

func setupGateStore(t *testing.T) {
	t.Helper()
	gateStoreOnce.Do(func() {
		dir, err := os.MkdirTemp("", "agentsend-gate-test")
		if err != nil {
			t.Fatal(err)
		}
		wavebase.DataHome_VarCache = filepath.Join(dir, "data")
		wavebase.ConfigHome_VarCache = filepath.Join(dir, "config")
		if err := os.MkdirAll(filepath.Join(wavebase.DataHome_VarCache, wavebase.WaveDBDir), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := wstore.InitWStore(); err != nil {
			t.Fatal(err)
		}
		if err := filestore.InitFilestore(); err != nil {
			t.Fatal(err)
		}
	})
}

func shrinkGateTimings(t *testing.T) {
	t.Helper()
	oldProbe, oldScript, oldStall, oldResume, oldVerify := gateProbeQuietMs, gateScriptTriggerQuietMs, gateUnknownStallQuietMs, gateResumePollMs, gateAutoSkipVerifyMs
	oldAsyncQuiet, oldAsyncSubmit, oldAsyncTimeout := asyncQuietWaitMs, asyncSubmitWaitMs, asyncJobTimeout
	gateProbeQuietMs = 100
	gateScriptTriggerQuietMs = 100
	gateUnknownStallQuietMs = 200
	gateResumePollMs = 50
	gateAutoSkipVerifyMs = 100
	asyncQuietWaitMs = 400
	asyncSubmitWaitMs = 1000
	asyncJobTimeout = 6 * time.Second
	t.Cleanup(func() {
		gateProbeQuietMs, gateScriptTriggerQuietMs, gateUnknownStallQuietMs, gateResumePollMs, gateAutoSkipVerifyMs = oldProbe, oldScript, oldStall, oldResume, oldVerify
		asyncQuietWaitMs, asyncSubmitWaitMs, asyncJobTimeout = oldAsyncQuiet, oldAsyncSubmit, oldAsyncTimeout
	})
}

// stubController replaces the controller-ensure and PTY-write seams with a
// recorder so the gate pipeline runs without a live blockcontroller.
type writeRecorder struct {
	mu      sync.Mutex
	writes  map[string][][]byte // blockId -> payloads (workers from other tests may still overlap)
	onWrite func(data []byte)   // called synchronously on every write
}

func (r *writeRecorder) record(blockId string, data []byte) {
	r.mu.Lock()
	if r.writes == nil {
		r.writes = map[string][][]byte{}
	}
	r.writes[blockId] = append(r.writes[blockId], append([]byte(nil), data...))
	r.mu.Unlock()
	if r.onWrite != nil {
		r.onWrite(data)
	}
}

func (r *writeRecorder) count(blockId string) int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.writes[blockId])
}

func (r *writeRecorder) total() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	n := 0
	for _, ws := range r.writes {
		n += len(ws)
	}
	return n
}

func stubController(t *testing.T) *writeRecorder {
	t.Helper()
	rec := &writeRecorder{}
	oldEnsure, oldSend := ensureSendBlockControllerFn, sendInputReadyFn
	ensureSendBlockControllerFn = func(ctx context.Context, blockId string, blockObj *waveobj.Block) error { return nil }
	sendInputReadyFn = func(ctx context.Context, blockId string, data []byte) error {
		rec.record(blockId, data)
		return nil
	}
	t.Cleanup(func() {
		ensureSendBlockControllerFn, sendInputReadyFn = oldEnsure, oldSend
	})
	return rec
}

func stubGateConfig(t *testing.T, cfg wconfig.AgentGateDetectorConfigType) {
	t.Helper()
	old := gateDetectorConfigFn
	gateDetectorConfigFn = func() wconfig.AgentGateDetectorConfigType { return cfg }
	t.Cleanup(func() { gateDetectorConfigFn = old })
}

func stubGateRules(t *testing.T) {
	t.Helper()
	old := gateRuleStoreFn
	gateRuleStoreFn = func() *agentgate.RuleStore {
		return agentgate.NewRuleStore(filepath.Join(t.TempDir(), "agent-gates"))
	}
	t.Cleanup(func() { gateRuleStoreFn = old })
}

func gateBlock(provider string) *waveobj.Block {
	meta := waveobj.MetaMapType{
		waveobj.MetaKey_View: "term",
		"agent:provider":     provider,
	}
	return &waveobj.Block{OID: "", Meta: meta}
}

func insertGateBlock(t *testing.T, blkId, tabId, provider string) {
	t.Helper()
	ctx := context.Background()
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tabId, Name: "t", BlockIds: []string{blkId}}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = wstore.DBDelete(ctx, waveobj.OType_Block, blkId)
		_ = wstore.DBDelete(ctx, waveobj.OType_Tab, tabId)
	})
	if err := wstore.DBInsert(ctx, &waveobj.Block{
		OID:        blkId,
		ParentORef: waveobj.MakeORef(waveobj.OType_Tab, tabId).String(),
		Meta:       gateBlock(provider).Meta,
	}); err != nil {
		t.Fatal(err)
	}
}

func writeTermScreen(t *testing.T, blockId string, lines ...string) {
	t.Helper()
	setupGateStore(t)
	raw := "\x1b[2J\x1b[H" + strings.Join(lines, "\r\n")
	if st, err := filestore.WFS.Stat(context.Background(), blockId, wavebase.BlockFile_Term); err != nil || st == nil {
		if err := filestore.WFS.MakeFile(context.Background(), blockId, wavebase.BlockFile_Term, nil, wshrpc.FileOpts{}); err != nil {
			t.Fatal(err)
		}
	}
	if err := filestore.WFS.WriteFile(context.Background(), blockId, wavebase.BlockFile_Term, []byte(raw)); err != nil {
		t.Fatal(err)
	}
}

func gateSendParams(t *testing.T) sendParams {
	t.Helper()
	params, err := normalizeSendParams(wshrpc.AgentSendRequest{Submit: boolPtr(true)})
	if err != nil {
		t.Fatal(err)
	}
	params.WaitMs = 2000
	params.QuietMs = 100
	params.SubmitDelayMs = 20
	params.SubmitVerifyMs = 150
	params.SubmitWaitMs = 600
	return params
}

// ---- 用例 ----

// 认证弹窗：门在写入任何字节前挂起（0 paste、0 CR），同步结果带结构化门信息。
func TestSendGateBlocksWithoutWriting(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{})
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	blk := gateBlock("codex")
	blk.OID = "gate-blk-auth"
	writeTermScreen(t, blk.OID, "Welcome to Codex", "Please sign in to continue")

	rtn, err := deliverAgentSend(context.Background(), blk.OID, blk, "hello world", gateSendParams(t), nil)
	if err == nil {
		t.Fatal("expected a gate error")
	}
	var gateErr *gateBlockedError
	if !errorsAs(err, &gateErr) {
		t.Fatalf("expected gateBlockedError, got %v", err)
	}
	if gateErr.Decision.Kind != agentgate.KindAuthRequired {
		t.Fatalf("expected auth_required, got %+v", gateErr.Decision)
	}
	if !strings.Contains(err.Error(), gateBlockedErrorPrefix) {
		t.Fatalf("error must carry the machine code: %v", err)
	}
	if rtn == nil || !rtn.WaitingUser || rtn.GateKind != agentgate.KindAuthRequired {
		t.Fatalf("rtn must carry structured gate info: %+v", rtn)
	}
	if len(rtn.ScreenExcerpt) == 0 {
		t.Fatal("rtn.ScreenExcerpt must be non-empty")
	}
	if rec.count(blk.OID) != 0 {
		t.Fatalf("NOTHING may be written to the PTY before the gate clears, got %d writes", rec.count(blk.OID))
	}
}

// hook 强就绪：新的 idle 报告直接放行（跳过规则），正常注入与提交确认。
func TestSendGateHookReadyInjects(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{})
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	blk := gateBlock("codex")
	blk.OID = "gate-blk-hook"
	writeTermScreen(t, blk.OID, "? for shortcuts")

	// hook idle 报告在等待开始后 250ms 到达（seq 单调递增）
	go func() {
		time.Sleep(40 * time.Millisecond)
		_, _, _ = agentstatus.Report(agentstatus.AgentStatusReport{
			BlockId: "gate-blk-hook", Provider: "codex", Source: agentstatus.SourceHook,
			State: agentstatus.StateIdle, Seq: 100,
		}, "")
	}()
	// paste 之后、confirmSubmit 基线之后再来一个 working 报告完成三段回执
	rec.onWrite = func(data []byte) {
		if len(data) > 1 { // bracketed paste payload
			go func() {
				time.Sleep(120 * time.Millisecond)
				_, _, _ = agentstatus.Report(agentstatus.AgentStatusReport{
					BlockId: "gate-blk-hook", Provider: "codex", Source: agentstatus.SourceHook,
					State: agentstatus.StateWorking, Seq: 200,
				}, "")
			}()
		}
	}

	rtn, err := deliverAgentSend(context.Background(), blk.OID, blk, "hello world", gateSendParams(t), nil)
	if err != nil {
		t.Fatalf("hook-ready send must deliver: %v", err)
	}
	if !rtn.Injected {
		t.Fatal("expected injection")
	}
	if rec.count(blk.OID) < 2 {
		t.Fatalf("expected paste + CR writes, got %d", rec.count(blk.OID))
	}
}

// 非 agent 块：完全走旧路径（静默即就绪），门不参与。
func TestSendGateNonAgentBlockUnchanged(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{})
	stubGateRules(t)
	rec := stubController(t)

	blk := gateBlock("")
	blk.OID = "gate-blk-plain"
	writeTermScreen(t, blk.OID, "$ prompt ready")

	rtn, err := deliverAgentSend(context.Background(), blk.OID, blk, "echo hi", gateSendParams(t), nil)
	if err != nil {
		t.Fatalf("legacy path must not fail: %v", err)
	}
	if !rtn.Injected {
		t.Fatal("legacy path must inject")
	}
	if rec.count(blk.OID) < 2 {
		t.Fatalf("paste + CR expected, got %d writes", rec.count(blk.OID))
	}
}

// 异步闭环：门挂起 waiting_user + 看板 blocked + 0 写入 → 屏幕变 ready 自动续投 → confirmed。
func TestSendGateWaitingUserAutoResume(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{})
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	ctx := context.Background()
	blkId := "gate-blk-wait"
	tabId := "gate-tab-wait"
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tabId, Name: "t", BlockIds: []string{blkId}}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = wstore.DBDelete(ctx, waveobj.OType_Block, blkId)
		_ = wstore.DBDelete(ctx, waveobj.OType_Tab, tabId)
	})
	if err := wstore.DBInsert(ctx, &waveobj.Block{
		OID:        blkId,
		ParentORef: waveobj.MakeORef(waveobj.OType_Tab, tabId).String(),
		Meta:       gateBlock("claude").Meta,
	}); err != nil {
		t.Fatal(err)
	}
	writeTermScreen(t, blkId, "Welcome to Claude Code", "Please sign in to continue")

	store := agentdispatch.DefaultStore
	rec0 := store.Create(blkId, tabId, "", "test")
	params := gateSendParams(t)
	text := "please help me"

	// worker：先落 waiting_user（0 写入），随后我们把屏幕换成 ready → 自动续投
	go runAgentDispatch(*rec0, text, params)

	if !waitForCondition(3000*time.Millisecond, 50*time.Millisecond, func() bool {
		r, ok := store.Get(rec0.DispatchId)
		return ok && r.State == agentdispatch.StateWaitingUser
	}) {
		r, _ := store.Get(rec0.DispatchId)
		t.Fatalf("dispatch never reached waiting_user, state=%v err=%v", r.State, r.Error)
	}
	r, _ := store.Get(rec0.DispatchId)
	if r.GateKind != agentgate.KindAuthRequired || len(r.ScreenExcerpt) == 0 {
		t.Fatalf("gate metadata missing on record: %+v", r)
	}
	if rec.count(blkId) != 0 {
		t.Fatalf("nothing may be written while waiting, got %d writes", rec.count(blkId))
	}
	st := agentstatus.Get(blkId)
	if st == nil || st.State != agentstatus.StateBlocked || st.Source != agentstatus.SourceGate {
		t.Fatalf("board must show blocked via gate source: %+v", st)
	}

	// paste 后补一个 working hook，让 confirmSubmit 完成
	rec.onWrite = func(data []byte) {
		if len(data) > 1 {
			go func() {
				time.Sleep(120 * time.Millisecond)
				_, _, _ = agentstatus.Report(agentstatus.AgentStatusReport{
					BlockId: blkId, Provider: "claude", Source: agentstatus.SourceHook,
					State: agentstatus.StateWorking, Seq: 700,
				}, "")
			}()
		}
	}
	// 用户在终端里处理完登录，屏幕变成主输入（hash 变化 + ready 规则命中）
	writeTermScreen(t, blkId, "Claude Code", "? for shortcuts")

	if !waitForCondition(5000*time.Millisecond, 50*time.Millisecond, func() bool {
		r, ok := store.Get(rec0.DispatchId)
		return ok && r.State == agentdispatch.StateConfirmed
	}) {
		r, _ := store.Get(rec0.DispatchId)
		t.Fatalf("dispatch never auto-resumed to confirmed, state=%v err=%v", r.State, r.Error)
	}
	if rec.count(blkId) < 2 {
		t.Fatalf("resumed delivery must inject, got %d writes", rec.count(blkId))
	}
	// 门状态必须被释放
	if st := agentstatus.Get(blkId); st != nil && st.Source == agentstatus.SourceGate && st.State == agentstatus.StateBlocked {
		t.Fatalf("gate status must be released after resume: %+v", st)
	}
}

// 人工「立即发送」：RequestResume → worker 跳过门判定直接投（屏幕没变也投）。
func TestSendGateManualResumeBypassesGate(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{})
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	ctx := context.Background()
	blkId := "gate-blk-manual"
	tabId := "gate-tab-manual"
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tabId, Name: "t", BlockIds: []string{blkId}}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = wstore.DBDelete(ctx, waveobj.OType_Block, blkId)
		_ = wstore.DBDelete(ctx, waveobj.OType_Tab, tabId)
	})
	if err := wstore.DBInsert(ctx, &waveobj.Block{
		OID:        blkId,
		ParentORef: waveobj.MakeORef(waveobj.OType_Tab, tabId).String(),
		Meta:       gateBlock("claude").Meta,
	}); err != nil {
		t.Fatal(err)
	}
	// 屏幕一直是登录弹窗：manual resume 必须无视它直接投
	writeTermScreen(t, blkId, "Please sign in to continue")

	store := agentdispatch.DefaultStore
	rec0 := store.Create(blkId, tabId, "", "test")
	go runAgentDispatch(*rec0, "manual now", gateSendParams(t))

	if !waitForCondition(3000*time.Millisecond, 50*time.Millisecond, func() bool {
		r, ok := store.Get(rec0.DispatchId)
		return ok && r.State == agentdispatch.StateWaitingUser
	}) {
		r, _ := store.Get(rec0.DispatchId)
		t.Fatalf("never reached waiting_user: %+v", r)
	}
	if !store.RequestResume(rec0.DispatchId) {
		t.Fatal("RequestResume must succeed on waiting_user")
	}
	if !waitForCondition(5000*time.Millisecond, 50*time.Millisecond, func() bool {
		return rec.count(blkId) > 0
	}) {
		t.Fatal("manual resume must inject the message immediately")
	}
}

// 挂起超时：worker 在 asyncJobTimeout 内等不到解除 → failed + 门状态释放。
func TestSendGateWaitingUserTimeout(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	oldTimeout := asyncJobTimeout
	asyncJobTimeout = 600 * time.Millisecond
	t.Cleanup(func() { asyncJobTimeout = oldTimeout })
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{})
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	insertGateBlock(t, "gate-blk-timeout", "gate-tab-timeout", "codex")
	writeTermScreen(t, "gate-blk-timeout", "Please sign in to continue")

	store := agentdispatch.DefaultStore
	rec0 := store.Create("gate-blk-timeout", "gate-tab-timeout", "", "test")
	go runAgentDispatch(*rec0, "will time out", gateSendParams(t))

	if !waitForCondition(5000*time.Millisecond, 50*time.Millisecond, func() bool {
		r, ok := store.Get(rec0.DispatchId)
		return ok && r.State == agentdispatch.StateFailed
	}) {
		r, _ := store.Get(rec0.DispatchId)
		t.Fatalf("expected failed after waiting timeout, state=%v err=%v", r.State, r.Error)
	}
	r, _ := store.Get(rec0.DispatchId)
	if !strings.Contains(r.Error, "E_WAITING_USER_TIMEOUT") {
		t.Fatalf("timeout error expected, got %q", r.Error)
	}
	if rec.count("gate-blk-timeout") != 0 {
		t.Fatalf("nothing may be written while waiting, got %d writes", rec.count("gate-blk-timeout"))
	}
	if st := agentstatus.Get("gate-blk-timeout"); st != nil && st.Source == agentstatus.SourceGate && st.State == agentstatus.StateBlocked {
		t.Fatalf("gate status must be released on failure: %+v", st)
	}
}

// 外置脚本：规则 unknown 时执行（enabled 才跑），脚本判定 ready 放行。
func TestSendGateDetectorScriptReady(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	dir := t.TempDir()
	script := filepath.Join(dir, "detect.sh")
	if err := os.WriteFile(script, []byte("#!/bin/sh\n"+`echo '{"state":"ready","confidence":0.8,"summary":"script says ready"}'`), 0o755); err != nil {
		t.Fatal(err)
	}
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{EnableScripts: true, Scripts: []string{script}})
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	blk := gateBlock("mysterycli") // 非 hook-capable provider
	blk.OID = "gate-blk-script"
	writeTermScreen(t, blk.OID, "Mystery CLI v0.1", "type your question")

	rtn, err := deliverAgentSend(context.Background(), blk.OID, blk, "hello", gateSendParams(t), nil)
	if err != nil {
		t.Fatalf("script-ready send must deliver: %v", err)
	}
	if !rtn.Injected || rec.count(blk.OID) < 2 {
		t.Fatalf("expected injection after script ready, writes=%d", rec.count(blk.OID))
	}
}

// 外置脚本未开启：完全不执行（配置默认 D3）。
func TestSendGateDetectorScriptDisabled(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	dir := t.TempDir()
	script := filepath.Join(dir, "never.sh")
	if err := os.WriteFile(script, []byte("#!/bin/sh\nexit 1"), 0o755); err != nil {
		t.Fatal(err)
	}
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{Scripts: []string{script}}) // no EnableScripts
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	blk := gateBlock("mysterycli")
	blk.OID = "gate-blk-noscript"
	writeTermScreen(t, blk.OID, "type your question")

	// 非 hook-capable + 无规则命中 + 无交互特征 → 兼容旧静默放行
	rtn, err := deliverAgentSend(context.Background(), blk.OID, blk, "hello", gateSendParams(t), nil)
	if err != nil {
		t.Fatalf("compat path must deliver: %v", err)
	}
	if !rtn.Injected || rec.count(blk.OID) < 2 {
		t.Fatalf("expected legacy injection, writes=%d", rec.count(blk.OID))
	}
}

// 无 hook provider + 明显选择特征（[y/N]）→ 挂起 unknown，绝不盲注。
func TestSendGateChooserHeuristicSuspends(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{})
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	blk := gateBlock("mysterycli")
	blk.OID = "gate-blk-chooser"
	writeTermScreen(t, blk.OID, "Mystery CLI", "Enable telemetry? [y/N]")

	_, err := deliverAgentSend(context.Background(), blk.OID, blk, "hello", gateSendParams(t), nil)
	var gateErr *gateBlockedError
	if !errorsAs(err, &gateErr) {
		t.Fatalf("chooser screen must suspend, got %v", err)
	}
	if gateErr.Decision.Kind != agentgate.KindUnknown {
		t.Fatalf("expected unknown kind, got %+v", gateErr.Decision)
	}
	if rec.count(blk.OID) != 0 {
		t.Fatalf("nothing may be written, got %d writes", rec.count(blk.OID))
	}
}

// hook-capable provider 静默停滞（无 hook、无规则命中、屏幕不动）→ 挂起 unknown。
func TestSendGateUnknownStallSuspends(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{})
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	blk := gateBlock("opencode")
	blk.OID = "gate-blk-stall"
	writeTermScreen(t, blk.OID, "opcode", "… (frozen on something)")

	_, err := deliverAgentSend(context.Background(), blk.OID, blk, "hello", gateSendParams(t), nil)
	var gateErr *gateBlockedError
	if !errorsAs(err, &gateErr) {
		t.Fatalf("static screen on a hook-capable provider must suspend, got %v", err)
	}
	if gateErr.Decision.Kind != agentgate.KindUnknown {
		t.Fatalf("expected unknown kind, got %+v", gateErr.Decision)
	}
	if rec.count(blk.OID) != 0 {
		t.Fatalf("nothing may be written, got %d writes", rec.count(blk.OID))
	}
}

// 诊断 RPC：waiting_user 记录 → 脱敏文本 + 真实路径。
func TestAgentDispatchDiagnosticCommand(t *testing.T) {
	setupGateStore(t)
	ws := &WshServer{}
	store := agentdispatch.DefaultStore
	insertGateBlock(t, "gate-blk-diag", "gate-tab-diag", "codex")
	writeTermScreen(t, "gate-blk-diag", "Please sign in", "Paste your API key: sk-abcdefgh12345678")

	rec := store.Create("gate-blk-diag", "gate-tab-diag", "", "test")
	_ = store.Transition(rec.DispatchId, agentdispatch.StateDelivering, "")
	_ = store.SetGate(rec.DispatchId, agentgate.KindAuthRequired, "Login / authentication required", "builtin:generic-auth-required", []string{"Please sign in"})
	_ = store.Transition(rec.DispatchId, agentdispatch.StateWaitingUser, "")

	res, err := ws.AgentDispatchDiagnosticCommand(context.Background(), wshrpc.AgentDispatchDiagnosticRequest{DispatchId: rec.DispatchId})
	if err != nil {
		t.Fatal(err)
	}
	if res.DiagnosticText == "" {
		t.Fatal("diagnostic text must be non-empty")
	}
	for _, want := range []string{"codex", "agent-gates", "gate-detectors", "Please sign in", "allContains"} {
		if !strings.Contains(res.DiagnosticText, want) {
			t.Fatalf("diagnostic missing %q", want)
		}
	}
	if strings.Contains(res.DiagnosticText, "sk-abcdefgh12345678") {
		t.Fatal("diagnostic leaked the credential")
	}

	if _, err := ws.AgentDispatchDiagnosticCommand(context.Background(), wshrpc.AgentDispatchDiagnosticRequest{DispatchId: "no-such"}); err == nil {
		t.Fatal("unknown dispatch must error")
	}
}

// Retry RPC：waiting_user 上是「立即发送」信号，不是重启 worker。
func TestAgentDispatchRetryOnWaitingUserSignalsResume(t *testing.T) {
	setupGateStore(t)
	ws := &WshServer{}
	store := agentdispatch.DefaultStore
	rec := store.Create("gate-blk-retry", "tab", "", "test")
	_ = store.Transition(rec.DispatchId, agentdispatch.StateDelivering, "")
	_ = store.Transition(rec.DispatchId, agentdispatch.StateWaitingUser, "")

	got, err := ws.AgentDispatchRetryCommand(context.Background(), wshrpc.AgentDispatchRetryRequest{DispatchId: rec.DispatchId})
	if err != nil {
		t.Fatal(err)
	}
	if !got.ResumeRequested {
		t.Fatal("retry on waiting_user must signal resume, not start a worker")
	}
	if _, err := ws.AgentDispatchRetryCommand(context.Background(), wshrpc.AgentDispatchRetryRequest{DispatchId: rec.DispatchId}); err == nil {
		t.Fatal("second retry while pending must fail")
	}
}

// ---- helpers ----

// pi 启动横幅带 Update Available / Package Updates Available + 状态栏就绪：直接注入，不误挂起。
func TestSendGatePiBannerWithStatusBarInjects(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{})
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	blk := gateBlock("pi")
	blk.OID = "gate-blk-pi-banner"
	writeTermScreen(t, blk.OID,
		"Update Available",
		"New version 1.8.0 is available. Run pi update",
		"Package Updates Available",
		"Package updates are available. Run pi update --extensions",
		"0.0%/1.0M (auto) (deepseek) deepseek-v4.1-flash",
	)

	rtn, err := deliverAgentSend(context.Background(), blk.OID, blk, "hello pi", gateSendParams(t), nil)
	if err != nil {
		t.Fatalf("pi ready screen with update banner must deliver, got %v", err)
	}
	if !rtn.Injected || rec.count(blk.OID) < 2 {
		t.Fatalf("expected paste + CR writes, got injected=%v writes=%d", rtn.Injected, rec.count(blk.OID))
	}
}

// pi 冷启动不主动上报 idle hook：静默无匹配屏幕也不应误触 unknown-stall 挂起。
func TestSendGatePiWithoutBannerStallNotFalseBlocked(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{})
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	blk := gateBlock("pi")
	blk.OID = "gate-blk-pi-nohook"
	writeTermScreen(t, blk.OID, "pi ready custom prompt >")

	rtn, err := deliverAgentSend(context.Background(), blk.OID, blk, "hello pi", gateSendParams(t), nil)
	if err != nil {
		t.Fatalf("pi without startup hook must not false-block on unknown-stall, got %v", err)
	}
	if !rtn.Injected || rec.count(blk.OID) < 2 {
		t.Fatalf("expected paste + CR writes, got injected=%v writes=%d", rtn.Injected, rec.count(blk.OID))
	}
}

// 已处于真实 hook idle 的块再次发送：直接放行，不被历史屏幕文案误拦。
func TestSendGateAlreadyIdleHookBypassesScreenScan(t *testing.T) {
	setupGateStore(t)
	shrinkGateTimings(t)
	stubGateConfig(t, wconfig.AgentGateDetectorConfigType{})
	stubGateRules(t)
	rec := stubController(t)
	agentstatus.ResetForTesting()
	defer agentstatus.ResetForTesting()

	blk := gateBlock("codex")
	blk.OID = "gate-blk-already-idle"
	writeTermScreen(t, blk.OID, "Please sign in", "Update available")
	_, _, _ = agentstatus.Report(agentstatus.AgentStatusReport{
		BlockId: blk.OID, Provider: "codex", Source: agentstatus.SourceHook,
		State: agentstatus.StateIdle, Seq: 10,
	}, "")

	rtn, err := deliverAgentSend(context.Background(), blk.OID, blk, "follow-up msg", gateSendParams(t), nil)
	if err != nil {
		t.Fatalf("already-idle hook block must bypass screen gate, got %v", err)
	}
	if !rtn.Injected || rec.count(blk.OID) < 2 {
		t.Fatalf("expected paste + CR writes, got injected=%v writes=%d", rtn.Injected, rec.count(blk.OID))
	}
}

func errorsAs(err error, target **gateBlockedError) bool {
	if err == nil {
		return false
	}
	if ge, ok := err.(*gateBlockedError); ok {
		*target = ge
		return true
	}
	return false
}

func waitForCondition(timeout time.Duration, poll time.Duration, cond func() bool) bool {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return true
		}
		time.Sleep(poll)
	}
	return cond()
}

var _ = fmt.Sprintf // keep fmt imported for future debugging
