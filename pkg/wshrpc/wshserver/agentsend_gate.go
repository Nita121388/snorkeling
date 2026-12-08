// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 发送链路的启动门（design/plans/agent-tui-startup-gate-and-control-2026-12-07.md §4.4-4.11）。
//
// 逻辑反转：不再「静默即就绪」，而是白名单等就绪——
//  1. hook 强就绪（最高优先级）：启动后收到新的 hook 状态（idle/working）直接放行；
//  2. 静默门槛后跑识别管线（内置/用户规则 → 外置脚本），命中 blocked 且策略允许才动，
//     未确认就绪绝不注入正文、绝不补发回车；
//  3. auth_required / trust_prompt / unknown 由 agentgate.DecideGateAction 硬锁为 ask_user，
//     表现为 gateBlockedError：同步路径早返回，异步路径挂 waiting_user 并联动看板。
package wshserver

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentdispatch"
	"github.com/wavetermdev/waveterm/pkg/agentgate"
	"github.com/wavetermdev/waveterm/pkg/agentstatus"
	"github.com/wavetermdev/waveterm/pkg/filestore"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// 默认时序（全部 var：测试缩到 100ms 档；真机默认按设计文档）。
var (
	// gateProbeQuietMs: 静默达到该阈值才触发识别管线（防抖）。
	gateProbeQuietMs = 1500
	// gateScriptTriggerQuietMs: 更长的静默门槛后才允许跑外置脚本（贵）。
	gateScriptTriggerQuietMs = 2500
	// gateUnknownStallQuietMs: hook-capable provider 静默到该阈值且无任何命中 → 挂起 unknown。
	gateUnknownStallQuietMs = 5000
	// gateResumePollMs: waiting_user 恢复监听轮询周期。
	gateResumePollMs = 1000
	// gateAutoSkipVerifyMs: 自动跳过按键后的复验等待。
	gateAutoSkipVerifyMs = 600
)

const (
	gateScreenExcerptMaxLines = 25
	// gateBlockedErrorPrefix 是同步路径的机器可判别错误码（D4）。
	gateBlockedErrorPrefix = "E_AGENT_GATE_BLOCKED"
)

// hookCapableProviders: 这些 provider 安装了 agentstatus hook 且启动完成会报
// SessionStart/idle（见 pkg/agentstatus/hookinstall.go HookTarget*）。
// 注意：pi 扩展目前只挂了 agent_start/tool_call/agent_settled/session_shutdown，
// 冷启动进主界面时不报 idle，因此不得列入此表（否则静默 5s 会误触 unknown-stall）。
// 表外 provider 走兼容路径（不认识 + 无交互特征 → 维持旧的静默放行），保证零误阻断。
var gateHookCapableProviders = map[string]bool{
	"claude":      true,
	"codex":       true,
	"opencode":    true,
	"antigravity": true,
}

// Seams (same convention as agentcontrol's FE-route seams): unit tests swap
// them so the gate pipeline runs without a live controller/router.
var (
	ensureSendBlockControllerFn = ensureSendBlockController
	sendInputReadyFn            = sendInputReady
	gateRuleStoreFn             = func() *agentgate.RuleStore {
		return agentgate.NewRuleStore(filepath.Join(wavebase.GetWaveConfigDir(), "agent-gates"))
	}
	gateDetectorConfigFn = func() wconfig.AgentGateDetectorConfigType {
		return wconfig.GetWatcher().GetFullConfig().Settings.AgentGateDetector
	}
	gateDetectorsDirFn = func() string {
		return filepath.Join(wavebase.GetWaveConfigDir(), "plugins", "gate-detectors")
	}
)

func resetSendGateSeams() {
	ensureSendBlockControllerFn = ensureSendBlockController
	sendInputReadyFn = sendInputReady
}

