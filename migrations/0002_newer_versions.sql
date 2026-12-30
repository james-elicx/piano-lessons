-- A newer version of a score takes the place of the older one and keeps its id. The file is then in R2 as
-- scores/<id>-<revision>, so no cache can take one for the other. Null for a score that was never replaced.
alter table "score" add column "revision" text;

-- Finds what an upload is a newer version of: the same piece, from the same place.
create index "score_origin" on "score" ("ownerId", "info" ->> '$.source', "info" ->> '$.origin');
