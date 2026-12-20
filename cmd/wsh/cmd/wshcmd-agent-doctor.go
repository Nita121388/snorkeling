//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/agentaccess"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

var agentDoctorJSON bool

// AgentDoctorReport summarizes wsh agent connectivity, token health, socket
// discovery, and locally installed agent harnesses — never leaking secrets.
type AgentDoctorReport struct {
	OK              bool     `json:"ok"`
	AuthMode        string   `json:"authMode"` // in-app | token-file | env-token | none
	TokenPath       string   `json:"tokenPath,omitempty"`
	TokenName       string   `json:"tokenName,omitempty"`
	TokenScopes     []string `json:"tokenScopes,omitempty"`
	TokenExpiresAt  string   `json:"tokenExpiresAt,omitempty"`
	TokenExpired    bool     `json:"tokenExpired,omitempty"`
	TokenSocket     string   `json:"tokenSocket,omitempty"`
	DiscoverySocket string   `json:"discoverySocket,omitempty"`
	RpcReachable    bool     `json:"rpcReachable"`
	RpcError        string   `json:"rpcError,omitempty"`
	AppVersion      string   `json:"appVersion,omitempty"`
	HarnessesFound  []string `json:"harnessesFound,omitempty"`
	Hints           []string `json:"hints,omitempty"`
}

var agentDoctorCmd = &cobra.Command{
	Use:   "doctor",
	Short: "Diagnose wsh token, socket discovery, scopes, RPC health, and local agent harnesses",
	Long: `Run a self-check for external or in-app agent orchestration.

Checks token presence/expiry/scopes (never prints secret values), socket
discovery (~/.config/snorkeling/agent-rpc-sock), live RPC reachability, and
installed CLI harnesses (pi, claude, codex, gemini, opencode, agy).`,
	Args: cobra.NoArgs,
	RunE: agentDoctorRun,
}

func init() {
	agentDoctorCmd.Flags().BoolVar(&agentDoctorJSON, "json", false, "output diagnostic report as JSON")
	agentCmd.AddCommand(agentDoctorCmd)
}

func detectLocalHarnesses() []string {
	candidates := []string{"pi", "claude", "codex", "gemini", "opencode", "agy"}
	var found []string
	for _, bin := range candidates {
		if _, err := exec.LookPath(bin); err == nil {
			found = append(found, bin)
		}
	}
	return found
}

func readDiscoverySocketFile() string {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return ""
	}
	p := filepath.Join(home, ".config", "snorkeling", "agent-rpc-sock")
	raw, err := os.ReadFile(p)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(raw))
}

func inspectTokenFileMetadata(path string, rep *AgentDoctorReport, now time.Time) {
	raw, err := os.ReadFile(path)
	if err != nil {
		rep.Hints = append(rep.Hints, "Token file unreadable at "+path+"; run inside Snorkeling: wsh auth grant --name <agent> --scope observe,data,launch --out ~/.config/snorkeling/agent-token.json")
		return
	}
	var tf agentaccess.TokenFile
	if err := json.Unmarshal(raw, &tf); err != nil {
		rep.Hints = append(rep.Hints, "Token file is not valid JSON; re-mint with: wsh auth grant --name <agent> --scope observe,data,launch --out "+path)
		return
	}
	rep.TokenName = tf.Name
	rep.TokenScopes = append([]string(nil), tf.Scopes...)
	rep.TokenSocket = tf.Socket
	if tf.ExpiresAt > 0 {
		exp := time.UnixMilli(tf.ExpiresAt)
		rep.TokenExpiresAt = exp.UTC().Format(time.RFC3339)
		if now.After(exp) {
			rep.TokenExpired = true
			rep.Hints = append(rep.Hints, "Token expired at "+rep.TokenExpiresAt+"; re-mint inside Snorkeling: wsh auth grant --name "+tf.Name+" --scope observe,data,launch --out "+path)
		}
	}
}

