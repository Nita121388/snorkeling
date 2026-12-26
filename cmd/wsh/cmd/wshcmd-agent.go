// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"fmt"
	"os"
	"sort"
	"text/tabwriter"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/agentscope"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

var agentListJSON bool
var agentCapsJSON bool

var agentCmd = &cobra.Command{
	Use:   "agent",
	Short: "Inspect the agent catalog (profiles and their configured models)",
}

var agentListCmd = &cobra.Command{
	Use:   "list",
	Short: "List agent profiles and their configured models",
	Long: `List agent profiles and their configured models.

The catalog merges built-in agent profiles with the user's agent:profiles
settings. It is the same source used by the scheduled-task editor, so an agent
can discover which profiles and models a new agent block should use.`,
	RunE:    agentListRun,
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
}

func init() {
	agentListCmd.Flags().BoolVar(&agentListJSON, "json", false, "output the catalog as JSON")
	agentCapabilitiesCmd.Flags().BoolVar(&agentCapsJSON, "json", false, "output capabilities as JSON")
	agentCmd.AddCommand(agentListCmd, agentCapabilitiesCmd)
	rootCmd.AddCommand(agentCmd)
}

var agentCapabilitiesCmd = &cobra.Command{
	Use:   "capabilities",
	Short: "List registered external-agent wsh commands and their required scopes",
	Long: `Print every wsh RPC command registered on the external agent surface along
with its minimum required scope (observe < navigate < data < launch < destructive).
Runs locally without needing a running desktop app.`,
	RunE: agentCapabilitiesRun,
	Args: cobra.NoArgs,
}

type agentCapabilityEntry struct {
	Command string `json:"command"`
	Scope   string `json:"scope"`
}

func buildAgentCapabilities() []agentCapabilityEntry {
	scopes := agentscope.AllCommandScopes()
	keys := make([]string, 0, len(scopes))
	for k := range scopes {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	out := make([]agentCapabilityEntry, 0, len(keys))
	for _, k := range keys {
		out = append(out, agentCapabilityEntry{Command: k, Scope: scopes[k]})
	}
	return out
}

func agentCapabilitiesRun(_ *cobra.Command, _ []string) error {
	entries := buildAgentCapabilities()
	if agentCapsJSON {
		barr, err := json.MarshalIndent(map[string]any{"capabilities": entries}, "", "  ")
		if err != nil {
			return err
		}
		WriteStdout("%s\n", string(barr))
		return nil
	}
	w := tabwriter.NewWriter(os.Stdout, 0, 4, 2, ' ', 0)
	fmt.Fprintln(w, "COMMAND\tSCOPE")
	for _, e := range entries {
		fmt.Fprintf(w, "%s\t%s\n", e.Command, e.Scope)
	}
	return w.Flush()
}

func agentListRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("agent list", rtnErr == nil)
	}()

	profiles, err := wshclient.AgentProfileListCommand(RpcClient, &wshrpc.RpcOpts{Timeout: 5000})
	if err != nil {
		return fmt.Errorf("listing agent profiles: %w", err)
	}
	if agentListJSON {
		barr, err := json.Marshal(profiles)
		if err != nil {
			return fmt.Errorf("encoding agent catalog json: %w", err)
		}
		WriteStdout("%s\n", string(barr))
		return nil
	}
	if len(profiles) == 0 {
		WriteStdout("no agent profiles configured\n")
		return nil
	}
	w := tabwriter.NewWriter(os.Stdout, 0, 4, 2, ' ', 0)
	fmt.Fprintln(w, "NAME\tLABEL\tCMD\tDEFAULT-MODEL\tMODELS")
	for _, p := range profiles {
		models := "-"
		if len(p.Models) > 0 {
			models = ""
			for i, m := range p.Models {
				if i > 0 {
					models += ","
				}
				models += m.Id
			}
		}
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%s\n", p.Name, p.Label, p.Cmd, orDash(p.DefaultModel), models)
	}
	w.Flush()
	return nil
}

func orDash(s string) string {
	if s == "" {
		return "-"
	}
	return s
}
