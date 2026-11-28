-- Jobs still marked active when this runs belong to a process that is gone (migrations run
-- before the app starts); close them the way the app does on start, so the index can be built.
UPDATE "jobs" SET "status" = 'error', "error" = 'The app restarted while this job was running.', "finished_at" = now() WHERE "status" IN ('queued', 'running');--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_one_active_per_project" ON "jobs" USING btree ("project_id") WHERE "jobs"."status" in ('queued', 'running');
