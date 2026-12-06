// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"fmt"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

var versionVerbose bool
var versionJSON bool
var versionProto bool

// versionCmd represents the version command
var versionCmd = &cobra.Command{
	Use:   "version [-v] [--json] [--proto]",
	Short: "Print the version number of wsh",
	RunE:  runVersionCmd,
}

func init() {
	versionCmd.Flags().BoolVarP(&versionVerbose, "verbose", "v", false, "Display full version information")
	versionCmd.Flags().BoolVar(&versionJSON, "json", false, "Output version information in JSON format")
	versionCmd.Flags().BoolVar(&versionProto, "proto", false, "Print the remote wsh protocol version (no RPC)")
	rootCmd.AddCommand(versionCmd)
}

func runVersionCmd(cmd *cobra.Command, args []string) error {
	if versionProto {
		// Single-line protocol probe used by the connserver start flow. Must not
		// change the bare `wsh version` output above (2-token contract).
		WriteStdout("wsh-proto %s\n", wavebase.WshRemoteProtocolVersion)
		return nil
	}
	if !versionVerbose && !versionJSON {
		WriteStdout("wsh v%s\n", wavebase.WaveVersion)
		return nil
	}

	err := preRunSetupRpcClient(cmd, args)
	if err != nil {
		return err
	}

	resp, err := wshclient.WaveInfoCommand(RpcClient, &wshrpc.RpcOpts{Timeout: 2000})
	if err != nil {
		return err
	}

	updateChannel, err := wshclient.GetUpdateChannelCommand(RpcClient, &wshrpc.RpcOpts{Timeout: 2000, Route: wshutil.ElectronRoute})
	if err != nil {
		return err
	}

	if versionJSON {
		info := map[string]interface{}{
			"version":       resp.Version,
			"clientid":      resp.ClientId,
			"buildtime":     resp.BuildTime,
			"configdir":     resp.ConfigDir,
			"datadir":       resp.DataDir,
			"updatechannel": updateChannel,
		}
		outBArr, err := json.MarshalIndent(info, "", "  ")
		if err != nil {
			return fmt.Errorf("formatting version info: %v", err)
		}
		WriteStdout("%s\n", string(outBArr))
		return nil
	}

	// Default verbose text output
	fmt.Printf("v%s (%s)\n", resp.Version, resp.BuildTime)
	fmt.Printf("clientid:  %s\n", resp.ClientId)
	fmt.Printf("configdir: %s\n", resp.ConfigDir)
	fmt.Printf("datadir:   %s\n", resp.DataDir)
	fmt.Printf("update-channel: %s\n", updateChannel)
	return nil
}
