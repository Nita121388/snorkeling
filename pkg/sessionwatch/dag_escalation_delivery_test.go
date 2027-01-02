package sessionwatch

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/hub"
)

// The escalation branch's contract is the same as fireLocked's: a rule whose
// delivery errored stays armed so a retry is possible. Today the branch marks
// failed_escalated (terminal) even when the high-risk escalation record was
// never created (enqueue error or no enqueue seam installed) — the human
// escalation is lost unrecoverably and a replay of the same terminal outcome
// skips terminal rules.
func TestSessionDAGEscalationDeliveryErrorStaysArmed(t *testing.T) {
	t.Run("enqueue error", func(t *testing.T) {
		mgr := NewSessionDAGManager(
			NewSessionDAGStore(filepath.Join(t.TempDir(), "session-dags.json")),
			hub.NewTriggerDispatcher(hub.DefaultTriggerCooldown, nil),
			func(_ context.Context, heroID, prompt string, _ *hub.ApplyResult) (string, error) {
				return "run-1", nil
			},
			func(_ context.Context, rule SessionDAGRule, event SessionDAGTerminalEvent) error {
				return fmt.Errorf("E_HUB: commontextstore down")
			},
		)
		if _, err := mgr.Create(dagRule("dag-esc-1")); err != nil {
			t.Fatalf("Create: %v", err)
		}

		touched, err := mgr.OnSessionTerminal(context.Background(), "sess-upstream", "failed", "upstream died")
		if err == nil {
			t.Fatal("expected the delivery error to surface")
		}
		if len(touched) != 0 {
			t.Fatalf("a rule whose escalation delivery failed must not be reported as touched/terminal, got %+v", touched)
		}
		rules, lerr := mgr.List()
		if lerr != nil {
			t.Fatalf("List: %v", lerr)
		}
		if len(rules) != 1 || rules[0].Status != DAGStatusArmed {
			t.Fatalf("rule must stay armed for retry after delivery error, got %+v", rules)
		}
		// A later successful retry must be able to escalate.
	})

	t.Run("no enqueue seam installed", func(t *testing.T) {
		mgr := NewSessionDAGManager(
			NewSessionDAGStore(filepath.Join(t.TempDir(), "session-dags.json")),
			hub.NewTriggerDispatcher(hub.DefaultTriggerCooldown, nil),
			func(_ context.Context, heroID, prompt string, _ *hub.ApplyResult) (string, error) {
				return "run-1", nil
			},
			nil, // no enqueue seam: escalation cannot create the record
		)
		if _, err := mgr.Create(dagRule("dag-esc-2")); err != nil {
			t.Fatalf("Create: %v", err)
		}

		_, err := mgr.OnSessionTerminal(context.Background(), "sess-upstream", "failed", "upstream died")
		if err == nil || !strings.Contains(err.Error(), "enqueue") {
			t.Fatalf("escalation with no enqueue seam must surface an error, got %v", err)
		}
		rules, lerr := mgr.List()
		if lerr != nil {
			t.Fatalf("List: %v", lerr)
		}
		if len(rules) != 1 || rules[0].Status != DAGStatusArmed {
			t.Fatalf("rule must stay armed when the escalation record could not be created, got %+v", rules)
		}
	})
}
