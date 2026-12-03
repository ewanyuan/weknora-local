package types

import (
	"encoding/json"
	"testing"
)

func TestWikiManualOnlySeparatesReadingAndAutomaticIngestion(t *testing.T) {
	if (*KnowledgeBase)(nil).IsWikiIngestEnabled() {
		t.Fatal("nil KB cannot ingest")
	}
	kb := &KnowledgeBase{IndexingStrategy: IndexingStrategy{WikiEnabled: true}}
	if !kb.IsWikiEnabled() || !kb.IsWikiIngestEnabled() {
		t.Fatal("legacy behavior must remain enabled")
	}
	manual := false
	kb.WikiConfig = &WikiConfig{AutoIngestEnabled: &manual}
	if !kb.IsWikiEnabled() || kb.IsWikiIngestEnabled() {
		t.Fatal("manual mode must keep Wiki reading and disable automatic ingestion")
	}
	encoded, err := json.Marshal(kb.WikiConfig)
	if err != nil {
		t.Fatal(err)
	}
	var restored WikiConfig
	if err := json.Unmarshal(encoded, &restored); err != nil {
		t.Fatal(err)
	}
	kb.WikiConfig = &restored
	if kb.IsWikiIngestEnabled() {
		t.Fatal("manual mode must survive persisted JSON")
	}
	automatic := true
	kb.WikiConfig.AutoIngestEnabled = &automatic
	if !kb.IsWikiIngestEnabled() {
		t.Fatal("explicit automatic mode must work")
	}
	kb.IndexingStrategy.WikiEnabled = false
	if kb.IsWikiIngestEnabled() {
		t.Fatal("disabled Wiki cannot ingest")
	}
}
