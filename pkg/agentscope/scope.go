// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentscope is the single source of truth for what an external agent
// token may do. Design §10.5.3: observe < navigate < data < launch < destructive.
//
// `launch` sits between data and destructive: it can start a new agent process
// (an externally visible side effect the user must be able to see happening),
// but it cannot destroy user data. Sending text to an agent block rides on the
// same level, because creating a block is strictly stronger than talking to one.
//
// It lives in its own package because both the RPC transport (pkg/wshutil) and
// the capability facades (pkg/agentcontrol, pkg/agentmcp) must agree, and
// pkg/wshutil cannot import pkg/agentcontrol without creating a cycle.
package agentscope

// Scope levels, ordered from least to most powerful.
const (
	Observe     = "observe"
	Navigate    = "navigate"
	Data        = "data"
	Launch      = "launch"
	Destructive = "destructive"
)

var rank = map[string]int{
	Observe:     1,
	Navigate:    2,
	Data:        3,
	Launch:      4,
	Destructive: 5,
}

// Known reports whether name is a valid scope level.
func Known(name string) bool {
	_, ok := rank[name]
	return ok
}

// Allows reports whether the granted scopes satisfy required. An empty grant
// means an app-level (in-app) token, which is deliberately not scope-limited:
// in-app agents already run with the user's own credentials.
func Allows(granted []string, required string) bool {
	if len(granted) == 0 {
		return true
	}
	need, ok := rank[required]
	if !ok {
		// An unknown requirement must never silently pass.
		return false
	}
	for _, g := range granted {
		if rank[g] >= need {
			return true
		}
	}
	return false
}