// gateBlockedError 是 deliverAgentSend 的结构化挂起信号：投递在写入任何 PTY
// 字节之前被启动门拦下。同步调用方拿 (rtn, err)（rtn 带 WaitingUser/GateKind/
// ScreenExcerpt），异步 worker 进 waiting_user。
type gateBlockedError struct {
	Decision agentgate.GateDecision
	Screen   []string
	// BlockedHash 挂起时的屏幕 ContentHash，恢复监听用它判断屏幕是否变化。
	BlockedHash string
}

func (e *gateBlockedError) Error() string {
	kind := e.Decision.Kind
	if kind == "" {
		kind = agentgate.KindUnknown
	}
	summary := e.Decision.Summary
	if summary == "" {
		summary = "startup interaction gate"
	}
	return fmt.Sprintf(
		"%s: agent TUI startup gate (%s): %s — the message was kept and NOT injected; handle the prompt in the terminal, then the dispatch auto-resumes (or retry / send now)",
		gateBlockedErrorPrefix, kind, summary,
	)
}

func isGateBlockedError(err error) bool {
	var gateErr *gateBlockedError
	return errors.As(err, &gateErr)
}

// waitForSendReady is the agent-send readiness gate. Non-agent term blocks keep
// the legacy waitForTermQuiet behaviour (zero change); agent blocks run the
// hook-first gate pipeline.
func waitForSendReady(ctx context.Context, blockId string, blockObj *waveobj.Block, params sendParams) (int, error) {
	provider := strings.TrimSpace(blockObj.Meta.GetString("agent:provider", ""))
	if provider == "" || params.gateBypass {
		// gateBypass: manual "send now" — the user already handled the prompt.
		// Still wait for a quiet window, but no gate decisions.
		return waitForTermQuiet(ctx, blockId, params.WaitMs, params.QuietMs)
	}
	// 入口处若已有来自真实 hook 的 idle/working 状态，说明该块早已跨过启动门；
	// 二次发送不再重扫屏幕（避免历史横幅或对话文本误触门规则）。
	if st := agentstatus.Get(blockId); st != nil && st.Source == agentstatus.SourceHook &&
		(st.State == agentstatus.StateIdle || st.State == agentstatus.StateWorking) {
		return waitForTermQuiet(ctx, blockId, params.WaitMs, params.QuietMs)
	}
	return runSendGate(ctx, blockId, blockObj, provider, params)
}

// readGateSnapshot renders the block's current screen (redacted). Returns ok=false
// when there is no readable output yet (treat as "not quiet", keep waiting).
func readGateSnapshot(ctx context.Context, blockObj *waveobj.Block) (agentgate.ScreenSnapshot, bool) {
	rows, cols := 0, 0
	if blockObj.RuntimeOpts != nil {
		rows = blockObj.RuntimeOpts.TermSize.Rows
		cols = blockObj.RuntimeOpts.TermSize.Cols
	}
	snap, err := agentgate.ReadTermSnapshot(ctx, blockObj.OID, agentgate.DefaultTailBytes, rows, cols)
	if err != nil || len(snap.Lines) == 0 {
		return snap, false
	}
	return snap, true
}

func gateScreenExcerpt(snap agentgate.ScreenSnapshot) []string {
	lines := snap.Lines
	if len(lines) > gateScreenExcerptMaxLines {
		lines = lines[len(lines)-gateScreenExcerptMaxLines:]
	}
	return append([]string(nil), lines...)
}

