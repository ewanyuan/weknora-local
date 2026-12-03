package agent

import (
	"fmt"
	"strings"
	"sync"

	agenttools "github.com/Tencent/WeKnora/internal/agent/tools"
	"github.com/Tencent/WeKnora/internal/types"
)

// sessionEvidence is the set of knowledge ids, chunk ids, and card sources
// that tool results in this session actually returned. Runtime context such as
// recent documents is intentionally not included.
type sessionEvidence struct {
	mu             sync.Mutex
	knowledgeIDs   map[string]struct{}
	readSources    map[string]struct{}
	readAttempts   map[string]struct{}
	chunkKnowledge map[string]string
	cards          []agenttools.SourceCard
	cardSourceSet  map[string]struct{}
}

func newSessionEvidence() *sessionEvidence {
	return &sessionEvidence{
		knowledgeIDs:   map[string]struct{}{},
		readSources:    map[string]struct{}{},
		readAttempts:   map[string]struct{}{},
		chunkKnowledge: map[string]string{},
		cardSourceSet:  map[string]struct{}{},
	}
}

// HasKnowledgeID reports whether a tool result in this session labeled id.
func (s *sessionEvidence) HasKnowledgeID(id string) bool {
	if s == nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	_, ok := s.knowledgeIDs[strings.TrimSpace(id)]
	return ok
}

// IngestHistoryMessage records ids from a prior turn's tool message.
func (s *sessionEvidence) IngestHistoryMessage(toolName, content string) {
	if s == nil || agenttools.IsToolErrorContent(content) {
		return
	}
	s.ingestText(toolName, content, toolName == agenttools.ToolWikiReadSourceDoc)
}

