package types

import (
	"encoding/json"
	"testing"
)

func TestCuratedWikiUpdateRetainsOptionalBibliography(t *testing.T) {
	var bodyOnly WikiPageUpdateRequest
	if err := json.Unmarshal([]byte(`{"content":"new observation","version":3}`), &bodyOnly); err != nil {
		t.Fatal(err)
	}
	if bodyOnly.SourceRefs != nil || bodyOnly.PageMetadata != nil {
		t.Fatal("body-only edit must preserve bibliography and metadata")
	}
	var curated WikiPageUpdateRequest
	if err := json.Unmarshal([]byte(`{"content":"with a new source","version":3,"source_refs":["original-id|original title"],"page_metadata":{"material_kind":"external_reference","adoption_status":"not_recorded"}}`), &curated); err != nil {
		t.Fatal(err)
	}
	if curated.SourceRefs == nil || len(*curated.SourceRefs) != 1 || curated.PageMetadata == nil {
		t.Fatal("curated update lost source identity")
	}
}
