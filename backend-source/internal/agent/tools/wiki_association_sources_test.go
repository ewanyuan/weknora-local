package tools

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/Tencent/WeKnora/internal/types"
)

const (
	assocKBID        = "297eacef-e1c9-434b-9fca-30b0659fc590"
	assocWuDoc       = "8c45777a-1059-4011-8ece-6c762579407e"
	assocTaoDoc      = "5b1763b7-e4b6-4755-a690-ef7822c44e73"
	assocRecentGreek = "0fbf3785-a183-4a3c-8099-1d5853cf7929"
	assocRecentFed   = "da3142d7-6088-4611-b621-a89b7c8d663f"
	assocWuTitle     = "《吴伯凡·伯凡·日知录》T10「KPI的合成谬误」"
	assocTaoTitle    = "《陶景文·华为·数字化转型必修课》S16"
	assocPageTitle   = "机制关联记录：S-04 局部优化与整体优化冲突"
)

func associationRecordBody() string {
	return strings.Join([]string{
		"知识库 " + assocKBID + " 不是来源文档。",
		"近期文档 " + assocRecentGreek + "《伯罗奔尼撒战争史》与 " + assocRecentFed + "《联邦党人文集》不能当成卡片来源。",
		"散文里的裸 UUID 11111111-2222-3333-4444-555555555555 也不能。",
		"残缺对象 ID 8c45777a-1059-4011-8ece-6c762579407__T10__001 不能。",
		"",
		"| 机制 | 对象 ID | 证据栏 |",
		"| --- | --- | --- |",
		"| S-04 局部优化与整体优化冲突 | " + assocWuDoc + "__T10__001 | " + assocWuTitle + " |",
		"| S-04 局部优化与整体优化冲突 | " + assocTaoDoc + "__S16__001 | " + assocTaoTitle + " |",
		"",
		strings.Repeat("填充", 200),
		"BODY_SENTINEL_NOT_IN_SNIPPET",
	}, "\n")
}

func associationRecordPage() *types.WikiPage {
	return &types.WikiPage{
		KnowledgeBaseID: assocKBID,
		Slug:            "mech-assoc-s04",
		Title:           assocPageTitle,
		PageType:        types.WikiPageTypeConcept,
		Summary:         "S-04 局部优化与整体优化冲突",
		Content:         associationRecordBody(),
	}
}

func TestAssociationRecordReadPageEmitsCardSourceTags(t *testing.T) {
	page := associationRecordPage()
	service := &fakeWikiPageService{pages: map[string]*types.WikiPage{
		wikiPageKey(assocKBID, page.Slug): page,
	}}
	tool := NewWikiReadPageTool(service, nil, NewWikiScopesFromKBIDs([]string{assocKBID}), NewWikiRouteResolver())
	args, err := json.Marshal(map[string]any{"slugs": []string{page.Slug}})
	if err != nil {
		t.Fatal(err)
	}
	result, err := tool.Execute(context.Background(), args)
	if err != nil {
		t.Fatal(err)
	}
	if result == nil || !result.Success {
		t.Fatalf("read page failed: %#v", result)
	}
	assertAssociationSourceOutput(t, result.Output, true)
}

func TestAssociationRecordSearchEmitsCardSourceTagsWithoutTheBody(t *testing.T) {
	page := associationRecordPage()
	service := &fakeWikiPageService{searchResults: map[string][]*types.WikiPage{
		assocKBID: {page},
	}}
	tool := NewWikiSearchTool(service, nil, NewWikiScopesFromKBIDs([]string{assocKBID}), NewWikiRouteResolver())
	args, err := json.Marshal(map[string]any{"queries": []string{"T10"}})
	if err != nil {
		t.Fatal(err)
	}
	result, err := tool.Execute(context.Background(), args)
	if err != nil {
		t.Fatal(err)
	}
	if result == nil || !result.Success {
		t.Fatalf("search failed: %#v", result)
	}
	assertAssociationSourceOutput(t, result.Output, false)
	if strings.Contains(result.Output, "BODY_SENTINEL_NOT_IN_SNIPPET") {
		t.Fatal("search hit must not dump the page body")
	}
}

func TestAssociationSourceTagsKeepExistingSourceRefs(t *testing.T) {
	page := associationRecordPage()
	page.SourceRefs = types.StringArray{assocWuDoc + "|已有来源", "doc-existing|已有文档"}
	tags := wikiSourceTags(page.SourceRefs, page.Content)
	joined := strings.Join(tags, "\n")
	if strings.Count(joined, `knowledge_id="`+assocWuDoc+`"`) != 1 {
		t.Fatalf("existing source ref was duplicated or dropped: %s", joined)
	}
	if !strings.Contains(joined, `knowledge_id="`+assocWuDoc+`">已有来源</source>`) {
		t.Fatalf("stored source ref title was overwritten: %s", joined)
	}
	if !strings.Contains(joined, `knowledge_id="`+assocTaoDoc+`">`+assocTaoTitle+`</source>`) {
		t.Fatalf("object id missing from tags: %s", joined)
	}
	if !strings.Contains(joined, `knowledge_id="doc-existing">已有文档</source>`) {
		t.Fatalf("unrelated stored ref was dropped: %s", joined)
	}
}

