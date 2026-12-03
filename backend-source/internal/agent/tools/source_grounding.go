package tools

import (
	"fmt"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/Tencent/WeKnora/internal/types"
)

// AssociationExcerptMarker is appended when a selected card is used as evidence
// but its own source document was not read. The answer must not be presented
// as a direct source citation in that case.
const AssociationExcerptMarker = "[association-excerpt] 摘自关联记录，未能读取该卡片的来源文档，不作为直接原文引用。"

const sourceDocHistoryBodyRunes = 4000

// SourceCard is one cited card (or a preserved history line) that names its
// source document. Direct evidence for the card has to come from that document.
// PageTitle is the wiki page the card was read from. A shared page title, such
// as an association record prefixed with 「机制关联记录：」, is not itself proof
// that every card on the page was used.
type SourceCard struct {
	Title              string
	PageTitle          string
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
	searchPageBlockRE = regexp.MustCompile(`(?is)<page>\s*<knowledge_base_id>.*?</page>`)
	linkTitleRE       = regexp.MustCompile(`\[\[([^\]|]+)\|([^\]]+)\]\]`)
	sourceElementRE   = regexp.MustCompile(`(?is)<source\b([^>]*?)>(.*?)</source>|<source\b([^>]*?)\s*/>`)
	cardLineRE        = regexp.MustCompile(`card "([^"]+)"(?: page_title="([^"]*)")? source_knowledge_id=([^\s]+)`)
	cardCodeRE        = regexp.MustCompile(`\b[A-Za-z]{1,6}[0-9]{1,4}\b`)
	cardCodeOnlyRE    = regexp.MustCompile(`^[A-Za-z]{1,6}[0-9]{1,4}$`)
	bookNameRE        = regexp.MustCompile(`《([^》]*)》`)
	cardNameRE        = regexp.MustCompile(`[「『]([^」』]*)[」』]`)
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

// SourceCardsFromText finds cited cards inside wiki pages and wiki search hits,
// plus the compact card lines history keeps after redaction. Each
// <source knowledge_id> is its own card. A generic source label such as
// "原文" keeps the wiki page title; an evidence label that names the card
// (book title, quotation, or card code) is kept as the card title.
func SourceCardsFromText(text string) []SourceCard {
	if strings.TrimSpace(text) == "" {
		return nil
	}
	var cards []SourceCard
	seen := map[string]struct{}{}
	add := func(card SourceCard) {
		card.Title = strings.TrimSpace(card.Title)
		card.PageTitle = strings.TrimSpace(card.PageTitle)
		card.SourceKnowledgeIDs = dedupeStrings(card.SourceKnowledgeIDs)
		if utf8.RuneCountInString(card.Title) < 2 || len(card.SourceKnowledgeIDs) == 0 {
			return
		}
		key := card.Title + "\x00" + card.PageTitle + "\x00" + strings.Join(card.SourceKnowledgeIDs, ",")
		if _, ok := seen[key]; ok {
			return
		}
		seen[key] = struct{}{}
		cards = append(cards, card)
	}
	addBlock := func(block string) {
		pageTitle := ""
		if match := linkTitleRE.FindStringSubmatch(block); len(match) == 3 {
			pageTitle = strings.TrimSpace(match[2])
		}
		for _, match := range sourceElementRE.FindAllStringSubmatch(block, -1) {
			attrs, inner := sourceElementParts(match)
			id := firstLabeledID(attrs, attrKnowledgeIDRE, bareKnowledgeIDRE)
			if id == "" {
				continue
			}
			add(SourceCard{
				Title:              sourceCardTitle(inner, pageTitle),
				PageTitle:          pageTitle,
				SourceKnowledgeIDs: []string{id},
			})
		}
	}
	for _, block := range wikiPageBlockRE.FindAllString(text, -1) {
		addBlock(block)
	}
	// Search hits use <page>, not <wiki_page>. Drop wiki pages first so a
	// page body cannot be parsed a second time.
	remaining := wikiPageBlockRE.ReplaceAllString(text, "")
	for _, block := range searchPageBlockRE.FindAllString(remaining, -1) {
		addBlock(block)
	}
	for _, match := range cardLineRE.FindAllStringSubmatch(text, -1) {
		if len(match) != 4 {
			continue
		}
		add(SourceCard{
			Title:              match[1],
			PageTitle:          match[2],
			SourceKnowledgeIDs: strings.Split(match[3], ","),
		})
	}
	return cards
}

// SelectUsedSourceCards returns the cards an answer is actually using.
// A shared association-page title does not mark every card on that page.
// A card is used when the answer names its evidence title — the book name
// and/or the 「卡名」, with spaces and book marks folded — or names its card
// code. A code that only one evidence card uses may stand alone. A reused
// code counts only together with part of that card's own title that the
// other cards sharing the code do not have.
func SelectUsedSourceCards(cards []SourceCard, answer string) []SourceCard {
	if strings.TrimSpace(answer) == "" {
		return nil
	}
	foldedAnswer := foldCardMatchText(answer)
	pageCount := map[string]int{}
	for _, card := range cards {
		if key := foldCardMatchText(card.PageTitle); key != "" {
			pageCount[key]++
		}
	}
	codeCount := cardCodeCounts(cards)
	var used []SourceCard
	for i, card := range cards {
		key := foldCardMatchText(card.PageTitle)
		sharedPage := key != "" && pageCount[key] > 1
		if card.usedInAnswer(answer, foldedAnswer, sharedPage, cards, i, codeCount) {
			used = append(used, card)
		}
	}
	return used
}

func (c SourceCard) usedInAnswer(answer, foldedAnswer string, sharedPage bool, cards []SourceCard, index int, codeCount map[string]int) bool {
	if evidenceTitleNamesCard(foldedAnswer, c, cards) {
		return true
	}
	// Card codes are taken from this card's own title. A mechanism name on
	// the shared page title (S-04) is not a card code.
	if cardCodeNamesCard(answer, foldedAnswer, c, cards, index, codeCount) {
		return true
	}
	pageKey := foldCardMatchText(c.PageTitle)
	titleKey := foldCardMatchText(c.Title)
	if sharedPage || pageKey == "" || pageKey == titleKey || utf8.RuneCountInString(pageKey) < 2 {
		return false
	}
	return strings.Contains(foldedAnswer, pageKey)
}

// evidenceTitleNamesCard reports whether the answer contains this card's
// evidence title, or a book name or 「卡名」 that no other evidence card uses.
func evidenceTitleNamesCard(foldedAnswer string, card SourceCard, cards []SourceCard) bool {
	title := strings.TrimSpace(card.Title)
	if utf8.RuneCountInString(title) < 2 {
		return false
	}
	if cardTitleUsed(foldedAnswer, title) {
		return true
	}
	for _, name := range bracketedNames(title, cardNameRE) {
		if phraseNamesOneCard(foldedAnswer, name, cards) {
			return true
		}
	}
	for _, name := range bracketedNames(title, bookNameRE) {
		if phraseNamesOneCard(foldedAnswer, name, cards) {
			return true
		}
	}
	return false
}

// cardCodeNamesCard reports whether the answer cites one of this card's codes.
// A code that no other evidence card uses can stand alone. A reused code
// counts only when the answer also contains part of this card's own title
// that the other cards with that code do not share.
func cardCodeNamesCard(answer, foldedAnswer string, card SourceCard, cards []SourceCard, index int, codeCount map[string]int) bool {
	self := cardIdentity(card)
	for _, code := range codesInTitle(card.Title) {
		if !boundedCardCode(answer, code) {
			continue
		}
		if codeCount[code] <= 1 {
			return true
		}
		for _, fragment := range titleFragments(card.Title) {
			if !strings.Contains(foldedAnswer, fragment) {
				continue
			}
			if fragmentSharedWithSameCode(fragment, code, self, cards, index) {
				continue
			}
			return true
		}
	}
	return false
}

func phraseNamesOneCard(foldedAnswer, phrase string, cards []SourceCard) bool {
	folded := foldCardMatchText(phrase)
	if utf8.RuneCountInString(folded) < 2 || !strings.Contains(foldedAnswer, folded) {
		return false
	}
	return distinctCardsContaining(cards, folded) == 1
}

func cardCodeCounts(cards []SourceCard) map[string]int {
	counts := map[string]int{}
	seen := map[string]struct{}{}
	for _, card := range cards {
		id := cardIdentity(card)
		for _, code := range codesInTitle(card.Title) {
			key := code + "\x00" + id
			if _, ok := seen[key]; ok {
				continue
			}
			seen[key] = struct{}{}
			counts[code]++
		}
	}
	return counts
}

func codesInTitle(title string) []string {
	var codes []string
	seen := map[string]struct{}{}
	for _, code := range cardCodeRE.FindAllString(title, -1) {
		if _, ok := seen[code]; ok {
			continue
		}
		seen[code] = struct{}{}
		codes = append(codes, code)
	}
	return codes
}

func cardIdentity(card SourceCard) string {
	return foldCardMatchText(card.Title) + "\x00" + strings.Join(card.SourceKnowledgeIDs, ",")
}

func distinctCardsContaining(cards []SourceCard, folded string) int {
	if folded == "" {
		return 0
	}
	seen := map[string]struct{}{}
	for _, card := range cards {
		if strings.Contains(foldCardMatchText(card.Title), folded) {
			seen[cardIdentity(card)] = struct{}{}
		}
	}
	return len(seen)
}

func fragmentSharedWithSameCode(fragment, code, self string, cards []SourceCard, index int) bool {
	for i, other := range cards {
		if i == index || cardIdentity(other) == self {
			continue
		}
		if !boundedCardCode(other.Title, code) {
			continue
		}
		if strings.Contains(foldCardMatchText(other.Title), fragment) {
			return true
		}
	}
	return false
}

// titleFragments returns folded pieces of a card title that can tell it apart
// from another card: the book name, the 「卡名」, the title text that is left
// after those and the card code are removed, and book-name segments split on
// middle dots.
func titleFragments(title string) []string {
	var parts []string
	seen := map[string]struct{}{}
	add := func(value string) {
		folded := foldCardMatchText(value)
		if utf8.RuneCountInString(folded) < 2 || cardCodeOnlyRE.MatchString(folded) {
			return
		}
		if _, ok := seen[folded]; ok {
			return
		}
		seen[folded] = struct{}{}
		parts = append(parts, folded)
	}
	for _, name := range bracketedNames(title, bookNameRE) {
		add(name)
		for _, segment := range splitCardTitleSegments(name) {
			add(segment)
		}
	}
	for _, name := range bracketedNames(title, cardNameRE) {
		add(name)
	}
	residue := bookNameRE.ReplaceAllString(title, " ")
	residue = cardNameRE.ReplaceAllString(residue, " ")
	residue = cardCodeRE.ReplaceAllString(residue, " ")
	add(residue)
	for _, segment := range splitCardTitleSegments(residue) {
		add(segment)
	}
	return parts
}

func bracketedNames(title string, expression *regexp.Regexp) []string {
	matches := expression.FindAllStringSubmatch(title, -1)
	names := make([]string, 0, len(matches))
	for _, match := range matches {
		if len(match) >= 2 {
			names = append(names, match[1])
		}
	}
	return names
}

func splitCardTitleSegments(value string) []string {
	return strings.FieldsFunc(value, func(r rune) bool {
		switch r {
		case '·', '・', '•', '‧', '･', '．', '、', '，', ',', ':', '：':
			return true
		default:
			return unicode.IsSpace(r)
		}
	})
}

func sourceElementParts(match []string) (attrs, inner string) {
	if len(match) < 4 {
		return "", ""
	}
	if strings.Contains(strings.ToLower(match[0]), "</source>") {
		return match[1], strings.TrimSpace(match[2])
	}
	return match[3], ""
}

func sourceCardTitle(inner, pageTitle string) string {
	inner = strings.TrimSpace(inner)
	pageTitle = strings.TrimSpace(pageTitle)
	if distinctiveSourceTitle(inner) {
		return inner
	}
	if pageTitle != "" {
		return pageTitle
	}
	return inner
}

func distinctiveSourceTitle(title string) bool {
	title = strings.TrimSpace(title)
	if title == "" {
		return false
	}
	if hasBookMark(title) {
		return true
	}
	return cardCodeRE.MatchString(title)
}

func cardTitleUsed(foldedAnswer, title string) bool {
	title = strings.TrimSpace(title)
	// A title that is only a card code is handled with the other codes, so a
	// shared code cannot match on the title string alone.
	if cardCodeOnlyRE.MatchString(title) || utf8.RuneCountInString(title) < 2 {
		return false
	}
	folded := foldCardMatchText(title)
	if utf8.RuneCountInString(folded) < 2 {
		return false
	}
	return strings.Contains(foldedAnswer, folded)
}

// foldCardMatchText drops whitespace and book/quote marks so an answer that
// writes 「KPI 的合成谬误」 still matches a card titled 「KPI的合成谬误」.
func foldCardMatchText(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		switch r {
		case '《', '》', '「', '」', '『', '』', '"', '\'', '“', '”', '‘', '’':
			continue
		default:
			if unicode.IsSpace(r) {
				continue
			}
			b.WriteRune(r)
		}
	}
	return b.String()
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
		if card.PageTitle != "" && card.PageTitle != card.Title {
			fmt.Fprintf(&b, "card %q page_title=%q source_knowledge_id=%s\n",
				card.Title, card.PageTitle, strings.Join(card.SourceKnowledgeIDs, ","))
			continue
		}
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
