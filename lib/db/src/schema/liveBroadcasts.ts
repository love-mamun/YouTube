import { pgTable, serial, text, integer, boolean, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const liveBroadcastsTable = pgTable("live_broadcasts", {
  id: serial("id").primaryKey(),
  channelId: integer("channel_id"),
  youtubeBroadcastId: text("youtube_broadcast_id"),
  youtubeStreamId: text("youtube_stream_id"),
  title: text("title").notNull(),
  description: text("description"),
  privacyStatus: text("privacy_status").notNull().default("unlisted"),
  latencyPreference: text("latency_preference").notNull().default("normal"),
  enableDvr: boolean("enable_dvr").notNull().default(true),
  madeForKids: boolean("made_for_kids").notNull().default(false),
  scheduledStartAt: text("scheduled_start_at"),
  rtmpUrl: text("rtmp_url"),
  streamKey: text("stream_key"),
  sourceMode: text("source_mode").notNull().default("external"),
  sourceJobId: integer("source_job_id"),
  sourceUrl: text("source_url"),
  loopStream: boolean("loop_stream").notNull().default(false),
  ffmpegMode: text("ffmpeg_mode").notNull().default("copy"),
  autoThumbnail: boolean("auto_thumbnail").notNull().default(false),
  thumbnailOffsetSecs: integer("thumbnail_offset_secs").notNull().default(10),
  thumbnailStatus: text("thumbnail_status").notNull().default("none"),
  thumbnailDataUrl: text("thumbnail_data_url"),
  playlistItemsJson: text("playlist_items_json"),
  worldClockConfigJson: text("world_clock_config_json"),
  status: text("status").notNull().default("ready"),
  feederStatus: text("feeder_status").notNull().default("idle"),
  autoResume: boolean("auto_resume").notNull().default(false),
  startedAt: timestamp("started_at"),
  endedAt: timestamp("ended_at"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertLiveBroadcastSchema = createInsertSchema(liveBroadcastsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertLiveBroadcast = z.infer<typeof insertLiveBroadcastSchema>;
export type LiveBroadcast = typeof liveBroadcastsTable.$inferSelect;
