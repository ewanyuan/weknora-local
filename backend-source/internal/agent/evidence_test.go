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

func TestSharedCardCodeMarksOnlyTheNamedSource(t *testing.T) {
	evidence := newSessionEvidence()
	evidence.IngestResult(agenttools.ToolWikiReadPage, &types.ToolResult{
		Success: true,
		Output:  sharedCodeWikiPage(),
	})

	wu := "吴伯凡 T10 把部门 KPI 当成了整体。"
	require.Equal(t, []string{"wu-doc"}, evidence.PendingSourceReads(wu))
	wuFinal := evidence.FinalizeAnswer(wu)
	require.Contains(t, wuFinal, "吴伯凡 T10")
	require.Equal(t, 1, strings.Count(wuFinal, agenttools.AssociationExcerptMarker))

	byName := "问题在于「KPI的合成谬误」。"
	require.Equal(t, []string{"wu-doc"}, evidence.PendingSourceReads(byName))
	require.Contains(t, evidence.FinalizeAnswer(byName), agenttools.AssociationExcerptMarker)

	liu := "《刘嘉·统计学20讲》T10 讲的是抽样。"
	require.Equal(t, []string{"liu-doc"}, evidence.PendingSourceReads(liu))
	require.Contains(t, evidence.FinalizeAnswer(liu), agenttools.AssociationExcerptMarker)

	// Reading the other book's T10 does not cover the card the answer named.
	ingestReadSource(evidence, "liu-doc", "liu-chunk", "抽样分布描述的是样本统计量。")
	require.Equal(t, []string{"wu-doc"}, evidence.PendingSourceReads(wu))
	require.Contains(t, evidence.FinalizeAnswer(wu), agenttools.AssociationExcerptMarker)

	bare := "卡片 T10 出现了很多次。"
	require.Empty(t, evidence.PendingSourceReads(bare))
	require.NotContains(t, evidence.FinalizeAnswer(bare), "association-excerpt")

	pageOnly := "世界知识机制关联表汇总了这些机制，不点名具体卡片。"
	require.Empty(t, evidence.PendingSourceReads(pageOnly))
	require.NotContains(t, evidence.FinalizeAnswer(pageOnly), "association-excerpt")

	chaos := "《失控》T1 不是这道题的材料。"
	require.Equal(t, []string{"chaos-doc"}, evidence.PendingSourceReads(chaos))
	require.Contains(t, evidence.FinalizeAnswer(chaos), agenttools.AssociationExcerptMarker)

	ingestReadSource(evidence, "wu-doc", "wu-chunk", "KPI 的合成谬误是把局部指标当成了整体。")
	ingestReadSource(evidence, "tao-doc", "tao-chunk", "数字化转型要看端到端，而不是部门 KPI。")

	named := "《吴伯凡·伯凡·日知录》T10 与 S16 已经对照原文。"
	require.Empty(t, evidence.PendingSourceReads(named))
	namedFinal := evidence.FinalizeAnswer(named)
	require.Contains(t, namedFinal, "《吴伯凡·伯凡·日知录》T10")
	require.NotContains(t, namedFinal, "association-excerpt")

	spacedName := "结论见「KPI 的合成谬误」。"
	require.Empty(t, evidence.PendingSourceReads(spacedName))
	require.NotContains(t, evidence.FinalizeAnswer(spacedName), "association-excerpt")

	// A distinctly named card whose source is still unread keeps the marker.
	require.Equal(t, []string{"chaos-doc"}, evidence.PendingSourceReads(chaos))
	require.Contains(t, evidence.FinalizeAnswer(chaos), agenttools.AssociationExcerptMarker)

	require.Empty(t, evidence.PendingSourceReads(liu))
	require.NotContains(t, evidence.FinalizeAnswer(liu), "association-excerpt")
}

func sharedCodeWikiPage() string {
	const page = "世界知识机制关联表"
	return `<wiki_page>
<metadata>
<link>[[world-assoc|` + page + `]]</link>
</metadata>
<sources>
<source knowledge_id="wu-doc">` + assocWuTitle + `</source>
<source knowledge_id="liu-doc">《刘嘉·统计学20讲》T10</source>
<source knowledge_id="tao-doc">` + assocTaoTitle + `</source>
<source knowledge_id="chaos-doc">《失控》T1</source>
</sources>
</wiki_page>`
}

func ingestReadSource(evidence *sessionEvidence, knowledgeID, chunkID, body string) {
	evidence.IngestResult(agenttools.ToolWikiReadSourceDoc, &types.ToolResult{
		Success: true,
		Data: map[string]interface{}{
			"knowledge_id": knowledgeID,
			"chunks": []map[string]interface{}{
				{"chunk_id": chunkID, "knowledge_id": knowledgeID, "content": body},
			},
		},
	})
}
