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

func TestAssociationCardsEnterAllowlistAndMarkUnreadAnswer(t *testing.T) {
	evidence := newSessionEvidence()
	evidence.IngestResult(agenttools.ToolWikiReadPage, &types.ToolResult{
		Success: true,
		Output:  associationWikiPageOutput(),
	})

	require.True(t, evidence.HasKnowledgeID(assocWuDocID))
	require.True(t, evidence.HasKnowledgeID(assocTaoDocID))
	require.False(t, evidence.HasKnowledgeID(assocKBID))
	require.False(t, evidence.HasKnowledgeID(assocRecentGreekID))
	require.False(t, evidence.HasKnowledgeID(assocRecentFedID))

	unseen := "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
	evidence.IngestResult(agenttools.ToolWikiReadSourceDoc, &types.ToolResult{
		Success: false,
		Error:   "wiki_read_source_doc refused: " + unseen + " has not appeared in this session's tool results.",
		Output:  "Error: wiki_read_source_doc refused: " + unseen + " has not appeared in this session's tool results.",
	})
	evidence.IngestHistoryMessage(agenttools.ToolWikiReadSourceDoc,
		"Error: wiki_read_source_doc refused: "+unseen+" has not appeared in this session's tool results.")
	require.False(t, evidence.HasKnowledgeID(unseen))

	named := "「S-04 局部优化与整体优化冲突」之下，T10 与 S16 的卡片主张解释了部门 KPI 达标同时整体交付效率下降。" +
		`<kb doc="联邦党人文集" chunk_id="not-a-card-chunk" />`
	require.ElementsMatch(t, []string{assocWuDocID, assocTaoDocID}, evidence.PendingSourceReads(named))
	final := evidence.FinalizeAnswer(named)
	require.Contains(t, final, agenttools.AssociationExcerptMarker)
	require.NotContains(t, final, "not-a-card-chunk")
	require.Equal(t, 1, strings.Count(final, agenttools.AssociationExcerptMarker))

	mechanismOnly := "只讨论「S-04 局部优化与整体优化冲突」，不点名具体卡片。"
	require.NotContains(t, evidence.FinalizeAnswer(mechanismOnly), "association-excerpt")

	spaced := "《吴伯凡·伯凡·日知录》T10「KPI 的合成谬误」"
	spacedFinal := evidence.FinalizeAnswer(spaced)
	require.Contains(t, spacedFinal, agenttools.AssociationExcerptMarker)

	evidence.IngestResult(agenttools.ToolWikiReadSourceDoc, &types.ToolResult{
		Success: true,
		Output:  `<source_document knowledge_id="` + assocWuDocID + `"></source_document>`,
		Data: map[string]interface{}{
			"knowledge_id": assocWuDocID,
			"chunks": []map[string]interface{}{
				{"chunk_id": "wu-chunk", "knowledge_id": assocWuDocID, "content": "KPI 的合成谬误"},
			},
		},
	})
	evidence.IngestResult(agenttools.ToolWikiReadSourceDoc, &types.ToolResult{
		Success: true,
		Data: map[string]interface{}{
			"knowledge_id": assocTaoDocID,
			"chunks": []map[string]interface{}{
				{"chunk_id": "tao-chunk", "knowledge_id": assocTaoDocID, "content": "数字化转型"},
			},
		},
	})
	read := evidence.FinalizeAnswer("T10 与 S16 已对照原文。")
	require.NotContains(t, read, "association-excerpt")
}
