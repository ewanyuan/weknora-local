package service

import (
	"context"
	"fmt"
	"testing"

	"github.com/Tencent/WeKnora/internal/application/repository"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestCuratedWikiCASPreservesInterveningEditor(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&types.WikiFolder{}, &types.WikiPage{}, &types.WikiPageRevision{}))
	repo := repository.NewWikiPageRepository(db)
	svc := NewWikiPageService(repo, nil, nil, nil, nil)
	ctx := context.Background()
	initial, err := svc.CreatePage(ctx, &types.WikiPage{TenantID:1, KnowledgeBaseID:"kb", Slug:"synthesis/test", Title:"Observation", Content:"Original", PageType:types.WikiPageTypeSynthesis})
	require.NoError(t, err)
	stale := *initial
	stale.ExpectedVersion = initial.Version
	stale.Content = "Automatic replacement"
	editor := *initial
	editor.ExpectedVersion = initial.Version
	editor.Content = "A real human edit"
	_, err = svc.UpdatePage(ctx, &editor)
	require.NoError(t, err)
	_, err = svc.UpdatePage(ctx, &stale)
	require.ErrorIs(t, err, repository.ErrWikiPageConflict)
	stored, err := svc.GetPageBySlug(ctx, "kb", "synthesis/test")
	require.NoError(t, err)
	require.Equal(t, "A real human edit", stored.Content)
}

func TestCuratedWikiBibliographyHasCASRevision(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&types.WikiFolder{}, &types.WikiPage{}, &types.WikiPageRevision{}))
	repo := repository.NewWikiPageRepository(db)
	svc := NewWikiPageService(repo, nil, nil, nil, nil)
	ctx := context.Background()
	initial, err := svc.CreatePage(ctx, &types.WikiPage{TenantID:1, KnowledgeBaseID:"kb", Slug:"synthesis/test", Title:"Observation", Content:"Same body", PageType:types.WikiPageTypeSynthesis})
	require.NoError(t, err)
	patch := *initial
	patch.ExpectedVersion = initial.Version
	patch.SourceRefs = types.StringArray{"source-a|A"}
	patch.PageMetadata = types.JSON(`{"material_kind":"external_reference"}`)
	updated, err := svc.UpdatePage(ctx, &patch)
	require.NoError(t, err)
	require.Equal(t, initial.Version+1, updated.Version)
	stale := *initial
	stale.ExpectedVersion = initial.Version
	stale.SourceRefs = types.StringArray{"source-b|B"}
	_, err = svc.UpdatePage(ctx, &stale)
	require.ErrorIs(t, err, repository.ErrWikiPageConflict)
	stale.PageMetadata = types.JSON(`{"bad":"overwrite"}`)
	err = repo.UpdateMeta(ctx, &stale)
	require.ErrorIs(t, err, repository.ErrWikiPageConflict)
	stored, err := svc.GetPageBySlug(ctx,"kb","synthesis/test")
	require.NoError(t, err)
	require.Equal(t, types.StringArray{"source-a|A"}, stored.SourceRefs)
}