func assertAssociationSourceOutput(t *testing.T, output string, expectBody bool) {
	t.Helper()
	for _, id := range []string{assocWuDoc, assocTaoDoc} {
		if !strings.Contains(output, `<source knowledge_id="`+id+`">`) {
			t.Fatalf("output missing source tag for %s:\n%s", id, output)
		}
	}
	if !strings.Contains(output, assocWuTitle) || !strings.Contains(output, assocTaoTitle) {
		t.Fatalf("output missing evidence-column titles:\n%s", output)
	}
	if !strings.Contains(output, "<knowledge_base_id>"+assocKBID+"</knowledge_base_id>") {
		t.Fatalf("knowledge base id should stay labeled as a knowledge base:\n%s", output)
	}
	for _, banned := range []string{assocKBID, assocRecentGreek, assocRecentFed, "11111111-2222-3333-4444-555555555555"} {
		if strings.Contains(output, `knowledge_id="`+banned+`"`) {
			t.Fatalf("non-card id %s was labeled as a source document:\n%s", banned, output)
		}
	}
	if strings.Contains(output, "8c45777a-1059-4011-8ece-6c762579407__T10__001") &&
		strings.Contains(output, `knowledge_id="8c45777a-1059-4011-8ece-6c762579407"`) {
		t.Fatal("malformed object id was labeled as a source document")
	}
	if expectBody && !strings.Contains(output, "BODY_SENTINEL_NOT_IN_SNIPPET") {
		t.Fatal("read page should still include the page body")
	}

	ids := KnowledgeIDsFromText(output)
	if !containsString(ids, assocWuDoc) || !containsString(ids, assocTaoDoc) {
		t.Fatalf("labeled card ids = %#v", ids)
	}
	for _, banned := range []string{assocKBID, assocRecentGreek, assocRecentFed, "11111111-2222-3333-4444-555555555555"} {
		if containsString(ids, banned) {
			t.Fatalf("parser admitted %s from tool output: %#v", banned, ids)
		}
	}

	cards := SourceCardsFromText(output)
	if len(cards) != 2 {
		t.Fatalf("cards = %#v", cards)
	}
	byID := map[string]SourceCard{}
	for _, card := range cards {
		if len(card.SourceKnowledgeIDs) != 1 {
			t.Fatalf("card should name one document: %#v", card)
		}
		byID[card.SourceKnowledgeIDs[0]] = card
		if card.Title == assocPageTitle {
			t.Fatalf("card title fell back to the shared page title: %#v", card)
		}
		if card.PageTitle != assocPageTitle {
			t.Fatalf("page title = %q", card.PageTitle)
		}
	}
	if byID[assocWuDoc].Title != assocWuTitle || byID[assocTaoDoc].Title != assocTaoTitle {
		t.Fatalf("card titles = %#v", cards)
	}

	named := "部门 KPI 达标但整体交付效率下降。机制是「S-04 局部优化与整体优化冲突」。卡片 T10 与 S16。"
	used := SelectUsedSourceCards(cards, named)
	if len(used) != 2 {
		t.Fatalf("T10/S16 answer should select both cards, got %#v", used)
	}
	mechanismOnly := "只讨论「S-04 局部优化与整体优化冲突」，不点名具体卡片。"
	if got := SelectUsedSourceCards(cards, mechanismOnly); len(got) != 0 {
		t.Fatalf("mechanism name alone must not select every card, got %#v", got)
	}
	spaced := "依据《吴伯凡·伯凡·日知录》T10「KPI 的合成谬误」，没有提到另一张卡。"
	used = SelectUsedSourceCards(cards, spaced)
	if len(used) != 1 || used[0].SourceKnowledgeIDs[0] != assocWuDoc {
		t.Fatalf("spaced T10 title should select only the Wu card, got %#v", used)
	}

	preserved := PreservedRetrievalIdentifiers(output)
	restored := SourceCardsFromText(preserved)
	if len(restored) != 2 {
		t.Fatalf("preserved history lost a card: %q -> %#v", preserved, restored)
	}
	if got := SelectUsedSourceCards(restored, named); len(got) != 2 {
		t.Fatalf("restored cards were not selectable: %#v", got)
	}
}

func containsString(values []string, want string) bool {
	for _, value := range values {
		if value == want {
			return true
		}
	}
	return false
}

func TestKnowledgeIDsIgnoreKnowledgeBaseElement(t *testing.T) {
	text := "裸 UUID " + assocWuDoc + " 与 <knowledge_base_id>" + assocKBID + "</knowledge_base_id> 都不算。" +
		`<source knowledge_id="` + assocTaoDoc + `">` + assocTaoTitle + `</source>`
	ids := KnowledgeIDsFromText(text)
	if len(ids) != 1 || ids[0] != assocTaoDoc {
		t.Fatalf("ids = %#v", ids)
	}
}
