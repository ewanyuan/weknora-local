package tools

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/Tencent/WeKnora/internal/types"
)

// AssociationExcerptMarker is appended when a selected card is used as evidence
// but its own source document was not read. The answer must not be presented
// as a direct source citation in that case.
const AssociationExcerptMarker = "[association-excerpt] 摘自关联记录，未能读取该卡片的来源文档，不作为直接原文引用。"

const sourceDocHistoryBodyRunes = 4000

// SourceCard is a wiki page (or preserved history line) that names its source
// document. Direct evidence for the card has to come from that document.
type SourceCard struct {
	Title              string
	SourceKnowledgeIDs []string
}

// ChunkRecord is one chunk actually present in a tool result.
type ChunkRecord struct {
	ID          string
	Index       int
	Content     string
	KnowledgeID string
}

var (
	attrKnowledgeIDRE = regexp.MustCompile(`(?i)\bknowledge_id\s*=\s*"([^"]+)"`)
	elemKnowledgeIDRE = regexp.MustCompile(`(?is)<knowledge_id>\s*([^<]+?)\s*</knowledge_id>`)
	bareKnowledgeIDRE = regexp.MustCompile(`(?i)\bknowledge_id=([^\s"',<>]+)`)
	attrChunkIDRE     = regexp.MustCompile(`(?i)\bchunk_id\s*=\s*"([^"]+)"`)
	bareChunkIDRE     = regexp.MustCompile(`(?i)\bchunk_id=([^\s"',<>]+)`)
	chunkIDListRE     = regexp.MustCompile(`(?i)\bchunk_ids:\s*([^\n]+)`)
	chunkOpenRE       = regexp.MustCompile(`(?is)<chunk\b[^>]*>`)
	chunkBlockRE      = regexp.MustCompile(`(?is)<chunk\b([^>]*)>(.*?)</chunk>`)
	wikiPageBlockRE   = regexp.MustCompile(`(?is)<wiki_page\b[^>]*>.*?</wiki_page>`)
	linkTitleRE       = regexp.MustCompile(`\[\[([^\]|]+)\|([^\]]+)\]\]`)
	sourceTagRE       = regexp.MustCompile(`(?i)<source\b[^>]*\bknowledge_id\s*=\s*"([^"]+)"`)
	cardLineRE        = regexp.MustCompile(`card "([^"]+)" source_knowledge_id=([^\s]+)`)
	kbCitationRE      = regexp.MustCompile(`(?is)<kb\b[^>]*>`)
)

// IsToolErrorContent reports tool text that echoes an id without returning it.
func IsToolErrorContent(content string) bool {
	s := strings.TrimSpace(content)
	return strings.HasPrefix(s, "Error:") || strings.Contains(s, "wiki_read_source_doc refused:")
}

// KnowledgeIDsFromText returns knowledge ids that are explicitly labeled.
// Bare UUIDs inside prose are ignored.
func KnowledgeIDsFromText(text string) []string {
	return collectLabeledIDs(text, attrKnowledgeIDRE, elemKnowledgeIDRE, bareKnowledgeIDRE)
}

// ChunkIDsFromText returns chunk ids that are explicitly labeled.
func ChunkIDsFromText(text string) []string {
	ids := collectLabeledIDs(text, attrChunkIDRE, bareChunkIDRE)
	for _, match := range chunkIDListRE.FindAllStringSubmatch(text, -1) {
		if len(match) != 2 {
			continue
		}
		for _, part := range strings.Split(match[1], ",") {
			ids = appendUnique(ids, strings.TrimSpace(part))
		}
	}
	return ids
}

// ChunkRecordsFromToolResult reads chunk id, index, body, and parent document
// from structured data and, when that is empty, from labeled output text.
func ChunkRecordsFromToolResult(result *types.ToolResult) []ChunkRecord {
	if result == nil {
		return nil
	}
	records := chunkRecordsFromData(result.Data)
	if len(records) > 0 {
		return records
	}
	return chunkRecordsFromText(result.Output)
}

// ChunkIDsFromToolResult lists chunk ids returned by a tool result.
func ChunkIDsFromToolResult(result *types.ToolResult) []string {
	var ids []string
	for _, record := range ChunkRecordsFromToolResult(result) {
		ids = appendUnique(ids, record.ID)
	}
	if result != nil {
		ids = append(ids, ChunkIDsFromText(result.Output)...)
		ids = dedupeStrings(ids)
	}
	return ids
}

// KnowledgeIDsFromToolResult lists knowledge ids labeled in a tool result.
func KnowledgeIDsFromToolResult(result *types.ToolResult) []string {
	if result == nil {
		return nil
	}
	ids := KnowledgeIDsFromText(result.Output)
	ids = append(ids, stringListField(result.Data, "knowledge_id")...)
	ids = append(ids, stringListField(result.Data, "knowledge_ids")...)
	for _, record := range chunkRecordsFromData(result.Data) {
		ids = appendUnique(ids, record.KnowledgeID)
	}
	if kid := stringField(result.Data, "knowledge_id"); kid != "" {
		ids = appendUnique(ids, kid)
	}
	return dedupeStrings(ids)
}

