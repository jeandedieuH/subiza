export interface KbSearchResult {
  chunkId: string
  articleId: string
  collectionId: string
  articleTitle: string
  articleSlug: string
  collectionSlug: string
  headingPath: string | null
  excerpt: string
  score: number
  semanticRank: number | null
  lexicalRank: number | null
}
