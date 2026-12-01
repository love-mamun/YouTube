import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const directPublishesTable = pgTable("direct_publishes", {
  id: serial("id").primaryKey(),
  sourceUrl: text("source_url").notNull(),
  sourceTitle: text("source_title"),
  platforms: text("platforms").notNull().default("both"),
  youtubeChannelId: integer("youtube_channel_id"),
  facebookChannelId: integer("facebook_channel_id"),
  title: text("title").notNull(),
  description: text("description"),
  tags: text("tags"),
  hashtags: text("hashtags"),
  privacyStatus: text("privacy_status").notNull().default("public"),
  thumbnailMode: text("thumbnail_mode").notNull().default("frame"),
  thumbnailOffsetSecs: integer("thumbnail_offset_secs").notNull().default(10),
  thumbnailDataUrl: text("thumbnail_data_url"),
  thumbnailSourceUrl: text("thumbnail_source_url"),
  publishMode: text("publish_mode").notNull().default("now"),
  scheduledAt: text("scheduled_at"),
  status: text("status").notNull().default("queued"),
  stageLabel: text("stage_label").notNull().default("Queued"),
  progressPct: integer("progress_pct").notNull().default(0),
  retryCount: integer("retry_count").notNull().default(0),
  maxRetries: integer("max_retries").notNull().default(3),
  activeProxyMasked: text("active_proxy_masked"),
  proxyHealthNote: text("proxy_health_note"),
  errorMessage: text("error_message"),
  youtubeVideoId: text("youtube_video_id"),
  youtubeVideoUrl: text("youtube_video_url"),
  facebookVideoId: text("facebook_video_id"),
  facebookVideoUrl: text("facebook_video_url"),
  youtubeViews: integer("youtube_views"),
  youtubeLikes: integer("youtube_likes"),
  youtubeComments: integer("youtube_comments"),
  facebookViews: integer("facebook_views"),
  facebookLikes: integer("facebook_likes"),
  facebookComments: integer("facebook_comments"),
  statsUpdatedAt: timestamp("stats_updated_at"),
  publishedAt: timestamp("published_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertDirectPublishSchema = createInsertSchema(directPublishesTable).omit({
  id: true,
  createdAt: true,
});
export type InsertDirectPublish = z.infer<typeof insertDirectPublishSchema>;
export type DirectPublish = typeof directPublishesTable.$inferSelect;
