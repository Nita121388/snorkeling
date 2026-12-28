// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"

	"github.com/wavetermdev/waveterm/pkg/util/fileclipboard"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// WriteClipboardFilesCommand puts real local files onto the Windows system
// clipboard (CF_HDROP file list, "Preferred DropEffect" = copy) so paste
// targets receive the files themselves instead of path text.
//
// Security model (same shape as HubViewReviewCommand):
//   - requireInApp refuses scoped agent tokens outright, and
//   - the "writeclipboardfiles" command is deliberately absent from the
//     agentscope surface, so external agent tokens hit the transport's
//     default-deny even before the handler runs.
//
// Paths must name existing local files/directories (fileclipboard stats each
// one); remote URIs and shell expansion are never accepted.
func (ws *WshServer) WriteClipboardFilesCommand(ctx context.Context, data wshrpc.CommandWriteClipboardFilesData) (bool, error) {
	if err := requireInApp(ctx); err != nil {
		return false, err
	}
	if len(data.Paths) == 0 {
		return false, fmt.Errorf("E_USAGE: paths is required")
	}
	if err := fileclipboard.WriteClipboardFiles(data.Paths); err != nil {
		return false, err
	}
	return true, nil
}