func runSendGate(ctx context.Context, blockId string, blockObj *waveobj.Block, provider string, params sendParams) (int, error) {
	start := time.Now()
	deadline := start.Add(time.Duration(params.WaitMs) * time.Millisecond)
	quietThreshold := time.Duration(params.QuietMs) * time.Millisecond
	probeQuiet := time.Duration(gateProbeQuietMs) * time.Millisecond
	if probeQuiet < quietThreshold {
		probeQuiet = quietThreshold
	}
	hookCapable := gateHookCapableProviders[strings.ToLower(provider)]
	baselineSeq := agentStatusSeq(blockId)
	cfg := gateDetectorConfigFn()

	var lastSize int64
	var lastMod int64
	haveBaseline := false
	lastChange := start
	var lastHash string
	triedScriptHash := map[string]bool{}
	autoSkipSteps := 0

	for {
		if ctx.Err() != nil {
			return elapsedMs(start), fmt.Errorf("E_AGENT_NOT_READY: cancelled while waiting for a ready TUI")
		}
		// file growth tracking (same signal as waitForTermQuiet)
		wfile, statErr := filestore.WFS.Stat(ctx, blockId, wavebase.BlockFile_Term)
		if statErr == nil && wfile != nil {
			if !haveBaseline || wfile.Size != lastSize || wfile.ModTs != lastMod {
				haveBaseline = true
				lastSize = wfile.Size
				lastMod = wfile.ModTs
				lastChange = time.Now()
			}
		}
		// A: hook strong-ready — a NEW idle/working report after we started waiting.
		if st := agentstatus.Get(blockId); st != nil && st.Seq > baselineSeq {
			if st.State == agentstatus.StateIdle || st.State == agentstatus.StateWorking {
				return elapsedMs(start), nil
			}
		}
		quietFor := time.Since(lastChange)
		if haveBaseline && quietFor >= probeQuiet {
			snap, ok := readGateSnapshot(ctx, blockObj)
			if ok {
				if snap.ContentHash != lastHash {
					lastHash = snap.ContentHash
					decision := evaluateGate(ctx, blockObj.OID, provider, snap, cfg, quietFor.Milliseconds(), autoSkipSteps, triedScriptHash)
					switch decision.State {
					case agentgate.StateReady:
						return elapsedMs(start), nil
					case agentgate.StateBlocked:
						if decision.Action != nil && decision.Action.Type == agentgate.ActionSendKeys {
							executed, degraded := executeGateAutoSkip(ctx, blockObj, snap, decision)
							if executed {
								autoSkipSteps++
								lastHash = "" // force re-evaluation of the new screen
								continue
							}
							decision = degraded
						}
						return elapsedMs(start), &gateBlockedError{Decision: decision, Screen: gateScreenExcerpt(snap), BlockedHash: snap.ContentHash}
					default:
						// starting / unknown-without-stall: keep waiting
					}
				} else if hookCapable && quietFor >= time.Duration(gateUnknownStallQuietMs)*time.Millisecond {
					// screen static, no hook, nothing matched: suspend as unknown
					d := staticUnknownDecision(quietFor.Milliseconds())
					return elapsedMs(start), &gateBlockedError{Decision: d, Screen: gateScreenExcerpt(snap), BlockedHash: snap.ContentHash}
				} else if !hookCapable {
					// compat path for TUIs without startup hooks:
					// obvious chooser → suspend; otherwise legacy quiet release
					if gateChooserHeuristic(snap.Lines) {
						d := staticUnknownDecision(quietFor.Milliseconds())
						return elapsedMs(start), &gateBlockedError{Decision: d, Screen: gateScreenExcerpt(snap), BlockedHash: snap.ContentHash}
					}
					return elapsedMs(start), nil
				}
			}
		}
		if time.Now().After(deadline) {
			return elapsedMs(start), fmt.Errorf(
				"E_AGENT_NOT_READY: no ready window for block %q within %d ms (startup gate never confirmed the main input)",
				blockId, params.WaitMs)
		}
		select {
		case <-ctx.Done():
			return elapsedMs(start), fmt.Errorf("E_AGENT_NOT_READY: cancelled while waiting for a ready TUI")
		case <-time.After(sendPollInterval):
		}
	}
}

