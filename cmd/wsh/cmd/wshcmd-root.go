// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime/debug"

	"encoding/json"
	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/util/shellutil"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
	"strings"
)

var (
	rootCmd = &cobra.Command{
		Use:          "wsh",
		Short:        "CLI tool to control Wave Terminal",
		Long:         `wsh is a small utility that lets you do cool things with Wave Terminal, right from the command line`,
		SilenceUsage: true,
	}
)

var WrappedStdin io.Reader = os.Stdin
var WrappedStdout io.Writer = &WrappedWriter{dest: os.Stdout}
var WrappedStderr io.Writer = &WrappedWriter{dest: os.Stderr}
var RpcClient *wshutil.WshRpc
var RpcContext wshrpc.RpcContext
var RpcClientRouteId string
var UsingTermWshMode bool
var blockArg string
var WshExitCode int

type WrappedWriter struct {
	dest io.Writer
}

func (w *WrappedWriter) Write(p []byte) (n int, err error) {
	if !UsingTermWshMode {
		return w.dest.Write(p)
	}
	count := 0
	for _, b := range p {
		if b == '\n' {
			count++
		}
	}
	if count == 0 {
		return w.dest.Write(p)
	}
	buf := make([]byte, len(p)+count) // Each '\n' adds one extra byte for '\r'
	writeIdx := 0
	for _, b := range p {
		if b == '\n' {
			buf[writeIdx] = '\r'
			buf[writeIdx+1] = '\n'
			writeIdx += 2
		} else {
			buf[writeIdx] = b
			writeIdx++
		}
	}
	return w.dest.Write(buf)
}

func WriteStderr(fmtStr string, args ...interface{}) {
	WrappedStderr.Write([]byte(fmt.Sprintf(fmtStr, args...)))
}

func WriteStdout(fmtStr string, args ...interface{}) {
	WrappedStdout.Write([]byte(fmt.Sprintf(fmtStr, args...)))
}

func OutputHelpMessage(cmd *cobra.Command) {
	cmd.SetOutput(WrappedStderr)
	cmd.Help()
	WriteStderr("\n")
}

// AgentTokenFile is the on-disk shape of an external-agent token. The token
// itself is a secret: the file must be 0600 and is never printed.
//
// It lives here (not in wshcmd-auth.go) because the read path below is part of
// the minimal wsh, including the wshremote build that drops `wsh auth`.
type AgentTokenFile struct {
	Version   int      `json:"version"`
	Name      string   `json:"name"`
	Token     string   `json:"token"`
	Socket    string   `json:"socket,omitempty"`
	Scopes    []string `json:"scopes,omitempty"`
	ExpiresAt int64    `json:"expiresat,omitempty"`
	CreatedAt int64    `json:"createdat,omitempty"`
}

func defaultAgentTokenPath() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, ".config", "snorkeling", "agent-token.json")
}

// formatChangeValue renders a before/after change value compactly. It is
// shared by `wsh data apply` (stripped in wshremote builds) and `wsh agent
// card` (kept everywhere).
func formatChangeValue(value any) string {
	switch typed := value.(type) {
	case string:
		return quoteCompact(typed)
	case []string:
		return "[" + strings.Join(typed, ", ") + "]"
	default:
		data, err := json.Marshal(typed)
		if err != nil {
			return fmt.Sprintf("%v", typed)
		}
		return string(data)
	}
}

func quoteCompact(value string) string {
	value = strings.ReplaceAll(value, "\n", "\\n")
	runes := []rune(value)
	if len(runes) > 80 {
		value = string(runes[:77]) + "..."
	}
	return fmt.Sprintf("%q", value)
}

