// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// #17 session list --json 时间戳契约（loop N56-1218，INBOX #17+#20）。
//
// `wsh session list --json` 此前每条记录只有 sessionkey/provider/title 等
// 字段，没有 created/updated 时间戳——做统计必须回 sqlite 再 join 一次。本测
// 试锁三条：
//  1. 每条记录含 createdAt/updatedAt（ISO 8601 带时区），解析回的毫秒值与
//     sqlite ai_sessions.created_at/updated_at（epoch 毫秒）一致；
//  2. 既有字段零破坏：sessionkey 仍在、值 = 索引库 ai_sessions.key
//     （StableKey = source:id:filePath，映射只文档化不改名）；
//  3. --query 时间戳前缀经 BuildSessionList（真实 manager）走通（与
//     pkg/aisessions 的查询契约互为表里）。
//
// 断言全部走 json.Marshal 后的 map（不用新字段编译期符号），保证改前可编
// 译、改前必红。
package agentcontrol

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// tsunitSeedCodex 在一个完全隔离的 home 里落两条真实 codex 会话文件（同
// card_e2e_test.go 的夹具形态），时间戳已知：tsunit1 在 2026-12-10，
// tsunit2 在 2026-12-15。
func tsunitSetup(t *testing.T) (dir string) {
	t.Helper()
	dir = t.TempDir()
	wavebase.DataHome_VarCache = filepath.Join(dir, "data")
	wavebase.ConfigHome_VarCache = filepath.Join(dir, "config")
	codexHome := filepath.Join(dir, "codex")
	t.Setenv("HOME", dir)
	t.Setenv("USERPROFILE", dir)
	t.Setenv("CODEX_HOME", codexHome)
	t.Setenv("CLAUDE_CONFIG_DIR", filepath.Join(dir, "claude"))
	t.Setenv("OPENCODE_DB", filepath.Join(dir, "absent-opencode.db"))
	t.Setenv("PI_CODING_AGENT_SESSION_DIR", filepath.Join(dir, "absent-pi"))
	t.Setenv("WAVETERM_AI_SESSIONS_INDEX", filepath.Join(dir, "index.json"))
	t.Setenv("WAVETERM_AI_SESSIONS_META", filepath.Join(dir, "meta.json"))
	t.Setenv("WAVETERM_AI_SESSIONS_SQLITE_INDEX", filepath.Join(dir, "index-v2.sqlite"))

	sessionDir := filepath.Join(codexHome, "sessions")
	if err := os.MkdirAll(sessionDir, 0o700); err != nil {
		t.Fatal(err)
	}
	sessions := []struct {
		id   string
		t0   string
		t1   string
		text string
	}{
		{"tsunit1", "2026-12-10T12:00:00Z", "2026-12-10T12:01:00Z", "first request of tsunit1"},
		{"tsunit2", "2026-12-15T12:00:00Z", "2026-12-15T12:01:00Z", "first request of tsunit2"},
	}
	for _, s := range sessions {
		sessionPath := filepath.Join(sessionDir, fmt.Sprintf("rollout-2026-06-16T00-00-00-%s.jsonl", s.id))
		content := `{"timestamp":"` + s.t0 + `","type":"session_meta","payload":{"id":"` + s.id + `","cwd":"/tmp/tsunit"}}` + "\n" +
			`{"timestamp":"` + s.t1 + `","type":"response_item","payload":{"type":"message","role":"user","content":"` + s.text + `"}}` + "\n"
		if err := os.WriteFile(sessionPath, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// tsunitRecordAsMap 把一条记录 marshal 成 map，避免引用尚不存在的字段符号。
func tsunitRecordAsMap(t *testing.T, rec wshrpc.SessionLiveRecord) map[string]any {
	t.Helper()
	raw, err := json.Marshal(rec)
	if err != nil {
		t.Fatalf("marshal record: %v", err)
	}
	var obj map[string]any
	if err := json.Unmarshal(raw, &obj); err != nil {
		t.Fatalf("unmarshal record: %v", err)
	}
	return obj
}

func tsunitParseISOMillis(t *testing.T, raw any, field string) int64 {
	t.Helper()
	s, ok := raw.(string)
	if !ok {
		t.Fatalf("record.%s is not a string: %#v (want ISO 8601 with timezone)", field, raw)
	}
	parsed, err := time.Parse(time.RFC3339, s)
	if err != nil {
		t.Fatalf("record.%s = %q is not ISO 8601 with timezone: %v", field, s, err)
	}
	return parsed.UnixMilli()
}

// TestBuildSessionListTimestampsJSON 锁契约①②：createdAt/updatedAt 落 JSON
// 且与 sqlite epoch 毫秒一致；sessionkey 保留且等于 ai_sessions.key。
func TestBuildSessionListTimestampsJSON(t *testing.T) {
	tsunitSetup(t)
	ctx := context.Background()

	res, err := BuildSessionList(ctx, wshrpc.SessionListRequest{Limit: 10})
	if err != nil {
		t.Fatalf("BuildSessionList: %v", err)
	}
	if len(res.Records) != 2 {
		t.Fatalf("BuildSessionList returned %d records, want 2 seeded codex sessions (isolation leak?)", len(res.Records))
	}

	expected := map[string][2]int64{
		"tsunit1": {
			time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC).UnixMilli(),
			time.Date(2026, 12, 10, 12, 1, 0, 0, time.UTC).UnixMilli(),
		},
		"tsunit2": {
			time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC).UnixMilli(),
			time.Date(2026, 12, 15, 12, 1, 0, 0, time.UTC).UnixMilli(),
		},
	}

	bySessionID := map[string]map[string]any{}
	for _, rec := range res.Records {
		obj := tsunitRecordAsMap(t, rec)
		bySessionID[rec.SessionId] = obj

		// 契约①：createdAt/updatedAt 必须存在且为 ISO 8601 带时区（改前缺失，必红）。
		rawCreated, hasCreated := obj["createdAt"]
		if !hasCreated {
			t.Fatalf("record for %s has no createdAt field; --json must carry ISO 8601 timestamps (json=%v)", rec.SessionId, obj)
		}
		rawUpdated, hasUpdated := obj["updatedAt"]
		if !hasUpdated {
			t.Fatalf("record for %s has no updatedAt field; --json must carry ISO 8601 timestamps (json=%v)", rec.SessionId, obj)
		}

		// 契约②：sessionkey 保留（兼容第一），值与索引库 ai_sessions.key 一致。
		sessionKey, _ := obj["sessionkey"].(string)
		if sessionKey == "" {
			t.Fatalf("record for %s lost its sessionkey field (compat break): %v", rec.SessionId, obj)
		}
		wantKey := aisessions.StableKey(rec.Provider, rec.SessionId, sessionKey[len(rec.Provider)+len(rec.SessionId)+2:])
		if sessionKey != wantKey {
			t.Fatalf("sessionkey %q does not match StableKey %q (ai_sessions.key mapping)", sessionKey, wantKey)
		}

		want, ok := expected[rec.SessionId]
		if !ok {
			t.Fatalf("unexpected session %q in list (isolation leak?)", rec.SessionId)
		}
		if got := tsunitParseISOMillis(t, rawCreated, "createdAt"); got != want[0] {
			t.Fatalf("record for %s createdAt = %d ms, want sqlite created_at %d ms", rec.SessionId, got, want[0])
		}
		if got := tsunitParseISOMillis(t, rawUpdated, "updatedAt"); got != want[1] {
			t.Fatalf("record for %s updatedAt = %d ms, want sqlite updated_at %d ms", rec.SessionId, got, want[1])
		}
	}
	if _, ok := bySessionID["tsunit1"]; !ok {
		t.Fatal("seeded session tsunit1 missing from list")
	}
	if _, ok := bySessionID["tsunit2"]; !ok {
		t.Fatal("seeded session tsunit2 missing from list")
	}
}

// TestApplySummaryTimestampFields 锁 applySummary（session get / BuildSessionList
// 共用缝隙）的填充语义：epoch 毫秒 → ISO 8601 带时区；未知时间戳为空。
func TestApplySummaryTimestampFields(t *testing.T) {
	created := time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC).UnixMilli()
	updated := time.Date(2026, 12, 10, 12, 1, 0, 0, time.UTC).UnixMilli()

	rec := wshrpc.SessionLiveRecord{}
	applySummary(&rec, aisessions.SessionSummary{
		Key:       "codex:tsunit1:/tmp/tsunit1.jsonl",
		ID:        "tsunit1",
		Source:    aisessions.SourceCodex,
		CreatedAt: created,
		UpdatedAt: updated,
	})
	parsedCreated, err := time.Parse(time.RFC3339, rec.CreatedAt)
	if err != nil {
		t.Fatalf("CreatedAt %q is not ISO 8601 with timezone: %v", rec.CreatedAt, err)
	}
	if parsedCreated.UnixMilli() != created {
		t.Fatalf("CreatedAt round-trips to %d ms, want %d ms", parsedCreated.UnixMilli(), created)
	}
	parsedUpdated, err := time.Parse(time.RFC3339, rec.UpdatedAt)
	if err != nil {
		t.Fatalf("UpdatedAt %q is not ISO 8601 with timezone: %v", rec.UpdatedAt, err)
	}
	if parsedUpdated.UnixMilli() != updated {
		t.Fatalf("UpdatedAt round-trips to %d ms, want %d ms", parsedUpdated.UnixMilli(), updated)
	}

	// 未知时间戳（<=0）输出空串，不输出 1970-01-01。
	empty := wshrpc.SessionLiveRecord{}
	applySummary(&empty, aisessions.SessionSummary{
		Key: "codex:tsunit-none:/tmp/tsunit-none.jsonl", ID: "tsunit-none", Source: aisessions.SourceCodex,
	})
	if empty.CreatedAt != "" || empty.UpdatedAt != "" {
		t.Fatalf("unknown timestamps must stay empty, got createdAt=%q updatedAt=%q", empty.CreatedAt, empty.UpdatedAt)
	}
}

