// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build !wshremote

package cmd

import (
	"fmt"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

var (
	wtFile      string
	wtLine      int
	wtTitle     string
	wtExplain   string
	wtNote      string
	wtSessionId string
	wtStepId    string
	wtVars      []string
	wtGotoIndex int
)

var walkthroughCmd = &cobra.Command{
	Use:   "walkthrough",
	Short: "drive the app-wide draggable AI code walkthrough card",
}

var walkthroughShowCmd = &cobra.Command{
	Use:     "show",
	Short:   "show or append a guided walkthrough step and jump to file:line",
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		if strings.TrimSpace(wtFile) == "" {
			return fmt.Errorf("E_USAGE: --file is required")
		}
		if strings.TrimSpace(wtExplain) == "" {
			return fmt.Errorf("E_USAGE: --explain is required")
		}
		vars := make([]wshrpc.WalkthroughVar, 0, len(wtVars))
		for _, raw := range wtVars {
			v, err := parseWalkthroughVarFlag(raw)
			if err != nil {
				return err
			}
			vars = append(vars, v)
		}
		stepID := strings.TrimSpace(wtStepId)
		if stepID == "" {
			stepID = fmt.Sprintf("step-%d", time.Now().UnixNano())
		}
		return wshclient.WalkthroughCommand(RpcClient, wshrpc.WalkthroughEvent{
			Action:    "show",
			SessionId: strings.TrimSpace(wtSessionId),
			Step: &wshrpc.WalkthroughStep{
				Id:          stepID,
				Title:       strings.TrimSpace(wtTitle),
				File:        strings.TrimSpace(wtFile),
				Line:        wtLine,
				Note:        strings.TrimSpace(wtNote),
				Explanation: wtExplain,
				Vars:        vars,
			},
		}, &wshrpc.RpcOpts{Timeout: 3000})
	},
}

var walkthroughGotoCmd = &cobra.Command{
	Use:     "goto",
	Short:   "jump to an existing walkthrough step index (0-based)",
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		idx := wtGotoIndex
		return wshclient.WalkthroughCommand(RpcClient, wshrpc.WalkthroughEvent{
			Action: "goto",
			Index:  &idx,
		}, &wshrpc.RpcOpts{Timeout: 3000})
	},
}

var walkthroughClearCmd = &cobra.Command{
	Use:     "clear",
	Short:   "close the active walkthrough card",
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		return wshclient.WalkthroughCommand(RpcClient, wshrpc.WalkthroughEvent{
			Action: "clear",
		}, &wshrpc.RpcOpts{Timeout: 3000})
	},
}

func parseWalkthroughVarFlag(raw string) (wshrpc.WalkthroughVar, error) {
	eq := strings.IndexByte(raw, '=')
	if eq <= 0 {
		return wshrpc.WalkthroughVar{}, fmt.Errorf("E_USAGE: invalid --var %q (want key=value or key=prev->value)", raw)
	}
	name := strings.TrimSpace(raw[:eq])
	valPart := strings.TrimSpace(raw[eq+1:])
	if arrow := strings.Index(valPart, "->"); arrow >= 0 {
		prev := strings.TrimSpace(valPart[:arrow])
		next := strings.TrimSpace(valPart[arrow+2:])
		return wshrpc.WalkthroughVar{
			Name:    name,
			Prev:    prev,
			Value:   next,
			Changed: prev != next,
		}, nil
	}
	return wshrpc.WalkthroughVar{Name: name, Value: valPart}, nil
}

func init() {
	walkthroughShowCmd.Flags().StringVar(&wtFile, "file", "", "source file path to open and reveal")
	walkthroughShowCmd.Flags().IntVar(&wtLine, "line", 1, "1-based line number to reveal")
	walkthroughShowCmd.Flags().StringVar(&wtTitle, "title", "", "short step heading")
	walkthroughShowCmd.Flags().StringVar(&wtExplain, "explain", "", "plain-language explanation shown in the card")
	walkthroughShowCmd.Flags().StringVar(&wtNote, "note", "", "optional short inline note")
	walkthroughShowCmd.Flags().StringVar(&wtSessionId, "id", "default", "walkthrough session id")
	walkthroughShowCmd.Flags().StringVar(&wtStepId, "step-id", "", "stable step id (updates existing step if matched)")
	walkthroughShowCmd.Flags().StringArrayVar(&wtVars, "var", nil, "key variable chip (key=value or key=prev->value)")
	walkthroughGotoCmd.Flags().IntVar(&wtGotoIndex, "index", 0, "0-based step index")
	walkthroughCmd.AddCommand(walkthroughShowCmd, walkthroughGotoCmd, walkthroughClearCmd)
	rootCmd.AddCommand(walkthroughCmd)
}