// commandScopes maps an ACS wsh command name to the minimum scope it needs.
//
// This map is the whole external surface: the transport refuses, for any link
// that authenticated with an agent token, every command that is neither listed
// here nor in connectionCommands. Anything else is reachable only through an
// app-level token (the user's own WAVETERM_JWT).
//
// Adding a capability means adding its RPC here in the same commit, which is
// why TestAgentSurfaceRegistrationComplete pins the list: a command used by an
// MCP tool but missing here becomes E_FORBIDDEN at runtime.
var commandScopes = map[string]string{
	"sessionlive":     Observe,
	"sessionget":      Observe,
	"sessionlist":     Observe,
	"sessioninfo":     Observe,
	"sessionusers":    Observe,
	"sessionturns":    Observe,
	"sessionturn":     Observe,
	"sessiontail":     Observe,
	"sessionwait":     Observe,
	"sessionforblock": Observe,
	"agentcardget":    Observe,
	// `wsh agent list --json` reads the agent profiles + models catalog
	// (agentcatalog); read-only, so observe is the minimum that works.
	"agentprofilelist": Observe,
	"uiactive":         Observe,
	"uistate":          Observe,
	"blockread":        Observe,
	"tablist":          Observe,

	// Block metadata: reading it is a data read; writing it is a
	// user-visible state write (nblk.mjs sets the block header emoji with
	// setmeta and verifies with getmeta), so it rides on data like
	// agentcardset. Deletes of whole blocks stay outside the surface.
	"getmeta": Observe,
	"setmeta": Data,

	// Inventory: the plain CLI path (wsh blocks list) and the plumbing that
	// turns a short id into a block reference. Both are read-only.
	"blockslist":    Observe,
	"workspacelist": Observe,
	"resolveids":    Observe,

	// Version probe: `wsh version --json` from an external token.
	"waveinfo":         Observe,
	"getupdatechannel": Observe,

	// Session emoji: six MCP tools. Reads are observe, writes are data.
	"sessionemojiget":             Observe,
	"sessionemojirecommendations": Observe,
	"sessionemojiprefs":           Observe,
	"sessionemojiset":             Data,
	"sessionemojirecordpick":      Data,
	// D1 (nita, 2026-12-07): injecting into a session is a write, not a launch.
	"sessionemojinject": Data,

	// Emoji aliases: four MCP tools over the ai_emoji_alias table.
	"emojialiasget":    Observe,
	"emojialiaslist":   Observe,
	"emojialiaset":     Data,
	"emojialiasremove": Data,

	// Scheduled tasks: listing is read-only; creating a task does not run it;
	// running it now starts a real agent process, so it rides on launch.
	"scheduledtasklist":    Observe,
	"scheduledtaskhistory": Observe,
	"scheduledtaskrunlog":  Observe,
	"scheduledtaskcreate":  Data,
	"scheduledtaskrun":     Launch,

	"blockopen":     Navigate,
	"blockmove":     Navigate,
	"walkthrough":   Navigate,
	"blockshot":     Observe,
	"blocksendkeys": Launch,
	"tabshot":       Observe,
	"blockclose":    Navigate,
	"tabcreate":     Navigate,
	"tabactivate":   Navigate,

	"agentcardset":      Data,
	"agentcardbatchset": Data,
	"sessionannotate":   Data,

	"agentlaunch": Launch,
	"agentsend":   Launch,
	"agentresume": Launch,

	// headless agentrun (F-1213 Pack 3): start/send/abort/close spawn or
	// control an agent subprocess (launch); list/get/logs are read-only.
	"agentrunstart": Launch,
	"agentrunsend":  Launch,
	"agentrunabort": Launch,
	"agentrunclose": Launch,
	"agentrunlist":  Observe,
	"agentrunget":   Observe,
	"agentrunlogs":  Observe,

	// Session watch (N-1210 P0): subscribing with a notify target wakes a
	// block through the same agent-send async dispatch, so it rides the
	// launch scope; the bookkeeping commands are read-only.
	"sessionwatch":       Launch,
	"sessionwatchlist":   Observe,
	"sessionwatchcancel": Observe,
	"sessionwatchrenew":  Observe,

	"sessionmark": Data,

	// Session index maintenance (P6c): the stats probe is a read; VACUUM
	// rewrites the whole index file (admin maintenance), so it is destructive
	// and the handler additionally demands Confirm=true (CLI --yes).
	"sessionindexstats":  Observe,
	"sessionindexvacuum": Destructive,

	// Federated Hub: listing sources/records is observe; applying an action
	// writes back to an external file or hero inbox, so it requires data.
	"hubsources":      Observe,
	"hublist":         Observe,
	"hubviews":        Observe,
	"hubact":          Data,
	"hubproposemount": Data,
	"hubproposeview": Data,
	// G8 dual-proposal sedimentation: proposing only queues a pending
	// record (zero disk bytes until approved), but it is an agent asking for
	// spec-file writes — same tier as the other hub proposals.
	"hubproposesediment": Data,

	// Pack P6b hub:views: an external agent may submit data views (they land
	// pending) and read them back. hubviewreview is deliberately NOT listed:
	// approving a view is a human-only action, so the command stays default-
	// deny for scoped tokens (and the handler refuses them too).
	"hubviewsubmit": Data,
	"hubviewlist":   Observe,

	// Session DAG (ADE control plane A6): listing is read-only; create/cancel
	// write the persistent rule store and an armed rule can wake a Hero on a
	// terminal session outcome, so they are data-scope writes.
	"sessiondaglist":   Observe,
	"sessiondagcreate": Data,
	"sessiondagcancel": Data,

	// FileWatch (INBOX L69): adding a watch can wake a Hero headless bot
	// (launch); listing is read-only (observe); cancel updates the persisted
	// rule store (data).
	"filewatchadd":    Launch,
	"filewatchlist":   Observe,
	"filewatchcancel": Data,

	// Hero Bot headless conversation thread: read is observe, reset is data,
	// send starts or drives an agent process so it requires launch.
	"herochatget":   Observe,
	"herochatsend":  Launch,
	"herochatreset": Data,
	"herosend":      Launch,
	"agentrunwait":  Observe,

	// Managed-hook center (Pack P3). Footprint/diff/events/ping read host
	// state only. install/uninstall rewrite the user's ~/.codex, ~/.claude,
	// ~/.gemini and friends, and the design rates them Admin (the strongest
	// tier here): destructive. Both admin commands additionally demand
	// Confirm=true (CLI --yes) inside the handler.
	"hookfootprint": Observe,
	"hookdiff":      Observe,
	"hookevents":    Observe,
	"hookping":      Observe,
	"hookinstall":   Destructive,
	"hookuninstall": Destructive,

	// Workflow-hook rule surface (Pack P4, design §3.3.2): the list/read and
	// dry-run preview are observe; save rewrites a slice of settings.json so
	// it is a data-scope write. The rule store itself gates the high-risk
	// shell-hook action behind explicit enable (pkg/agenthook.ValidateRules).
	"workflowhooklist":    Observe,
	"workflowhooksave":    Data,
	"workflowhookpreview": Observe,

	// Agent-plugin center (Pack P5, design §3.3.2). list is a read; trust
	// pins the bytes that gate subprocess execution so it is admin — the
	// strongest tier here is destructive, and the handler additionally
	// demands Confirm (CLI --yes). toggle writes the settings
	// agent:profiles.<id>.disabled flag: a data-scope settings write.
	"agentpluginlist":   Observe,
	"agentplugintrust":  Destructive,
	"agentplugintoggle": Data,
}

// connectionCommands are transport plumbing, not capabilities: they carry no
// user data and every wsh invocation emits them. They bypass the scope check
// and the 60/min budget so that a token's quota measures what it asked for,
// not how many bookkeeping calls the CLI made on the way.
var connectionCommands = map[string]bool{
	"wshactivity": true,
}

// IsConnectionCommand reports whether cmd is transport plumbing that needs no
// scope. Deliberately tiny: a capability must never drift in here.
func IsConnectionCommand(cmd string) bool {
	return connectionCommands[cmd]
}

// RequiredForCommand returns the minimum scope for an ACS command.
func RequiredForCommand(command string) (string, bool) {
	scope, ok := commandScopes[command]
	return scope, ok
}

// AllCommandScopes returns a copy of the registered command->scope map for
// capability discovery (`wsh agent capabilities --json`, Pack AT-2 / L45).
func AllCommandScopes() map[string]string {
	out := make(map[string]string, len(commandScopes))
	for k, v := range commandScopes {
		out[k] = v
	}
	return out
}
