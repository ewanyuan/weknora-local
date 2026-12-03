package agent

import (
	"context"
	"strings"
	"testing"

	agenttools "github.com/Tencent/WeKnora/internal/agent/tools"
	"github.com/Tencent/WeKnora/internal/event"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/stretchr/testify/require"
)

const (
	assocKBID          = "297eacef-e1c9-434b-9fca-30b0659fc590"
	assocWuDocID       = "8c45777a-1059-4011-8ece-6c762579407e"
	assocTaoDocID      = "5b1763b7-e4b6-4755-a690-ef7822c44e73"
	assocRecentGreekID = "0fbf3785-a183-4a3c-8099-1d5853cf7929"
	assocRecentFedID   = "da3142d7-6088-4611-b621-a89b7c8d663f"
	assocWuTitle       = "《吴伯凡·伯凡·日知录》T10「KPI的合成谬误」"
	assocTaoTitle      = "《陶景文·华为·数字化转型必修课》S16"
	assocPageTitle     = "机制关联记录：S-04 局部优化与整体优化冲突"
)

func associationWikiPageOutput() string {
	body := strings.Join([]string{
		"知识库 " + assocKBID + " 不是来源文档。",
		"近期文档 " + assocRecentGreekID + "《伯罗奔尼撒战争史》与 " + assocRecentFedID + "《联邦党人文集》不能当成卡片来源。",
		"| 机制 | 对象 ID | 证据栏 |",
		"| S-04 局部优化与整体优化冲突 | " + assocWuDocID + "__T10__001 | " + assocWuTitle + " |",
		"| S-04 局部优化与整体优化冲突 | " + assocTaoDocID + "__S16__001 | " + assocTaoTitle + " |",
	}, "\n")
	return `<wiki_page>
<metadata>
<knowledge_base_id>` + assocKBID + `</knowledge_base_id>
<link>[[mech-assoc-s04|` + assocPageTitle + `]]</link>
<type>concept</type>
</metadata>
<sources>
<source knowledge_id="` + assocWuDocID + `">` + assocWuTitle + `</source>
<source knowledge_id="` + assocTaoDocID + `">` + assocTaoTitle + `</source>
</sources>
<content>
` + body + `
</content>
</wiki_page>`
}

func TestWikiReadSourceDocStillRefusesRecentDocumentsAndKnowledgeBase(t *testing.T) {
	engine := newTestEngine(t, &mockChat{})
	engine.toolRegistry = agenttools.NewToolRegistry()
	tool := newCountingTool(agenttools.ToolWikiReadSourceDoc)
	engine.toolRegistry.RegisterTool(tool)
	engine.modelContext.RegisterDocument(assocRecentGreekID)
	engine.modelContext.RegisterDocument(assocRecentFedID)
	engine.evidence.IngestResult(agenttools.ToolWikiReadPage, &types.ToolResult{
		Success: true,
		Output:  associationWikiPageOutput(),
	})

	refused := func(id string) {
		t.Helper()
		before := tool.calls
		result := engine.runToolCall(context.Background(), types.LLMToolCall{
			ID:       "call-" + id,
			Function: types.FunctionCall{Name: tool.Name(), Arguments: `{"knowledge_id":"` + id + `"}`},
		}, 0, 0, 1, "session", "message")
		require.Equal(t, before, tool.calls, id)
		require.NotNil(t, result.Result)
		require.False(t, result.Result.Success)
		require.Contains(t, result.Result.Error, "has not appeared")
		require.False(t, engine.evidence.HasKnowledgeID(id))
	}
	refused(assocRecentGreekID)
	refused(assocRecentFedID)
	refused(assocKBID)

	unseen := "bbbbbbbb-cccc-dddd-eeee-ffffffffffff"
	engine.evidence.IngestResult(agenttools.ToolWikiReadSourceDoc, &types.ToolResult{
		Success: false,
		Error:   "wiki_read_source_doc refused: " + unseen + " has not appeared in this session's tool results.",
	})
	refused(unseen)

	allowed := engine.runToolCall(context.Background(), types.LLMToolCall{
		ID:       "call-wu",
		Function: types.FunctionCall{Name: tool.Name(), Arguments: `{"knowledge_id":"` + assocWuDocID + `"}`},
	}, 0, 0, 1, "session", "message")
	require.Equal(t, 1, tool.calls)
	require.NotNil(t, allowed.Result)
	require.True(t, allowed.Result.Success)
}

func TestStreamFinalAnswerEmitsAssociationExcerptMarker(t *testing.T) {
	answer := "「S-04 局部优化与整体优化冲突」说明局部 KPI 与整体交付的冲突。卡片 T10 与 S16 都只来自关联记录。"
	mock := &mockChat{responses: []mockResponse{{chunks: []types.StreamResponse{
		{ResponseType: types.ResponseTypeAnswer, Content: answer, Done: false},
		{ResponseType: types.ResponseTypeAnswer, Done: true},
	}}}}
	engine := newTestEngine(t, mock)
	engine.evidence.IngestResult(agenttools.ToolWikiReadPage, &types.ToolResult{
		Success: true,
		Output:  associationWikiPageOutput(),
	})

	var events []event.AgentFinalAnswerData
	engine.eventBus.On(event.EventAgentFinalAnswer, func(_ context.Context, evt event.Event) error {
		data, ok := evt.Data.(event.AgentFinalAnswerData)
		require.True(t, ok)
		events = append(events, data)
		return nil
	})

	state := &types.AgentState{}
	err := engine.streamFinalAnswerToEventBus(context.Background(), "部门 KPI 达标但整体交付效率下降的机制是什么", state, "sess-1")
	require.NoError(t, err)
	require.Contains(t, state.FinalAnswer, agenttools.AssociationExcerptMarker)
	require.Equal(t, 1, strings.Count(state.FinalAnswer, agenttools.AssociationExcerptMarker))

	var streamed strings.Builder
	sawMarker := false
	for _, evt := range events {
		streamed.WriteString(evt.Content)
		if strings.Contains(evt.Content, agenttools.AssociationExcerptMarker) {
			sawMarker = true
			require.False(t, evt.Done)
		}
	}
	require.True(t, sawMarker, "event stream = %#v", events)
	require.Contains(t, streamed.String(), agenttools.AssociationExcerptMarker)
	require.True(t, events[len(events)-1].Done)
}