// rpcWaitTimeout sizes an RPC deadline above a server-side wait window.
// It is shared by `wsh mcp serve` (stripped in wshremote builds) and the
// block/tab wait commands (kept everywhere).
//
// The 1800000/1815000 caps track the `session wait` budget (N57-1218: raised
// from 300000ms); the other callers (block/tab waits, agent send reply wait)
// cap their own waitMs well below this, so the raised clamp only unlocks the
// long session waits that reach it through MCP.
func rpcWaitTimeout(waitMs int) int64 {
	const baseTimeoutMs = 90000
	const maxWaitMs = 1800000
	if waitMs > maxWaitMs {
		waitMs = maxWaitMs
	}
	timeoutMs := int64(waitMs) + 15000
	if timeoutMs < baseTimeoutMs {
		timeoutMs = baseTimeoutMs
	}
	if timeoutMs > maxWaitMs+15000 {
		timeoutMs = maxWaitMs + 15000
	}
	return timeoutMs
}

// agentTokenFilePath implements the token source chain (design §10.5.4):
// --token-file > SNORKELING_AGENT_TOKEN_FILE > SNORKELING_AGENT_TOKEN >
// WAVETERM_JWT (in-app) > the default on-disk path.
func agentTokenFilePath() string {
	if flag := cmdTokenFileFlag; flag != "" {
		return flag
	}
	if env := os.Getenv("SNORKELING_AGENT_TOKEN_FILE"); env != "" {
		return env
	}
	return ""
}

func preRunSetupRpcClient(cmd *cobra.Command, args []string) error {
	// 1. explicit token file, or 2. the env that names one
	if path := agentTokenFilePath(); path != "" {
		return setupRpcClientFromTokenFile(path)
	}
	// 3. inline token (discouraged: shows up in shell history)
	if raw := os.Getenv("SNORKELING_AGENT_TOKEN"); raw != "" {
		_, err := setupRpcClientWithRawToken(raw)
		return err
	}
	// 4. in-app path
	if jwtToken := os.Getenv(wshutil.WaveJwtTokenVarName); jwtToken != "" {
		return setupRpcClient(nil, jwtToken)
	}
	// 5. default on-disk convention, if it exists
	if def := defaultAgentTokenPath(); def != "" {
		if _, err := os.Stat(def); err == nil {
			return setupRpcClientFromTokenFile(def)
		}
	}
	return fmt.Errorf("no credentials: run inside Snorkeling, or pass --token-file (create one with: wsh auth grant --name <n> --out <file>)")
}

func getIsTty() bool {
	if fileInfo, _ := os.Stdout.Stat(); (fileInfo.Mode() & os.ModeCharDevice) != 0 {
		return true
	}
	return false
}

type RunEFnType = func(*cobra.Command, []string) error

func activityWrap(activityStr string, origRunE RunEFnType) RunEFnType {
	return func(cmd *cobra.Command, args []string) (rtnErr error) {
		defer func() {
			sendActivity(activityStr, rtnErr == nil)
		}()
		return origRunE(cmd, args)
	}
}

func resolveBlockArg() (*waveobj.ORef, error) {
	oref := blockArg
	if oref == "" {
		oref = "this"
	}
	fullORef, err := resolveSimpleId(oref)
	if err != nil {
		return nil, fmt.Errorf("resolving blockid: %w", err)
	}
	return fullORef, nil
}

// setupRpcClientFromTokenFile authenticates with a scoped external-agent token
// read from a file (design §10.5.4). The token is never taken from argv.
// cmdTokenFileFlag backs the global --token-file flag.
var cmdTokenFileFlag string

// agentTokenScopes is what the presented token was granted (empty = app-level).
var agentTokenScopes []string

func setupRpcClientFromTokenFile(path string) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return fmt.Errorf("cannot read token file %s: %w", path, err)
	}
	var payload AgentTokenFile
	if err := json.Unmarshal(data, &payload); err != nil {
		return fmt.Errorf("invalid token file %s: %w", path, err)
	}
	if strings.TrimSpace(payload.Token) == "" {
		return fmt.Errorf("token file %s has no token", path)
	}
	agentTokenScopes = payload.Scopes
	_, err = setupRpcClientWithRawToken(payload.Token)
	return err
}

