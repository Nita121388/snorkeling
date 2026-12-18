// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

var notifyTitle string
var notifySilent bool
var notifyMessageFile string

var setNotifyCmd = &cobra.Command{
	Use:   "notify <message> [-t <title>] [-s]",
	Short: "create a notification",
	Long: `Create a notification.

--message-file <path|-> reads the message from a UTF-8 file ('-' = stdin)
instead of the positional argument, so non-ASCII text never rides argv
(recommended on Windows, where argv can corrupt it).`,
	Args:    cobra.MaximumNArgs(1),
	RunE:    notifyRun,
	PreRunE: preRunSetupRpcClient,
}

func init() {
	setNotifyCmd.Flags().StringVarP(&notifyTitle, "title", "t", "Wsh Notify", "the notification title")
	setNotifyCmd.Flags().BoolVarP(&notifySilent, "silent", "s", false, "whether or not the notification sound is silenced")
	setNotifyCmd.Flags().StringVar(&notifyMessageFile, "message-file", "", "read the message from a UTF-8 file, or '-' for stdin (recommended on Windows, where argv can corrupt non-ASCII text)")
	rootCmd.AddCommand(setNotifyCmd)
}

// resolveNotifyMessage picks the notification body: the positional argument
// or --message-file (a UTF-8 file, or '-' for stdin). Exactly one source; a
// positional message and --message-file are mutually exclusive. Windows note:
// see wshcmd-textinput.go — CJK in argv can arrive re-encoded, the file path
// keeps the bytes intact.
func resolveNotifyMessage(args []string) (string, error) {
	if notifyMessageFile == "" {
		if len(args) == 0 {
			return "", fmt.Errorf("E_USAGE: a message is required: pass it as the argument or use --message-file <path|->")
		}
		return args[0], nil
	}
	if len(args) > 0 {
		return "", fmt.Errorf("E_USAGE: <message> and --message-file are mutually exclusive")
	}
	return readTextPayloadFile(notifyMessageFile)
}

func notifyRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("notify", rtnErr == nil)
	}()
	message, err := resolveNotifyMessage(args)
	if err != nil {
		return err
	}
	notificationOptions := &wshrpc.WaveNotificationOptions{
		Title:  notifyTitle,
		Body:   message,
		Silent: notifySilent,
	}
	err = wshclient.NotifyCommand(RpcClient, *notificationOptions, &wshrpc.RpcOpts{Timeout: 2000, Route: wshutil.ElectronRoute})
	if err != nil {
		return fmt.Errorf("sending notification: %w", err)
	}
	return nil
}