// TestBuildSessionListTimestampQuery 通过真实 BuildSessionList（manager 路径）
// 验证 --query 的 ISO/epoch 双轨等价（详见 pkg/aisessions 的查询契约）。
func TestBuildSessionListTimestampQuery(t *testing.T) {
	tsunitSetup(t)
	ctx := context.Background()

	isoRes, err := BuildSessionList(ctx, wshrpc.SessionListRequest{Query: "2026-12-10", Limit: 10})
	if err != nil {
		t.Fatalf("BuildSessionList(iso query): %v", err)
	}
	if len(isoRes.Records) != 1 || isoRes.Records[0].SessionId != "tsunit1" {
		t.Fatalf("query \"2026-12-10\" returned %d records, want exactly tsunit1 (ISO prefix silently returning 0 rows is the #20 bug)", len(isoRes.Records))
	}

	epochPrefix := fmt.Sprintf("%d", time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC).UnixMilli())[:10]
	epochRes, err := BuildSessionList(ctx, wshrpc.SessionListRequest{Query: epochPrefix, Limit: 10})
	if err != nil {
		t.Fatalf("BuildSessionList(epoch query): %v", err)
	}
	if len(epochRes.Records) != 1 || epochRes.Records[0].SessionId != "tsunit1" {
		t.Fatalf("query %q returned %d records, want the same single row as the ISO prefix (dual-track equivalence)", epochPrefix, len(epochRes.Records))
	}
}