// IngestResult records a successful tool result. Failures are ignored so an
// error that echoes an unseen id cannot authorize the next call.
func (s *sessionEvidence) IngestResult(toolName string, result *types.ToolResult) {
	if s == nil || result == nil || !result.Success {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ingestUnlocked(toolName, result.Output, result.Data, toolName == agenttools.ToolWikiReadSourceDoc)
}

// NoteReadAttempt records that wiki_read_source_doc was invoked for id,
// whether or not the document could be read.
func (s *sessionEvidence) NoteReadAttempt(id string) {
	if s == nil {
		return
	}
	id = strings.TrimSpace(id)
	if id == "" {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.readAttempts[id] = struct{}{}
}

// AllowChunk decides whether a chunk may be cited. With no card in evidence,
// any grounded chunk is allowed. Once a card with a source document has been
// returned, a direct citation has to be a chunk of a card source that
// wiki_read_source_doc actually read.
func (s *sessionEvidence) AllowChunk(chunkID string) bool {
	if s == nil {
		return true
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.cards) == 0 {
		return true
	}
	knowledgeID := s.chunkKnowledge[strings.TrimSpace(chunkID)]
	if knowledgeID == "" {
		return false
	}
	if _, read := s.readSources[knowledgeID]; !read {
		return false
	}
	_, isCardSource := s.cardSourceSet[knowledgeID]
	return isCardSource
}

// PendingSourceReads lists card source documents that an answer is using as
// evidence and that have not yet been read or attempted.
func (s *sessionEvidence) PendingSourceReads(answer string) []string {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var pending []string
	seen := map[string]struct{}{}
	for _, card := range s.cardsUsedUnlocked(answer) {
		if s.cardSourceReadUnlocked(card) {
			continue
		}
		for _, id := range card.SourceKnowledgeIDs {
			if _, read := s.readSources[id]; read {
				continue
			}
			if _, attempted := s.readAttempts[id]; attempted {
				continue
			}
			if _, ok := seen[id]; ok {
				continue
			}
			seen[id] = struct{}{}
			pending = append(pending, id)
		}
	}
	return pending
}

// FinalizeAnswer strips direct citations that are not a read of the used
// card's own source. When that source was not read, the answer is marked as
// an excerpt of the association record.
func (s *sessionEvidence) FinalizeAnswer(answer string) string {
	if s == nil || strings.TrimSpace(answer) == "" {
		return answer
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	used := s.cardsUsedUnlocked(answer)
	if len(used) == 0 {
		return answer
	}
	answer = agenttools.StripKBCitations(answer, func(chunkID string) bool {
		knowledgeID := s.chunkKnowledge[strings.TrimSpace(chunkID)]
		if knowledgeID == "" {
			return false
		}
		if _, read := s.readSources[knowledgeID]; !read {
			return false
		}
		for _, card := range used {
			for _, sourceID := range card.SourceKnowledgeIDs {
				if sourceID == knowledgeID {
					return true
				}
			}
		}
		return false
	})
	unread := false
	for _, card := range used {
		if !s.cardSourceReadUnlocked(card) {
			unread = true
			break
		}
	}
	if unread && !strings.Contains(answer, agenttools.AssociationExcerptMarker) {
		if !strings.HasSuffix(answer, "\n") {
			answer += "\n"
		}
		answer += "\n" + agenttools.AssociationExcerptMarker
	}
	return answer
}

func (s *sessionEvidence) ingestText(toolName, content string, markRead bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ingestUnlocked(toolName, content, nil, markRead)
}

func (s *sessionEvidence) ingestUnlocked(toolName, content string, data map[string]interface{}, markRead bool) {
	if agenttools.IsToolErrorContent(content) {
		return
	}
	for _, id := range agenttools.KnowledgeIDsFromText(content) {
		s.knowledgeIDs[id] = struct{}{}
	}
	if kid := stringFieldFromData(data, "knowledge_id"); kid != "" {
		s.knowledgeIDs[kid] = struct{}{}
	}
	for _, id := range stringListFromData(data, "knowledge_ids") {
		s.knowledgeIDs[id] = struct{}{}
	}
	parent := stringFieldFromData(data, "knowledge_id")
	if parent == "" {
		if ids := agenttools.KnowledgeIDsFromText(content); len(ids) > 0 {
			parent = ids[0]
		}
	}
	records := agenttools.ChunkRecordsFromToolResult(&types.ToolResult{Success: true, Output: content, Data: data})
	for _, record := range records {
		if record.ID == "" {
			continue
		}
		knowledgeID := record.KnowledgeID
		if knowledgeID == "" {
			knowledgeID = parent
		}
		if knowledgeID != "" {
			s.chunkKnowledge[record.ID] = knowledgeID
			s.knowledgeIDs[knowledgeID] = struct{}{}
		}
	}
	for _, card := range agenttools.SourceCardsFromText(content) {
		s.addCardUnlocked(card)
	}
	readID := stringFieldFromData(data, "knowledge_id")
	if readID == "" {
		readID = parent
	}
	if markRead && readID != "" && len(records) > 0 {
		s.readSources[readID] = struct{}{}
		s.knowledgeIDs[readID] = struct{}{}
	}
	_ = toolName
}

func (s *sessionEvidence) addCardUnlocked(card agenttools.SourceCard) {
	for _, existing := range s.cards {
		if existing.Title == card.Title && sameIDs(existing.SourceKnowledgeIDs, card.SourceKnowledgeIDs) {
			return
		}
	}
	s.cards = append(s.cards, card)
	for _, id := range card.SourceKnowledgeIDs {
		s.knowledgeIDs[id] = struct{}{}
		s.cardSourceSet[id] = struct{}{}
	}
}

func (s *sessionEvidence) cardsUsedUnlocked(answer string) []agenttools.SourceCard {
	var used []agenttools.SourceCard
	for _, card := range s.cards {
		if strings.Contains(answer, card.Title) {
			used = append(used, card)
		}
	}
	return used
}

func (s *sessionEvidence) cardSourceReadUnlocked(card agenttools.SourceCard) bool {
	if len(card.SourceKnowledgeIDs) == 0 {
		return false
	}
	for _, id := range card.SourceKnowledgeIDs {
		if _, ok := s.readSources[id]; ok {
			return true
		}
	}
	return false
}

func sameIDs(left, right []string) bool {
	if len(left) != len(right) {
		return false
	}
	for i := range left {
		if left[i] != right[i] {
			return false
		}
	}
	return true
}

func stringFieldFromData(data map[string]interface{}, key string) string {
	if data == nil {
		return ""
	}
	value, ok := data[key]
	if !ok || value == nil {
		return ""
	}
	return strings.TrimSpace(fmt.Sprint(value))
}

func stringListFromData(data map[string]interface{}, key string) []string {
	if data == nil {
		return nil
	}
	raw, ok := data[key]
	if !ok || raw == nil {
		return nil
	}
	switch typed := raw.(type) {
	case []string:
		return typed
	case []interface{}:
		out := make([]string, 0, len(typed))
		for _, item := range typed {
			if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
		return out
	default:
		return nil
	}
}