// evaluateGate runs the recognition pipeline: user/builtin rules first, then
// (only for unknown screens, once per hash, only when explicitly enabled) the
// external detector scripts. The result always passes through the kernel
// policy gate before it is returned.
func evaluateGate(ctx context.Context, blockId, provider string, snap agentgate.ScreenSnapshot, cfg wconfig.AgentGateDetectorConfigType, quietMs int64, autoSkipSteps int, triedScriptHash map[string]bool) agentgate.GateDecision {
	in := gateInputFromSnapshot(blockId, provider, snap, quietMs)
	var d agentgate.GateDecision
	if store := gateRuleStoreFn(); store != nil {
		d = store.Evaluate(in)
	} else {
		d = agentgate.GateDecision{State: agentgate.StateUnknown, Kind: agentgate.KindUnknown, Action: &agentgate.Action{Type: agentgate.ActionAskUser}}
	}
	if d.State == agentgate.StateUnknown && cfg.EnableScripts && quietMs >= int64(gateScriptTriggerQuietMs) && !triedScriptHash[snap.ContentHash] {
		triedScriptHash[snap.ContentHash] = true
		specs := detectorScriptSpecs(cfg, provider)
		if len(specs) > 0 {
			scriptDecision := agentgate.DetectScripts(ctx, specs, in, cfg.ScriptTimeoutMs)
			d.Trace = append(d.Trace, scriptDecision.Trace...)
			if scriptDecision.State != agentgate.StateUnknown {
				scriptDecision.Trace = nil // already merged above
				d = scriptDecision
			}
		}
	}
	return agentgate.DecideGateAction(d, agentgate.GatePolicy{AutoSkipKinds: cfg.AutoSkipKinds}, autoSkipSteps)
}

func detectorScriptSpecs(cfg wconfig.AgentGateDetectorConfigType, provider string) []agentgate.DetectorScriptSpec {
	var specs []agentgate.DetectorScriptSpec
	for _, raw := range cfg.Scripts {
		if spec, ok := agentgate.ParseScriptSpec(raw); ok {
			specs = append(specs, spec)
		}
	}
	specs = append(specs, agentgate.DiscoverDetectorScripts(gateDetectorsDirFn(), provider)...)
	return specs
}

func gateInputFromSnapshot(blockId, provider string, snap agentgate.ScreenSnapshot, quietMs int64) agentgate.GateInput {
	in := agentgate.GateInput{
		Version:     1,
		Provider:    provider,
		BlockId:     blockId,
		InAltScreen: snap.InAltScreen,
		CursorRow:   snap.CursorRow,
		CursorCol:   snap.CursorCol,
		ScreenLines: snap.Lines,
		QuietMs:     quietMs,
	}
	if st := agentstatus.Get(blockId); st != nil {
		in.HookSeen = true
		in.HookState = st.State
	}
	return in
}

// executeGateAutoSkip presses the (policy-approved) keys and re-verifies the
// screen actually changed and left the gate. Returns executed=false with a
// degraded (ask_user) decision when the screen did not move.
func executeGateAutoSkip(ctx context.Context, blockObj *waveobj.Block, before agentgate.ScreenSnapshot, decision agentgate.GateDecision) (bool, agentgate.GateDecision) {
	keys, err := agentgate.EncodeKeys(decision.Action.Keys)
	if err != nil {
		return false, degradeGateDecision(decision, "keys failed whitelist: "+err.Error())
	}
	if err := sendInputReadyFn(ctx, blockObj.OID, keys); err != nil {
		return false, degradeGateDecision(decision, "key write failed: "+err.Error())
	}
	time.Sleep(time.Duration(gateAutoSkipVerifyMs) * time.Millisecond)
	after, ok := readGateSnapshot(ctx, blockObj)
	if !ok || after.ContentHash == before.ContentHash {
		// the screen did not move: stop pressing and suspend for the user
		return false, degradeGateDecision(decision, "screen did not change after the auto-skip keys")
	}
	return true, decision
}

func degradeGateDecision(d agentgate.GateDecision, reason string) agentgate.GateDecision {
	return agentgate.DecideGateAction(
		agentgate.GateDecision{State: agentgate.StateBlocked, Kind: d.Kind, Summary: d.Summary, Detector: d.Detector, Action: &agentgate.Action{Type: agentgate.ActionSendKeys, Keys: d.Action.Keys}},
		agentgate.GatePolicy{},
		2, // budget exhausted: always ask_user
	)
}

