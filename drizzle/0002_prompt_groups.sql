CREATE TYPE "public"."prompt_group" AS ENUM('discovery', 'comparison', 'alternatives', 'pricing', 'features');--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "prompts" ADD COLUMN "group" "prompt_group";