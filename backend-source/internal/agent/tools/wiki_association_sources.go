package tools

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

// associationObjectIDRE matches a card object id written into an association
// record: {knowledgeUUID}__{cardCode}__{seq}. Bare UUIDs, knowledge-base ids,
// and recent-document ids do not match.
var associationObjectIDRE = regexp.MustCompile(`(?i)\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})__([A-Za-z][A-Za-z0-9]*)__([0-9]+)\b`)

// evidenceLabelRE extracts the evidence-column label that sits on the same
// line as an object id: 《书名》T10「卡片标题」 or 《书名》S16.
var evidenceLabelRE = regexp.MustCompile(`《[^》\n|]{1,80}》\s*[A-Za-z]{1,6}[0-9]{1,4}\s*(?:「[^」\n|]{1,80}」)?`)

type associationObjectSource struct {
	KnowledgeID string
	Title       string
}

// wikiSourceTags renders <source knowledge_id="..."> tags for a wiki page.
// Stored SourceRefs stay first. Object ids in the page body add any card
// document that those refs did not already name. The knowledge-base id is
// never written as a knowledge_id.
func wikiSourceTags(refs []string, content string) []string {
	var tags []string
	seen := map[string]struct{}{}
	add := func(id, title string) {
		id = strings.TrimSpace(id)
		if id == "" {
			return
		}
		key := strings.ToLower(id)
		if _, ok := seen[key]; ok {
			return
		}
		seen[key] = struct{}{}
		tags = append(tags, formatSourceTag(id, title))
	}
	for _, ref := range refs {
		id, title := splitWikiSourceRef(ref)
		add(id, title)
	}
	for _, hit := range associationSourcesFromContent(content) {
		add(hit.KnowledgeID, hit.Title)
	}
	return tags
}

func splitWikiSourceRef(ref string) (string, string) {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return "", ""
	}
	if pipe := strings.Index(ref, "|"); pipe > 0 {
		return strings.TrimSpace(ref[:pipe]), strings.TrimSpace(ref[pipe+1:])
	}
	return ref, ""
}

func formatSourceTag(id, title string) string {
	title = sanitizeSourceTitle(title)
	if title == "" {
		return fmt.Sprintf(`<source knowledge_id="%s"/>`, id)
	}
	return fmt.Sprintf(`<source knowledge_id="%s">%s</source>`, id, title)
}

func sanitizeSourceTitle(title string) string {
	title = strings.TrimSpace(title)
	title = strings.ReplaceAll(title, "</", "")
	title = strings.Map(func(r rune) rune {
		switch r {
		case '<', '>':
			return -1
		default:
			return r
		}
	}, title)
	return strings.Join(strings.Fields(title), " ")
}

func associationSourcesFromContent(content string) []associationObjectSource {
	if strings.TrimSpace(content) == "" {
		return nil
	}
	var hits []associationObjectSource
	indexByID := map[string]int{}
	for _, line := range strings.Split(content, "\n") {
		matches := associationObjectIDRE.FindAllStringSubmatch(line, -1)
		if len(matches) == 0 {
			continue
		}
		for _, match := range matches {
			if len(match) != 4 {
				continue
			}
			id := match[1]
			code := match[2]
			key := strings.ToLower(id)
			title := evidenceTitleOnLine(line, code, match[0])
			if title == "" {
				title = code
			}
			if idx, ok := indexByID[key]; ok {
				if betterAssociationTitle(title, hits[idx].Title) {
					hits[idx].Title = title
				}
				continue
			}
			indexByID[key] = len(hits)
			hits = append(hits, associationObjectSource{KnowledgeID: id, Title: title})
		}
	}
	return hits
}

func evidenceTitleOnLine(line, cardCode, objectID string) string {
	cleaned := strings.ReplaceAll(line, objectID, " ")
	if label := evidenceLabelForCode(cleaned, cardCode); label != "" {
		return label
	}
	cells := splitTableCells(line)
	if len(cells) <= 1 {
		return ""
	}
	var candidates []string
	for _, cell := range cells {
		cell = strings.TrimSpace(strings.ReplaceAll(cell, objectID, " "))
		cell = strings.Join(strings.Fields(cell), " ")
		if cell == "" || strings.EqualFold(cell, cardCode) {
			continue
		}
		if !boundedCardCode(cell, cardCode) {
			continue
		}
		if utf8.RuneCountInString(cell) > 80 {
			continue
		}
		candidates = append(candidates, cell)
	}
	return shortestString(candidates)
}

func evidenceLabelForCode(text, cardCode string) string {
	labels := evidenceLabelRE.FindAllString(text, -1)
	var matched []string
	for _, label := range labels {
		label = strings.Join(strings.Fields(label), " ")
		if boundedCardCode(label, cardCode) {
			matched = append(matched, label)
		}
	}
	return shortestString(matched)
}

func betterAssociationTitle(next, prev string) bool {
	nextBook := hasBookMark(next)
	prevBook := hasBookMark(prev)
	if nextBook != prevBook {
		return nextBook
	}
	if nextBook && prevBook && utf8.RuneCountInString(next) < utf8.RuneCountInString(prev) {
		return true
	}
	return false
}

func hasBookMark(title string) bool {
	return strings.Contains(title, "《") || strings.Contains(title, "「") || strings.Contains(title, "『")
}

func splitTableCells(line string) []string {
	normalized := strings.ReplaceAll(line, "｜", "|")
	if strings.Count(normalized, "|") < 2 {
		return nil
	}
	parts := strings.Split(normalized, "|")
	cells := make([]string, 0, len(parts))
	for _, part := range parts {
		cells = append(cells, strings.TrimSpace(part))
	}
	return cells
}

func shortestString(values []string) string {
	best := ""
	for _, value := range values {
		if value == "" {
			continue
		}
		if best == "" || utf8.RuneCountInString(value) < utf8.RuneCountInString(best) {
			best = value
		}
	}
	return best
}

func boundedCardCode(text, code string) bool {
	if code == "" || text == "" || len(text) < len(code) {
		return false
	}
	for start := 0; start <= len(text)-len(code); {
		i := strings.Index(text[start:], code)
		if i < 0 {
			return false
		}
		i += start
		before := i == 0 || !asciiWordByte(text[i-1])
		end := i + len(code)
		after := end >= len(text) || !asciiWordByte(text[end])
		if before && after {
			return true
		}
		next := i + 1
		if next <= start {
			return false
		}
		start = next
	}
	return false
}

func asciiWordByte(b byte) bool {
	return b == '_' || (b >= '0' && b <= '9') || (b >= 'A' && b <= 'Z') || (b >= 'a' && b <= 'z')
}