// SourceCardsFromText finds wiki pages that name a source document, plus the
// compact card lines history keeps after redaction.
func SourceCardsFromText(text string) []SourceCard {
	if strings.TrimSpace(text) == "" {
		return nil
	}
	var cards []SourceCard
	seen := map[string]struct{}{}
	add := func(card SourceCard) {
		card.Title = strings.TrimSpace(card.Title)
		card.SourceKnowledgeIDs = dedupeStrings(card.SourceKnowledgeIDs)
		if utf8.RuneCountInString(card.Title) < 2 || len(card.SourceKnowledgeIDs) == 0 {
			return
		}
		key := card.Title + "\x00" + strings.Join(card.SourceKnowledgeIDs, ",")
		if _, ok := seen[key]; ok {
			return
		}
		seen[key] = struct{}{}
		cards = append(cards, card)
	}
	for _, block := range wikiPageBlockRE.FindAllString(text, -1) {
		title := ""
		if match := linkTitleRE.FindStringSubmatch(block); len(match) == 3 {
			title = match[2]
		}
		var sources []string
		for _, match := range sourceTagRE.FindAllStringSubmatch(block, -1) {
			if len(match) == 2 {
				sources = append(sources, match[1])
			}
		}
		add(SourceCard{Title: title, SourceKnowledgeIDs: sources})
	}
	for _, match := range cardLineRE.FindAllStringSubmatch(text, -1) {
		if len(match) != 3 {
			continue
		}
		add(SourceCard{Title: match[1], SourceKnowledgeIDs: strings.Split(match[2], ",")})
	}
	return cards
}

// PreservedRetrievalIdentifiers is the compact id list kept when a knowledge
// tool result is redacted. It is enough to recognize documents and cards on
// a later turn without replaying the whole payload.
func PreservedRetrievalIdentifiers(content string) string {
	if IsToolErrorContent(content) {
		return ""
	}
	kids := KnowledgeIDsFromText(content)
	cids := ChunkIDsFromText(content)
	cards := SourceCardsFromText(content)
	if len(kids) == 0 && len(cids) == 0 && len(cards) == 0 {
		return ""
	}
	var b strings.Builder
	if len(kids) > 0 {
		fmt.Fprintf(&b, "knowledge_ids: %s\n", strings.Join(kids, ", "))
	}
	if len(cids) > 0 {
		fmt.Fprintf(&b, "chunk_ids: %s\n", strings.Join(cids, ", "))
	}
	for _, card := range cards {
		fmt.Fprintf(&b, "card %q source_knowledge_id=%s\n", card.Title, strings.Join(card.SourceKnowledgeIDs, ","))
	}
	return strings.TrimSpace(b.String())
}

// FormatWikiSourceDocHistory renders wiki_read_source_doc for the session
// archive and for later turns. Chunk ids are always listed. Bodies are kept,
// and truncated only after the id list is already present.
func FormatWikiSourceDocHistory(result *types.ToolResult) string {
	if result == nil || !result.Success {
		return ""
	}
	records := ChunkRecordsFromToolResult(result)
	title := stringField(result.Data, "knowledge_title")
	knowledgeID := stringField(result.Data, "knowledge_id")
	if knowledgeID == "" {
		ids := KnowledgeIDsFromText(result.Output)
		if len(ids) > 0 {
			knowledgeID = ids[0]
		}
	}
	if title == "" {
		title = knowledgeID
	}
	fetched := intField(result.Data, "fetched_chunks")
	total := intField(result.Data, "total_chunks")
	if fetched == 0 {
		fetched = len(records)
	}
	var b strings.Builder
	fmt.Fprintf(&b, "<source_document_history knowledge_id=%q title=%q fetched=\"%d\" total=\"%d\">\n",
		knowledgeID, title, fetched, total)
	ids := make([]string, 0, len(records))
	for _, record := range records {
		if record.ID != "" {
			ids = append(ids, record.ID)
		}
	}
	if len(ids) == 0 {
		ids = ChunkIDsFromText(result.Output)
	}
	fmt.Fprintf(&b, "chunk_ids: %s\n", strings.Join(ids, ", "))
	for _, record := range records {
		fmt.Fprintf(&b, "<chunk chunk_id=%q index=\"%d\" knowledge_id=%q>\n",
			record.ID, record.Index, firstNonEmptyString(record.KnowledgeID, knowledgeID))
		body := record.Content
		if utf8.RuneCountInString(body) > sourceDocHistoryBodyRunes {
			body = limitRunes(body, sourceDocHistoryBodyRunes)
		}
		b.WriteString(body)
		if body != "" && !strings.HasSuffix(body, "\n") {
			b.WriteByte('\n')
		}
		b.WriteString("</chunk>\n")
	}
	b.WriteString("</source_document_history>")
	return b.String()
}

