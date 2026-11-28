CREATE TABLE "site_icons" (
	"domain" text PRIMARY KEY NOT NULL,
	"content_type" text,
	"data" text,
	"source_url" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
