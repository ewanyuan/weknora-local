package agent

import (
	"strings"
	"testing"

	agenttools "github.com/Tencent/WeKnora/internal/agent/tools"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/stretchr/testify/require"
)

func TestFinalizeAnswerKeepsCitationWhenCardSourceWasRead(t *testing.T) {
	evidence := newSessionEvidence()
	evidence.IngestResult(agenttools.ToolWikiReadPage, &types.ToolResult{
		Success: true,
		Output:  `<wiki_page><link>[[entity/wu|吴伯凡 T10]]</link><sources><source knowledge_id="card-src">原文</source></sources></wiki_page>`,
	})
	evidence.IngestResult(agenttools.ToolWikiReadSourceDoc, &types.ToolResult{
		Success: true,
		Data: map[string]interface{}{
			"knowledge_id": "card-src",
			"chunks": []map[string]interface{}{
				{"chunk_id": "card-chunk", "knowledge_id": "card-src", "content": "时滞让结果晚到"},
			},
		},
	})

	answer := `吴伯凡 T10 <kb doc="原文" chunk_id="card-chunk" />`
	require.Empty(t, evidence.PendingSourceReads(answer))
	final := evidence.FinalizeAnswer(answer)
	require.Contains(t, final, `chunk_id="card-chunk"`)
	require.NotContains(t, final, "association-excerpt")
	require.True(t, evidence.AllowChunk("card-chunk"))
	require.False(t, evidence.AllowChunk("other-chunk"))
}

func TestFinalizeAnswerMarksUnreadCardAndDropsUnrelatedCitation(t *testing.T) {
	evidence := newSessionEvidence()
	evidence.IngestResult(agenttools.ToolWikiReadPage, &types.ToolResult{
		Success: true,
		Output:  `<wiki_page><link>[[entity/wu|吴伯凡 T10]]</link><sources><source knowledge_id="card-src">原文</source></sources></wiki_page>`,
	})
	evidence.IngestResult(agenttools.ToolWikiReadSourceDoc, &types.ToolResult{
		Success: true,
		Data: map[string]interface{}{
			"knowledge_id": "other-doc",
			"chunks": []map[string]interface{}{
				{"chunk_id": "other-chunk", "knowledge_id": "other-doc", "content": "unrelated"},
			},
		},
	})

	answer := `吴伯凡 T10 <kb doc="Ethics" chunk_id="other-chunk" />`
	require.Equal(t, []string{"card-src"}, evidence.PendingSourceReads(answer))
	final := evidence.FinalizeAnswer(answer)
	require.NotContains(t, final, "other-chunk")
	require.True(t, strings.Contains(final, agenttools.AssociationExcerptMarker))
	require.False(t, evidence.HasKnowledgeID("recent-only"))
	require.True(t, evidence.HasKnowledgeID("card-src"))
}