// StripKBCitations removes <kb> tags whose chunk_id is not allowed.
// A nil allow function removes every tag.
func StripKBCitations(text string, allow func(chunkID string) bool) string {
	if text == "" || !strings.Contains(strings.ToLower(text), "<kb") {
		return text
	}
	return kbCitationRE.ReplaceAllStringFunc(text, func(tag string) string {
		if allow == nil {
			return ""
		}
		chunkID := firstLabeledID(tag, attrChunkIDRE)
		if chunkID == "" || !allow(chunkID) {
			return ""
		}
		return tag
	})
}

func limitRunes(s string, n int) string {
	if n <= 0 {
		return s
	}
	runes := []rune(s)
	if len(runes) <= n {
		return s
	}
	return string(runes[:n]) + "\n...[chunk body compacted]...\n"
}

func chunkRecordsFromData(data map[string]interface{}) []ChunkRecord {
	if data == nil {
		return nil
	}
	raw, ok := data["chunks"]
	if !ok || raw == nil {
		return nil
	}
	var records []ChunkRecord
	switch chunks := raw.(type) {
	case []map[string]interface{}:
		for _, chunk := range chunks {
			if record, ok := chunkRecordFromMap(chunk); ok {
				records = append(records, record)
			}
		}
	case []interface{}:
		for _, item := range chunks {
			mapped, ok := item.(map[string]interface{})
			if !ok {
				continue
			}
			if record, ok := chunkRecordFromMap(mapped); ok {
				records = append(records, record)
			}
		}
	}
	return records
}

func chunkRecordFromMap(chunk map[string]interface{}) (ChunkRecord, bool) {
	if chunk == nil {
		return ChunkRecord{}, false
	}
	record := ChunkRecord{
		ID:          stringField(chunk, "chunk_id"),
		Index:       intField(chunk, "chunk_index"),
		Content:     stringField(chunk, "content"),
		KnowledgeID: stringField(chunk, "knowledge_id"),
	}
	if record.ID == "" {
		record.ID = stringField(chunk, "id")
	}
	if record.ID == "" && record.Content == "" {
		return ChunkRecord{}, false
	}
	return record, true
}

func chunkRecordsFromText(text string) []ChunkRecord {
	if text == "" {
		return nil
	}
	var records []ChunkRecord
	if chunkBlockRE.MatchString(text) {
		for _, match := range chunkBlockRE.FindAllStringSubmatch(text, -1) {
			if len(match) != 3 {
				continue
			}
			id := firstLabeledID(match[1], attrChunkIDRE, bareChunkIDRE)
			if id == "" {
				continue
			}
			records = append(records, ChunkRecord{
				ID:          id,
				Content:     strings.TrimSpace(match[2]),
				KnowledgeID: firstLabeledID(match[1], attrKnowledgeIDRE, bareKnowledgeIDRE),
			})
		}
		return records
	}
	for _, tag := range chunkOpenRE.FindAllString(text, -1) {
		id := firstLabeledID(tag, attrChunkIDRE, bareChunkIDRE)
		if id == "" {
			continue
		}
		records = append(records, ChunkRecord{
			ID:          id,
			KnowledgeID: firstLabeledID(tag, attrKnowledgeIDRE, bareKnowledgeIDRE),
		})
	}
	return records
}

func collectLabeledIDs(text string, expressions ...*regexp.Regexp) []string {
	var ids []string
	for _, expression := range expressions {
		for _, match := range expression.FindAllStringSubmatch(text, -1) {
			if len(match) >= 2 {
				ids = appendUnique(ids, match[1])
			}
		}
	}
	return ids
}

func firstLabeledID(text string, expressions ...*regexp.Regexp) string {
	ids := collectLabeledIDs(text, expressions...)
	if len(ids) == 0 {
		return ""
	}
	return ids[0]
}

func appendUnique(ids []string, value string) []string {
	value = strings.TrimSpace(htmlUnescapeLight(value))
	if value == "" {
		return ids
	}
	for _, existing := range ids {
		if existing == value {
			return ids
		}
	}
	return append(ids, value)
}

func dedupeStrings(values []string) []string {
	var out []string
	for _, value := range values {
		out = appendUnique(out, value)
	}
	return out
}

func htmlUnescapeLight(value string) string {
	value = strings.ReplaceAll(value, "&quot;", `"`)
	value = strings.ReplaceAll(value, "&lt;", "<")
	value = strings.ReplaceAll(value, "&gt;", ">")
	value = strings.ReplaceAll(value, "&amp;", "&")
	return value
}

func stringListField(data map[string]interface{}, key string) []string {
	if data == nil {
		return nil
	}
	raw, ok := data[key]
	if !ok || raw == nil {
		return nil
	}
	switch typed := raw.(type) {
	case string:
		if strings.TrimSpace(typed) == "" {
			return nil
		}
		return []string{strings.TrimSpace(typed)}
	case []string:
		return append([]string(nil), typed...)
	case []interface{}:
		var out []string
		for _, item := range typed {
			if s, ok := item.(string); ok {
				out = appendUnique(out, s)
			}
		}
		return out
	default:
		return nil
	}
}

func firstNonEmptyString(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}