// agentTokenDialCandidates returns the addresses wsh should try when dialing
// with an external-agent token (N66-1219): the discovery file first — wavesrv
// rewrites it at every startup, so a Windows restart that rebinds the random
// port no longer invalidates minted tokens — then the token's own sock claim,
// which older tokens still carry. Missing or malformed discovery simply
// leaves the embedded claim, i.e. the pre-N66 behavior.
func agentTokenDialCandidates(tokenSock string) []string {
	var candidates []string
	seen := make(map[string]bool)
	add := func(sock string) {
		sock = strings.TrimSpace(sock)
		if sock == "" || seen[sock] {
			return
		}
		seen[sock] = true
		candidates = append(candidates, sock)
	}
	add(wshrpc.ReadAgentRpcSockDiscovery(wshrpc.AgentRpcSockDiscoveryPath()))
	add(tokenSock)
	return candidates
}

// setupRpcClientWithRawToken is setupRpcClientWithToken without the swap-token
// unwrapping: the value IS the JWT.
func setupRpcClientWithRawToken(tokenStr string) (wshrpc.CommandAuthenticateRtnData, error) {
	var rtn wshrpc.CommandAuthenticateRtnData
	rpcCtx, err := wshutil.ExtractUnverifiedRpcContext(tokenStr)
	if err != nil {
		return rtn, fmt.Errorf("cannot parse token: %w", err)
	}
	candidates := agentTokenDialCandidates(rpcCtx.SockName)
	if len(candidates) == 0 {
		return rtn, fmt.Errorf("token has no sockname and no rpc discovery file")
	}
	// Try every candidate; an authentication rejection from a live endpoint
	// (bad signature, expired, revoked) is reported over a later dial failure,
	// so a definitive rejection never hides behind a dead-port dial error.
	var authErr error
	var lastErr error
	for _, sock := range candidates {
		client, dialErr := wshutil.SetupDomainSocketRpcClient(sock, nil, "wshcmd")
		if dialErr != nil {
			lastErr = fmt.Errorf("error setting up domain socket rpc client: %w", dialErr)
			continue
		}
		authRtn, authErr2 := wshclient.AuthenticateTokenCommand(client, wshrpc.CommandAuthenticateTokenData{Token: tokenStr}, &wshrpc.RpcOpts{Route: wshutil.ControlRoute})
		if authErr2 == nil {
			dialedCtx := *rpcCtx
			dialedCtx.SockName = sock
			RpcContext = dialedCtx
			RpcClient = client
			RpcClientRouteId = authRtn.RouteId
			return authRtn, nil
		}
		if authErr == nil {
			authErr = authErr2
		}
		lastErr = authErr2
	}
	if authErr != nil {
		return rtn, authErr
	}
	return rtn, lastErr
}

func setupRpcClientWithToken(swapTokenStr string) (wshrpc.CommandAuthenticateRtnData, error) {
	var rtn wshrpc.CommandAuthenticateRtnData
	token, err := shellutil.UnpackSwapToken(swapTokenStr)
	if err != nil {
		return rtn, fmt.Errorf("error unpacking token: %w", err)
	}
	if token.RpcContext == nil {
		return rtn, fmt.Errorf("no rpccontext in token")
	}
	if token.RpcContext.SockName == "" {
		return rtn, fmt.Errorf("no sockname in token")
	}
	RpcContext = *token.RpcContext
	RpcClient, err = wshutil.SetupDomainSocketRpcClient(token.RpcContext.SockName, nil, "wshcmd")
	if err != nil {
		return rtn, fmt.Errorf("error setting up domain socket rpc client: %w", err)
	}
	rtn, err = wshclient.AuthenticateTokenCommand(RpcClient, wshrpc.CommandAuthenticateTokenData{Token: token.Token}, &wshrpc.RpcOpts{Route: wshutil.ControlRoute})
	if err != nil {
		return rtn, err
	}
	RpcClientRouteId = rtn.RouteId
	return rtn, nil
}

