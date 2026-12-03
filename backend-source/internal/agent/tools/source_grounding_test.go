package tools

import (
	"strings"
	"testing"

	"github.com/Tencent/WeKnora/internal/types"
)

func TestFormatWikiSourceDocHistoryKeepsChunkIDsAndBodies(t *testing.T) {
	result := &types.ToolResult{
		Success: true,
		Output:  "Listed 2/2 chunks from 吴伯凡原文 (content omitted from history)",
		Data: map[string]interface{}{
			"display_type":    "knowledge_chunks_list",
			"knowledge_id":    "doc-1",
			"knowledge_title": "吴伯凡原文",
			"fetched_chunks":  2,
			"total_chunks":    2,
			"chunks": []map[string]interface{}{
				{"chunk_id": "chunk-a", "chunk_index": 1, "knowledge_id": "doc-1", "content": "时滞让结果晚到"},
				{"chunk_id": "chunk-b", "chunk_index": 2, "knowledge_id": "doc-1", "content": "约束会转移到别处"},
			},
		},
	}

	history := FormatWikiSourceDocHistory(result)
	if !strings.Contains(history, "chunk-a") || !strings.Contains(history, "chunk-b") {
		t.Fatalf("history must list returned chunk ids, got %q", history)
	}
	if !strings.Contains(history, "时滞让结果晚到") || !strings.Contains(history, "约束会转移到别处") {
		t.Fatalf("history must keep chunk bodies, got %q", history)
	}
	if strings.TrimSpace(history) == "Listed 2/2 chunks from 吴伯凡原文 (content omitted from history)" {
		t.Fatal("history must not be only the omitted-content line")
	}

	compacted := CompactToolOutputForHistory(ToolWikiReadSourceDoc, result)
	if !strings.Contains(compacted, "chunk_ids:") || !strings.Contains(compacted, "chunk-a") {
		t.Fatalf("compacted history must keep chunk ids, got %q", compacted)
	}
	if !strings.Contains(compacted, "时滞让结果晚到") {
		t.Fatalf("compacted history must keep chunk body, got %q", compacted)
	}
}

func TestSanitizeAgentStepsForStorageKeepsSourceDocChunks(t *testing.T) {
	steps := []types.AgentStep{{
		ToolCalls: []types.ToolCall{{
			Name: ToolWikiReadSourceDoc,
			Result: &types.ToolResult{
				Success: true,
				Output:  strings.Repeat("x", 10000),
				Data: map[string]interface{}{
					"display_type":    "knowledge_chunks_list",
					"knowledge_id":    "doc-1",
					"knowledge_title": "吴伯凡原文",
					"fetched_chunks":  1,
					"total_chunks":    1,
					"chunks": []map[string]interface{}{
						{"chunk_id": "chunk-a", "content": "时滞让结果晚到"},
					},
				},
			},
		}},
	}}

	sanitized := SanitizeAgentStepsForStorage(steps)
	got := sanitized[0].ToolCalls[0].Result
	if !strings.Contains(got.Output, "chunk-a") || !strings.Contains(got.Output, "时滞让结果晚到") {
		t.Fatalf("archive output dropped the returned chunk, got %q", got.Output)
	}
	if strings.Contains(got.Output, "content omitted from history") && !strings.Contains(got.Output, "chunk-a") {
		t.Fatalf("archive collapsed to an id-less omit line: %q", got.Output)
	}
	chunks, ok := got.Data["chunks"].([]map[string]interface{})
	if !ok || len(chunks) != 1 || chunks[0]["content"] != "时滞让结果晚到" {
		t.Fatalf("archive data must keep chunk body, got %#v", got.Data["chunks"])
	}
	ids, _ := got.Data["chunk_ids"].([]string)
	if len(ids) != 1 || ids[0] != "chunk-a" {
		t.Fatalf("archive data must list chunk ids, got %#v", got.Data["chunk_ids"])
	}
}

func TestKnowledgeIDsIgnoreUnlabeledProse(t *testing.T) {
	text := "The book 3e75f6a4-6f40-43d4-8f67-1326ea99b601 is unrelated. <source knowledge_id=\"doc-real\">Card</source>"
	ids := KnowledgeIDsFromText(text)
	if len(ids) != 1 || ids[0] != "doc-real" {
		t.Fatalf("only labeled knowledge ids count, got %#v", ids)
	}
}

func TestStripKBCitationsDropsUnknownChunkIDs(t *testing.T) {
	text := `claim <kb doc="Book" chunk_id="invented" /> kept <kb doc="Card" chunk_id="real" />`
	got := StripKBCitations(text, func(chunkID string) bool { return chunkID == "real" })
	if strings.Contains(got, "invented") {
		t.Fatalf("invented citation survived: %q", got)
	}
	if !strings.Contains(got, `chunk_id="real"`) {
		t.Fatalf("grounded citation should stay, got %q", got)
	}
}

func TestSourceCardsFromWikiPage(t *testing.T) {
	text := `<wiki_page><metadata><link>[[entity/wu|吴伯凡 T10]]</link></metadata><sources><source knowledge_id="card-src">原文</source></sources></wiki_page>`
	cards := SourceCardsFromText(text)
	if len(cards) != 1 || cards[0].Title != "吴伯凡 T10" || len(cards[0].SourceKnowledgeIDs) != 1 || cards[0].SourceKnowledgeIDs[0] != "card-src" {
		t.Fatalf("card parse = %#v", cards)
	}
	preserved := PreservedRetrievalIdentifiers(text)
	if !strings.Contains(preserved, "card-src") || !strings.Contains(preserved, "吴伯凡 T10") {
		t.Fatalf("redacted history must keep the card and its source, got %q", preserved)
	}
}