func buildAgentDoctorReport(now time.Time, probeRpc func() (string, error)) AgentDoctorReport {
	rep := AgentDoctorReport{
		AuthMode:        "none",
		DiscoverySocket: readDiscoverySocketFile(),
		HarnessesFound:  detectLocalHarnesses(),
	}

	if explicit := agentTokenFilePath(); explicit != "" {
		rep.AuthMode = "token-file"
		rep.TokenPath = agentaccess.ExpandHome(explicit)
		inspectTokenFileMetadata(rep.TokenPath, &rep, now)
	} else if os.Getenv("SNORKELING_AGENT_TOKEN") != "" {
		rep.AuthMode = "env-token"
	} else if os.Getenv(wshutil.WaveJwtTokenVarName) != "" {
		rep.AuthMode = "in-app"
	} else if def := defaultAgentTokenPath(); def != "" {
		if _, err := os.Stat(def); err == nil {
			rep.AuthMode = "token-file"
			rep.TokenPath = def
			inspectTokenFileMetadata(def, &rep, now)
		}
	}

	if rep.AuthMode == "none" {
		rep.Hints = append(rep.Hints, "No wsh credentials found. Inside a Snorkeling block run: wsh auth grant --name <agent> --scope observe,data,launch --out ~/.config/snorkeling/agent-token.json")
	}
	if probeRpc != nil && rep.AuthMode != "none" && !rep.TokenExpired {
		ver, err := probeRpc()
		if err != nil {
			rep.RpcReachable = false
			rep.RpcError = err.Error()
			if strings.Contains(err.Error(), "connection refused") || strings.Contains(err.Error(), "actively refused") {
				rep.Hints = append(rep.Hints, "Snorkeling restarted or is not running on the token socket. Start Snorkeling and re-mint token if discovery socket is missing.")
			} else if strings.Contains(err.Error(), "E_UNAUTHORIZED") {
				rep.Hints = append(rep.Hints, "Token rejected/revoked. Mint a fresh token inside Snorkeling with: wsh auth grant --name <agent> --scope observe,data,launch --out ~/.config/snorkeling/agent-token.json")
			}
		} else {
			rep.RpcReachable = true
			rep.AppVersion = ver
		}
	}
	rep.OK = rep.RpcReachable && !rep.TokenExpired
	return rep
}

func agentDoctorRun(cmd *cobra.Command, args []string) error {
	rep := buildAgentDoctorReport(time.Now(), func() (string, error) {
		if err := preRunSetupRpcClient(cmd, args); err != nil {
			return "", err
		}
		info, err := wshclient.WaveInfoCommand(RpcClient, &wshrpc.RpcOpts{Timeout: 5000})
		if err != nil {
			return "", err
		}
		return info.Version, nil
	})
	if agentDoctorJSON {
		return writeJSONResult(rep)
	}
	status := "OK"
	if !rep.OK {
		status = "NEEDS_ATTENTION"
	}
	WriteStdout("status\t%s\n", status)
	WriteStdout("auth\t%s\n", rep.AuthMode)
	if rep.TokenPath != "" {
		WriteStdout("token\t%s\n", rep.TokenPath)
	}
	if len(rep.TokenScopes) > 0 {
		WriteStdout("scopes\t%s\n", strings.Join(rep.TokenScopes, ","))
	}
	if rep.TokenExpiresAt != "" {
		WriteStdout("expires\t%s (expired=%v)\n", rep.TokenExpiresAt, rep.TokenExpired)
	}
	if rep.DiscoverySocket != "" {
		WriteStdout("discovery\t%s\n", rep.DiscoverySocket)
	}
	if rep.TokenSocket != "" {
		WriteStdout("tokensock\t%s\n", rep.TokenSocket)
	}
	WriteStdout("rpc\treachable=%v version=%s\n", rep.RpcReachable, rep.AppVersion)
	if rep.RpcError != "" {
		WriteStdout("rpcerr\t%s\n", rep.RpcError)
	}
	if len(rep.HarnessesFound) > 0 {
		WriteStdout("harnesses\t%s\n", strings.Join(rep.HarnessesFound, ","))
	}
	for _, h := range rep.Hints {
		WriteStdout("hint\t%s\n", h)
	}
	return nil
}