// returns the wrapped stdin and a new rpc client (that wraps the stdin input and stdout output)
func setupRpcClient(serverImpl wshutil.ServerImpl, jwtToken string) error {
	rpcCtx, err := wshutil.ExtractUnverifiedRpcContext(jwtToken)
	if err != nil {
		return fmt.Errorf("error extracting rpc context from %s: %v", wshutil.WaveJwtTokenVarName, err)
	}
	RpcContext = *rpcCtx
	sockName, err := wshutil.ExtractUnverifiedSocketName(jwtToken)
	if err != nil {
		return fmt.Errorf("error extracting socket name from %s: %v", wshutil.WaveJwtTokenVarName, err)
	}
	RpcClient, err = wshutil.SetupDomainSocketRpcClient(sockName, serverImpl, "wshcmd")
	if err != nil {
		return fmt.Errorf("error setting up domain socket rpc client: %v", err)
	}
	authRtn, err := wshclient.AuthenticateCommand(RpcClient, jwtToken, &wshrpc.RpcOpts{Route: wshutil.ControlRoute})
	if err != nil {
		return fmt.Errorf("error authenticating: %v", err)
	}
	RpcClientRouteId = authRtn.RouteId
	blockId := os.Getenv("WAVETERM_BLOCKID")
	if blockId != "" {
		peerInfo := fmt.Sprintf("domain:block:%s", blockId)
		wshclient.SetPeerInfoCommand(RpcClient, peerInfo, &wshrpc.RpcOpts{Route: wshutil.ControlRoute})
	}
	// note we don't modify WrappedStdin here (just use os.Stdin)
	return nil
}

func isFullORef(orefStr string) bool {
	_, err := waveobj.ParseORef(orefStr)
	return err == nil
}

func resolveSimpleId(id string) (*waveobj.ORef, error) {
	if isFullORef(id) {
		orefObj, err := waveobj.ParseORef(id)
		if err != nil {
			return nil, fmt.Errorf("error parsing full ORef: %v", err)
		}
		return &orefObj, nil
	}
	blockId := os.Getenv("WAVETERM_BLOCKID")
	if blockId == "" {
		return nil, fmt.Errorf("no WAVETERM_BLOCKID env var set")
	}
	rtnData, err := wshclient.ResolveIdsCommand(RpcClient, wshrpc.CommandResolveIdsData{
		BlockId: blockId,
		Ids:     []string{id},
	}, &wshrpc.RpcOpts{Timeout: 2000})
	if err != nil {
		return nil, fmt.Errorf("error resolving ids: %v", err)
	}
	oref, ok := rtnData.ResolvedIds[id]
	if !ok {
		return nil, fmt.Errorf("id not found: %q", id)
	}
	return &oref, nil
}

func getTabIdFromEnv() string {
	return os.Getenv("WAVETERM_TABID")
}

// this will send wsh activity to the client running on *your* local machine (it does not contact any wave cloud infrastructure)
// if you've turned off telemetry in your local client, this data never gets sent to us
// no parameters or timestamps are sent, as you can see below, it just sends the name of the command (and if there was an error)
// (e.g. "wsh ai ..." would send "ai")
// this helps us understand which commands are actually being used so we know where to concentrate our effort
func sendActivity(wshCmdName string, success bool) {
	if RpcClient == nil || wshCmdName == "" {
		return
	}
	dataMap := make(map[string]int)
	dataMap[wshCmdName] = 1
	if !success {
		dataMap[wshCmdName+"#"+"error"] = 1
	}
	wshclient.WshActivityCommand(RpcClient, dataMap, nil)
}

// Execute executes the root command.
func Execute() {
	defer func() {
		r := recover()
		if r != nil {
			WriteStderr("[panic] %v\n", r)
			debug.PrintStack()
			wshutil.DoShutdown("", 1, true)
		} else {
			wshutil.DoShutdown("", WshExitCode, false)
		}
	}()
	rootCmd.PersistentFlags().StringVarP(&blockArg, "block", "b", "", "for commands which require a block id")
	rootCmd.PersistentFlags().StringVar(&cmdTokenFileFlag, "token-file", "", "external agent token file (see: wsh auth grant)")
	err := rootCmd.Execute()
	if err != nil {
		wshutil.DoShutdown("", 1, true)
		return
	}
}
