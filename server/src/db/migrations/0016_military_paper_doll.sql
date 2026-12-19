ALTER TABLE "ci_installations" ADD COLUMN "status" text DEFAULT 'pr_open' NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "exported_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "pr_url" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "repo" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "pr_number" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "github_run_id" bigint;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "run_url" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "verdict" text;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_runs_github_run_id_uq" ON "agent_runs" USING btree ("github_run_id");