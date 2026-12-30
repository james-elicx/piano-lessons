-- better-auth: accounts and sessions. Made by its own migration generator, so keep it as it is.
create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);

create table "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);

create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);

create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);

create table "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);

create index "session_userId_idx" on "session" ("userId");

create index "account_userId_idx" on "account" ("userId");

create index "verification_identifier_idx" on "verification" ("identifier");

-- Every uploaded score. The file is in R2 as scores/<id>, its picture as covers/<id>.
create table "score" (
  "id" text not null primary key,
  "ownerId" text not null references "user" ("id") on delete cascade,
  -- 1: everyone can see and play it. Only an admin sets this.
  "public" integer not null default 0,
  -- SHA-256 of the file. It never changes: other bytes are another score.
  "hash" text not null,
  "size" integer not null,
  "cover" integer not null default 0,
  "title" text not null,
  "composer" text not null,
  -- JSON: everything else that is known about it, see lib/library/score-info.ts.
  "info" text not null,
  "createdAt" integer not null,
  "updatedAt" integer not null
);
create unique index "score_owner_hash" on "score" ("ownerId", "hash");
create index "score_public" on "score" ("createdAt") where "public" = 1;

-- Goes up with every change to a list of scores, so an unchanged list is not read again.
-- "public" for the catalogue, or a user's id for their own scores.
create table "listVersion" (
  "list" text not null primary key,
  "version" integer not null
) without rowid;

-- Pieces a user has opened, with how far they are. What a piece is called is in "score".
create table "piece" (
  "userId" text not null references "user" ("id") on delete cascade,
  -- The score's id, or a starter's from lib/library/starters.ts.
  "id" text not null,
  -- Null for a starter.
  "scoreId" text references "score" ("id") on delete cascade,
  "addedAt" integer not null,
  "lastPractisedAt" integer,
  -- The share of the lesson that is passed, 0 to 1.
  "progress" real not null default 0,
  "lastStepId" text,
  -- JSON: PieceProgress["steps"] from lib/lesson.
  "steps" text not null default '{}',
  primary key ("userId", "id")
) without rowid;
create index "piece_scoreId" on "piece" ("scoreId");

create table "favourite" (
  "userId" text not null references "user" ("id") on delete cascade,
  "key" text not null,
  "createdAt" integer not null,
  primary key ("userId", "key")
) without rowid;

-- JSON, read and repaired by readSettings and readReading.
create table "preference" (
  "userId" text not null primary key references "user" ("id") on delete cascade,
  "settings" text,
  "reading" text
) without rowid;