func staticUnknownDecision(quietMs int64) agentgate.GateDecision {
	return agentgate.GateDecision{
		State:      agentgate.StateBlocked,
		Kind:       agentgate.KindUnknown,
		Confidence: 0.5,
		Summary:    fmt.Sprintf("screen static for %d ms with no startup-ready signal", quietMs),
		Detector:   "kernel:unknown-stall",
		Action:     &agentgate.Action{Type: agentgate.ActionAskUser},
	}
}

// gateChooserRe matches obvious interactive-choice screens on plain (no-hook) TUIs.
var gateChooserRe = regexp.MustCompile(`(?i)(\[y/n\]|\[yes/no\]|press (enter|any key)|^[0-9][.)] )`)

func gateChooserHeuristic(lines []string) bool {
	matched := 0
	for _, line := range lines {
		if gateChooserRe.MatchString(strings.TrimSpace(line)) {
			matched++
		}
	}
	return matched >= 1
}

func elapsedMs(start time.Time) int {
	return int(time.Since(start).Milliseconds())
}

// ---- waiting_user 联动与恢复监听 ----

const (
	gateReasonPrefix = "startup_gate:"
	gateStatusTtlMs  = 30 * 60_000
)

func reportGateBlocked(blockId, provider string, decision agentgate.GateDecision) {
	kind := decision.Kind
	if kind == "" {
		kind = agentgate.KindUnknown
	}
	_, _, _ = agentstatus.Report(agentstatus.AgentStatusReport{
		BlockId:  blockId,
		Provider: strings.ToLower(provider),
		Source:   agentstatus.SourceGate,
		State:    agentstatus.StateBlocked,
		Phase:    agentstatus.PhaseApproval,
		Reason:   gateReasonPrefix + kind,
		Message:  decision.Summary,
		TtlMs:    gateStatusTtlMs,
	}, "")
}

func releaseGateBlock(blockId string) {
	_, _, _ = agentstatus.ForceRelease(blockId, agentstatus.SourceGate)
}

// resumeOutcome describes why the wait loop ended.
type resumeOutcome int

const (
	resumeStillWaiting resumeOutcome = iota
	resumeAuto                       // hook went ready or the screen left the gate
	resumeManual                     // user pressed "send now"
	resumeStopped                    // record left waiting_user externally
	resumeTimeout                    // context deadline: worker fails the dispatch
)

// waitForUserResume polls (gateResumePollMs) for the block becoming ready while
// the dispatch sits in waiting_user. See design §4.11.
func waitForUserResume(ctx context.Context, store *agentdispatch.Store, id string, blockObj *waveobj.Block, provider string, blocked agentgate.GateDecision, blockedHash string) resumeOutcome {
	for {
		if ctx.Err() != nil {
			return resumeTimeout
		}
		if rec, ok := store.Get(id); ok && rec.State != agentdispatch.StateWaitingUser {
			return resumeStopped
		}
		if store.IsResumeRequested(id) {
			store.ClearResume(id)
			return resumeManual
		}
		// a real hook report means the TUI reached its main loop
		if st := agentstatus.Get(blockObj.OID); st != nil && st.Seq > 0 &&
			(st.State == agentstatus.StateIdle || st.State == agentstatus.StateWorking) {
			return resumeAuto
		}
		if snap, ok := readGateSnapshot(ctx, blockObj); ok && snap.ContentHash != blockedHash {
			// rules only: re-running external scripts on every poll would burn tokens
			decision := evaluateGate(ctx, blockObj.OID, provider, snap, gateDetectorConfigFn(), 0, 0, map[string]bool{})
			if decision.State == agentgate.StateReady || decision.State == agentgate.StateStarting {
				return resumeAuto
			}
			if decision.State == agentgate.StateBlocked {
				// a different gate: keep waiting, refresh the metadata
				_ = store.SetGate(id, decision.Kind, decision.Summary, decision.Detector, gateScreenExcerpt(snap))
				blockedHash = snap.ContentHash
			}
		}
		select {
		case <-ctx.Done():
			return resumeTimeout
		case <-time.After(time.Duration(gateResumePollMs) * time.Millisecond):
		}
	}
}
